// Simulateur Micromouse intégré au Studio. Utilisable seul (#/sim) ou pendant la présentation (touche S).
//
// Deux moteurs, dans le pipeline en 3 étapes de l'application de simulation de l'équipe (voir credits.ts) :
// - « Moteur IEEE · Score MMS » : port fidèle de son moteur (4 algorithmes, exploration ON/OFF, Runs, Temps max,
//   Score MMS /2000), de sa conversion d'images, de sa validation IEEE et de son tableau de bord ;
// - « Course chronométrée · APEC » : extension du Studio (suivi de mur, exploration complète, temps simulés
//   avec un modèle du robot, score APEC).

import './sim.css';
import type { Maze } from '../core/maze.ts';
import { checkRules, toNum, toTxt, type Grid } from '../core/grid.ts';
import {
  DEFAULT_MODEL, EXPLORERS, PLANNERS, knownOpen, optimalRun, planPath, quarterTurns, simulate, speedRunFrames, trueOpen,
  type ExplorerId, type Frame, type PlannerId, type RobotModel, type Simulation,
} from '../core/solvers.ts';
import { goalCells } from '../core/grid.ts';
import { SAMPLES } from './samples.ts';
import { SimView, headingOf, type CamMode } from './view3d.ts';
import { download, el } from './dom.ts';
import { simCredit } from './credits.ts';
import { TEAM_ALGOS, type Benchmark } from '../core/analyze.ts';
import {
  ALGO_COLORS, EXPLORE_COLOR, analyze, explorationPill, importFile, renderDashboard, renderImportStep, turnCostSelect,
  type TeamAnalysis,
} from './teamUi.ts';
import {
  TEAM_DEFAULTS, badgeText, buildTimeline, clampMaxSec, clampRuns, initialPlayback, intervalMs, tick,
  type TeamFrame, type TeamPlayback,
} from './teamPlayback.ts';

export interface SimHandle {
  start(): void;
  pause(): void;
  dispose(): void;
}

/** Thème du simulateur mémorisé dans le navigateur ('light' par défaut, 'dark'). */
const THEME_KEY = 'micromouse-studio:sim-theme';

export interface SimOptions {
  /** Bouton « fermer » (et Échap) : retour à la présentation ou à la configuration. */
  onClose?: () => void;
  closeLabel?: string;
  /** étape affichée à l'ouverture : 1 import et IEEE (défaut), 2 labyrinthe 3D, 3 tableau de bord */
  initialStep?: Step;
  /** moteur affiché à l'étape 2 (défaut : moteur IEEE de l'équipe) */
  initialMode?: Mode;
}

type Step = 1 | 2 | 3;
type Mode = 'team' | 'race';
const TEAM_ORDER: Benchmark['id'][] = ['bfs', 'dijkstra', 'astar', 'flood_fill'];

const fmt = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d).replace('.', ',') : '—');
const SPEEDS = [1, 2, 5, 10, 20];
const GAP = 1.2;
const ORDER: ExplorerId[] = ['left', 'right', 'flood', 'full'];

export function mountSimulation(container: HTMLElement, maze: Maze, opts: SimOptions = {}): SimHandle {
  const presentation: Grid = { name: `Labyrinthe de la présentation (seed ${maze.seed})`, size: 16, walls: maze.walls };
  const presentationBase = `micromouse-studio-seed-${maze.seed}`;
  let grid = presentation;
  let step: Step = opts.initialStep ?? 1;
  let mode: Mode = opts.initialMode ?? 'team';
  // --- course chronométrée (APEC)
  let explorer: ExplorerId = 'flood';
  let planner: PlannerId = 'astar';
  let model: RobotModel = { ...DEFAULT_MODEL };
  let sim: Simulation = simulate(grid, explorer, planner, model);
  let frames: Frame[] = [];
  let nExplore = 0;
  let speedStart = Infinity;
  let T = 0;
  let playing = false;
  let speedIdx = 2;
  let lastIndex = -1;
  let celebrateT = 0;
  // --- moteur IEEE de l'équipe
  let analysis: TeamAnalysis = analyze(grid, presentationBase, model.turnCost);
  let teamExploration = true;
  let teamAlgo: Benchmark['id'] = 'astar';
  let numRuns: number = TEAM_DEFAULTS.numRuns;
  let maxExploreSec: number = TEAM_DEFAULTS.maxExploreSec;
  let teamSpeed: number = TEAM_DEFAULTS.speed;
  let timeline: TeamFrame[] = [];
  let pb: TeamPlayback = initialPlayback();
  let tickAcc = 0;
  let teamFrom = 0;
  let teamDrawn = -1;
  const imp = { file: null as File | null, size: 0, loading: false, error: '' };
  // ---
  let raf = 0;
  let lastNow = 0;
  let imported: { grid: Grid; base: string } | null = null;

  // ---------------------------------------------------------------------------
  // Interface
  // ---------------------------------------------------------------------------
  const root = el('div', { class: 'sim' });
  const mazeSel = el('select', { title: 'Labyrinthe' });
  const fileIn = el('input', { type: 'file', accept: '.txt,.num,.png,.jpg,.jpeg,.bmp', class: 'hidden' });
  const importBtn = el('button', { title: 'Importer un labyrinthe : fichier .txt / .num (simulateur mms) ou photo .png / .jpg' }, 'Importer…');
  const exportBtn = el('button', { title: 'Exporter ce labyrinthe (.txt et .num) pour le simulateur mms' }, 'Exporter');
  const closeBtn = el('button', { class: 'primary', title: 'Échap' }, opts.closeLabel ?? 'Fermer', ' ', el('kbd', {}, 'Échap'));
  const themeBtn = el('button', { class: 'sim-theme' });
  const top = el('header', { class: 'sim-top' },
    el('div', { class: 'sim-title' }, el('span', { class: 'sim-dot' }), 'Simulateur'),
    mazeSel, importBtn, fileIn, exportBtn, el('span', { class: 'spacer' }), themeBtn, closeBtn);
  if (!opts.onClose) closeBtn.classList.add('hidden');

  // étapes (pipeline de l'équipe)
  const stepBtns = ([
    [1, 'Import & Validation IEEE'],
    [2, 'Labyrinthe 3D Interactif'],
    [3, 'Dashboard & KPIs Modernes'],
  ] as const).map(([n, label]) => {
    const b = el('button', { class: 'tm-step' }, el('span', { class: 'tm-step-num' }, String(n)), label);
    b.onclick = () => setStep(n);
    return b;
  });
  const steps = el('nav', { class: 'tm-stepper' }, ...stepBtns);
  const importPage = el('div', { class: 'tm-page' });
  const dashPage = el('div', { class: 'tm-page' });

  const stage = el('div', { class: 'sim-stage' });
  const chrono = el('div', { class: 'sim-chrono' });
  const phaseChip = el('div', { class: 'sim-phase' });
  const banner = el('div', { class: 'sim-banner hidden' });
  const legend = el('div', { class: 'sim-legend' });
  const playBtn = el('button', { class: 'primary sim-play', title: 'Lecture / pause (Espace)' }, '▶');
  const restartBtn = el('button', { title: 'Recommencer (Début)' }, '↺');
  const stepBack = el('button', { title: 'Étape précédente (←)' }, '⏮');
  const stepFwd = el('button', { title: 'Étape suivante (→)' }, '⏭');
  const endBtn = el('button', { title: 'Aller à la fin (Fin)' }, '⏩');
  const speedBtn = el('button', { title: 'Vitesse de lecture (+ / −)', class: 'sim-speed' });
  const scrub = el('input', { type: 'range', min: '0', max: '1000', value: '0', class: 'sim-scrub' });
  const teamSpeedIn = el('input', { type: 'range', min: '1', max: '10', value: String(teamSpeed) });
  const teamSpeedLbl = el('label', { class: 'tm-speed', title: 'Vitesse de l\'animation (+ / −)' }, '', teamSpeedIn);
  const camBtns: Record<CamMode, HTMLButtonElement> = {
    overview: el('button', { title: 'Vue d\'ensemble (V)' }, 'Ensemble'),
    top: el('button', { title: 'Vue du dessus (V)' }, 'Dessus'),
    follow: el('button', { title: 'Suivre le robot (V)' }, 'Suivre'),
  };
  const transport = el('div', { class: 'sim-transport' }, restartBtn, stepBack, playBtn, stepFwd, endBtn, speedBtn, scrub, teamSpeedLbl,
    el('div', { class: 'seg' }, camBtns.overview, camBtns.top, camBtns.follow));
  stage.append(el('div', { class: 'sim-hud' }, chrono, phaseChip), legend, banner, transport);

  // choix du moteur
  const modeBtns: Record<Mode, HTMLButtonElement> = {
    team: el('button', { title: 'Moteur IEEE de l\'équipe : 4 algorithmes, Score MMS /2000 (M)' }, 'Moteur IEEE · Score MMS'),
    race: el('button', { title: 'Course chronométrée : temps simulés du robot, score APEC (M)' }, 'Course chronométrée · APEC'),
  };
  modeBtns.team.onclick = () => setMode('team');
  modeBtns.race.onclick = () => setMode('race');

  // panneau : moteur IEEE de l'équipe
  const teamAlgoBtns = {} as Record<Benchmark['id'], HTMLButtonElement>;
  const teamList = el('div', { class: 'sim-choices' });
  TEAM_ORDER.forEach((id, i) => {
    const a = TEAM_ALGOS.find((x) => x.id === id) as (typeof TEAM_ALGOS)[number];
    const b = el('button', { title: `${a.role} (${i + 1})`, style: `--algo:${ALGO_COLORS[id]}`, class: 'tm-algo-btn' }, el('b', {}, a.label), el('small', {}, a.role));
    b.onclick = () => setTeamAlgo(id);
    teamAlgoBtns[id] = b;
    teamList.append(b);
  });
  const teamConds = el('div', { class: 'tm-conds' });
  const teamStats = el('div', { class: 'sim-stats' });
  const toDash = el('button', { class: 'sim-compare-btn tm-teal' }, 'Ouvrir le Dashboard KPIs → ', el('kbd', {}, 'C'));
  toDash.onclick = () => setStep(3);
  const teamSide = el('div', { class: 'tm-side' },
    el('section', {}, el('h4', {}, '1 · Algorithme (moteur IEEE)'), teamList),
    el('section', {}, el('h4', {}, '2 · Conditions de course'), teamConds),
    el('section', {}, el('h4', {}, 'Résultats'), teamStats, toDash),
    el('p', { class: 'tm-credit' }, simCredit()));

  // panneau : course chronométrée
  const exBtns = {} as Record<ExplorerId, HTMLButtonElement>;
  const exList = el('div', { class: 'sim-choices' });
  ORDER.forEach((id, i) => {
    const b = el('button', { title: `${EXPLORERS[id].info} (${i + 1})` }, el('b', {}, EXPLORERS[id].short), el('small', {}, EXPLORERS[id].info));
    b.onclick = () => setExplorer(id);
    exBtns[id] = b;
    exList.append(b);
  });
  const plBtns = {} as Record<PlannerId, HTMLButtonElement>;
  const plList = el('div', { class: 'seg seg-wide' });
  (['bfs', 'dijkstra', 'astar'] as PlannerId[]).forEach((id) => {
    const b = el('button', { title: PLANNERS[id].info }, id === 'bfs' ? 'BFS' : id === 'dijkstra' ? 'Dijkstra' : 'A*');
    b.onclick = () => setPlanner(id);
    plBtns[id] = b;
    plList.append(b);
  });
  const stats = el('div', { class: 'sim-stats' });
  const compareBtn = el('button', { class: 'sim-compare-btn', title: 'C' }, 'Comparer les algorithmes ', el('kbd', {}, 'C'));
  const turnNote = el('b');
  const modelBox = el('div', { class: 'sim-model' });
  const raceSide = el('div', { class: 'tm-side' },
    el('section', {}, el('h4', {}, '1 · Exploration (à l\'aveugle)'), exList),
    el('section', {}, el('h4', {}, '2 · Speed run (carte apprise)'), plList, el('p', { class: 'dim sim-note' }, 'Dijkstra et A* comptent un virage comme ', turnNote, ' cases : le plus rapide n\'est pas toujours le plus court.')),
    el('section', {}, el('h4', {}, 'Résultats'), stats, compareBtn),
    el('details', {}, el('summary', {}, 'Hypothèses du robot'), modelBox));

  const rules = el('div', { class: 'sim-rules' });
  const side = el('aside', { class: 'sim-side' },
    el('div', { class: 'seg seg-wide tm-modes' }, modeBtns.team, modeBtns.race),
    teamSide, raceSide,
    el('details', {}, el('summary', {}, 'Règles du labyrinthe'), rules));
  const compare = el('div', { class: 'sim-modal hidden' });
  const body = el('div', { class: 'sim-body' }, stage, side);
  root.append(top, steps, importPage, body, dashPage, compare);
  container.append(root);

  const view = new SimView(stage);
  stage.prepend(view.canvas);

  // thème : clair par défaut (celui de l'application d'origine), sombre au choix ; mémorisé dans le navigateur
  function setTheme(light: boolean): void {
    root.dataset.theme = light ? 'light' : 'dark';
    themeBtn.textContent = light ? '☾ Sombre' : '☀ Clair';
    themeBtn.title = light ? 'Passer en thème sombre' : 'Passer en thème clair';
    view.setTheme(light);
    try { localStorage.setItem(THEME_KEY, light ? 'light' : 'dark'); } catch { /* stockage indisponible */ }
  }
  let savedTheme: string | null = null;
  try { savedTheme = localStorage.getItem(THEME_KEY); } catch { /* stockage indisponible */ }
  setTheme(savedTheme !== 'dark');
  themeBtn.onclick = () => setTheme(root.dataset.theme !== 'light');

  // ---------------------------------------------------------------------------
  // Sources de labyrinthes
  // ---------------------------------------------------------------------------
  function fillSources(): void {
    mazeSel.textContent = '';
    mazeSel.append(el('option', { value: 'pres' }, presentation.name));
    const og = el('optgroup', { label: 'Vraies compétitions' });
    for (const s of SAMPLES) og.append(el('option', { value: `s:${s.id}` }, s.label));
    mazeSel.append(og);
    if (imported) mazeSel.append(el('option', { value: 'imp' }, `Importé : ${imported.grid.name}`));
  }
  fillSources();
  mazeSel.onchange = () => {
    const v = mazeSel.value;
    imp.file = null;
    imp.error = '';
    if (v === 'pres') setGrid(presentation, presentationBase);
    else if (v === 'imp' && imported) setGrid(imported.grid, imported.base, analysis.debug, analysis.method);
    else {
      const s = SAMPLES.find((x) => `s:${x.id}` === v);
      if (s) setGrid(s.load(), s.id);
    }
  };

  /** Import (zone de l'étape 1 ou bouton « Importer… ») : .num / .txt lus directement, photo convertie. */
  async function runImport(file: File): Promise<void> {
    imp.file = file;
    imp.loading = true;
    imp.error = '';
    renderPage();
    try {
      const r = await importFile(file, imp.size);
      imported = { grid: r.grid, base: r.name };
      fillSources();
      mazeSel.value = 'imp';
      setGrid(r.grid, r.name, r.debug, r.method);
      if (r.debug && step !== 1) setStep(1);
    } catch (e) {
      imp.error = (e as Error).message;
      if (step === 2) showBanner(`Import impossible : ${imp.error}`, 'error');
    } finally {
      imp.loading = false;
      renderPage();
    }
  }
  importBtn.onclick = () => fileIn.click();
  fileIn.onchange = () => {
    const f = fileIn.files?.[0];
    fileIn.value = '';
    if (f) void runImport(f);
  };
  exportBtn.onclick = () => {
    const base = grid === presentation ? presentationBase : analysis.name.replace(/[^\w-]+/g, '_');
    download(`${base}.txt`, toTxt(grid));
    download(`${base}.num`, toNum(grid));
  };

  // ---------------------------------------------------------------------------
  // Étapes et moteurs
  // ---------------------------------------------------------------------------
  function setStep(n: Step): void {
    step = n;
    if (n !== 2) {
      playing = false;
      pb = { ...pb, playing: false };
    }
    stepBtns.forEach((b, i) => b.classList.toggle('active', i + 1 === n));
    importPage.classList.toggle('hidden', n !== 1);
    body.classList.toggle('hidden', n !== 2);
    dashPage.classList.toggle('hidden', n !== 3);
    if (n !== 2) compare.classList.add('hidden');
    renderPage();
  }

  function renderPage(): void {
    if (step === 1) {
      renderImportStep(importPage, { analysis, file: imp.file, size: imp.size, loading: imp.loading, error: imp.error }, {
        pickFile: (f) => {
          imp.file = f;
          imp.error = '';
          renderPage();
        },
        setSize: (n) => {
          imp.size = n;
        },
        setTurnCost,
        analyze: () => {
          if (imp.file) void runImport(imp.file);
          else {
            analysis = analyze(grid, analysis.name, model.turnCost, analysis.debug, analysis.method);
            rebuildTeam();
            renderPage();
          }
        },
        goto3d: () => {
          setMode('team');
          setStep(2);
        },
      });
    } else if (step === 3) {
      renderDashboard(dashPage, analysis, teamExploration, toggleExploration);
    }
  }

  function setMode(m: Mode): void {
    mode = m;
    modeBtns.team.classList.toggle('active', m === 'team');
    modeBtns.race.classList.toggle('active', m === 'race');
    teamSide.classList.toggle('hidden', m !== 'team');
    raceSide.classList.toggle('hidden', m !== 'race');
    for (const b of [stepBack, endBtn, speedBtn, scrub]) b.classList.toggle('hidden', m === 'team');
    teamSpeedLbl.classList.toggle('hidden', m !== 'team');
    playing = false;
    pb = { ...pb, playing: false };
    compare.classList.add('hidden');
    banner.classList.add('hidden');
    renderLegend();
    lastIndex = -1;
    teamDrawn = -1;
    update(0);
  }

  function renderLegend(): void {
    legend.textContent = '';
    const item = (color: string, text: string) => el('span', {}, el('i', { style: `background:${color}` }), text);
    if (mode === 'team') legend.append(item(EXPLORE_COLOR, 'exploration'), item(ALGO_COLORS[teamAlgo], 'Fast Run'), item('rgba(252,196,25,.45)', 'cases explorées'));
    else legend.append(item('#ffb340', 'exploration'), item('#4aa8ff', 'retour'), item('#79dd6f', 'speed run'), item('#35d3c0', 'mur découvert'));
  }

  function setGrid(g: Grid, base: string, debug: HTMLCanvasElement | null = null, method?: TeamAnalysis['method']): void {
    grid = g;
    view.setGrid(g);
    analysis = analyze(g, base, model.turnCost, debug, method);
    rebuild();
    rebuildTeam();
    renderRules();
    renderPage();
  }

  function setTurnCost(v: number): void {
    if (!Number.isFinite(v) || v <= 0) return;
    model = { ...model, turnCost: v };
    analysis = analyze(grid, analysis.name, v, analysis.debug, analysis.method);
    renderModel();
    rebuild();
    rebuildTeam();
    renderPage();
  }

  // ---------------------------------------------------------------------------
  // Moteur IEEE de l'équipe : lecture (Runs, Temps max, Fast Run)
  // ---------------------------------------------------------------------------
  const teamView = () => (teamExploration ? analysis.withExp : analysis.withoutExp);
  const teamBench = () => teamView().benchmarks.find((b) => b.id === teamAlgo) ?? teamView().benchmarks[0];
  const cellOf = (pt: readonly number[]) => pt[1] * grid.size + pt[0];

  function rebuildTeam(): void {
    timeline = buildTimeline(teamBench(), grid.size, numRuns);
    pb = initialPlayback();
    tickAcc = 0;
    teamFrom = 0;
    teamDrawn = -1;
    if (mode === 'team') banner.classList.add('hidden');
    renderTeamSide();
    renderLegend();
    if (mode === 'team') update(0);
  }

  function setTeamAlgo(id: Benchmark['id']): void {
    teamAlgo = id;
    rebuildTeam();
  }

  function toggleExploration(): void {
    teamExploration = !teamExploration;
    rebuildTeam();
    renderPage();
  }

  function renderTeamSide(): void {
    for (const id of TEAM_ORDER) teamAlgoBtns[id].classList.toggle('active', id === teamAlgo);
    teamConds.textContent = '';
    const pill = explorationPill(teamExploration, false, toggleExploration);
    teamConds.append(el('div', { class: 'tm-inline' }, pill));
    if (teamExploration) {
      const runs = el('input', { type: 'number', min: '1', max: '5', value: String(numRuns) });
      runs.onchange = () => {
        numRuns = clampRuns(Number(runs.value));
        runs.value = String(numRuns);
        rebuildTeam();
      };
      const maxIn = el('input', { type: 'number', min: '3', max: '600', value: String(maxExploreSec) });
      maxIn.onchange = () => {
        maxExploreSec = clampMaxSec(Number(maxIn.value));
        maxIn.value = String(maxExploreSec);
        update(0);
      };
      teamConds.append(
        el('label', { class: 'row' }, el('span', {}, 'Runs (1–5)'), runs),
        el('label', { class: 'row' }, el('span', {}, 'Temps max (s)'), maxIn));
    }
    teamConds.append(el('label', { class: 'row' }, el('span', {}, 'Pénalité virage 90°'), turnCostSelect(model.turnCost, setTurnCost)));
    const b = teamBench();
    const row = (k: string, v: string, cls = '') => el('div', { class: `row ${cls}` }, el('span', {}, k), el('b', {}, v));
    teamStats.textContent = '';
    teamStats.append(
      row('But atteint', b.reached_goal ? 'oui' : 'non', b.reached_goal ? 'ok' : 'bad'),
      row('Pas totaux', String(b.total_steps)),
      row('Pas d\'exploration', String(b.search_steps)),
      row('Best Run', `${b.speed_steps} pas · ${b.turns_90} virages 90°`),
      row('Cases explorées', b.mode === 'IEEE (Exploration)' ? `${b.cells_explored} / ${grid.size * grid.size}` : '—'),
      row('Coût pondéré', String(b.weighted_cost)),
      row('Score MMS', `${b.mms_score} / 2000`, 'score'));
    teamStats.append(el('p', { class: 'dim sim-note' }, `${b.label} — ${b.role}. Score MMS = 2000 − (coût du Best Run + 0,1 × pas d'exploration).`));
    teamSpeedLbl.firstChild!.textContent = `Vitesse (${teamSpeed}×) `;
  }

  /** Cap affiché pour l'image i : sens du dernier déplacement dans la même phase, nord sinon (Maze3D.jsx). */
  function teamHeading(i: number): number {
    for (let k = i; k > 0; k--) {
      const a = timeline[k - 1];
      const b = timeline[k];
      if (a.phase !== b.phase) return headingOf(0);
      const dx = b.pt[0] - a.pt[0];
      const dy = b.pt[1] - a.pt[1];
      if (dx || dy) return headingOf(dy === 1 ? 0 : dx === 1 ? 1 : dy === -1 ? 2 : 3);
    }
    return headingOf(0);
  }

  function updateTeam(dt: number): void {
    if (!timeline.length) {
      chrono.innerHTML = '<small>moteur IEEE</small>—';
      phaseChip.textContent = 'Aucun chemin vers le but';
      phaseChip.dataset.phase = 'error';
      return;
    }
    const iv = intervalMs(teamSpeed);
    if (pb.playing) {
      tickAcc += dt * 1000;
      while (pb.playing && tickAcc >= iv) {
        tickAcc -= iv;
        teamFrom = pb.stepIdx;
        pb = tick(pb, timeline, teamSpeed, maxExploreSec);
      }
    }
    const i = Math.min(pb.stepIdx, timeline.length - 1);
    const cur = timeline[i];
    const [bx, bz] = view.cellPos(cellOf(cur.pt));
    let x = bx;
    let z = bz;
    let h = teamHeading(i);
    const prev = timeline[teamFrom];
    const adjacent = prev && Math.abs(prev.pt[0] - cur.pt[0]) + Math.abs(prev.pt[1] - cur.pt[1]) === 1;
    if (pb.playing && teamFrom !== i && adjacent) {
      const f = Math.min(1, tickAcc / iv);
      const [ax, az] = view.cellPos(cellOf(prev.pt));
      const ha = teamHeading(teamFrom);
      let dh = h - ha;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      const turnF = Math.abs(dh) > 1e-6 ? 0.35 : 0;
      if (f < turnF) {
        x = ax;
        z = az;
        h = ha + dh * (f / turnF);
      } else {
        const g = turnF ? (f - turnF) / (1 - turnF) : f;
        x = ax + (bx - ax) * g;
        z = az + (bz - az) * g;
      }
    }
    const done = !pb.playing && i >= timeline.length - 1 && cur.phase === 'speed';
    view.setRobot(x, z, h, dt, pb.playing ? (cur.phase === 'speed' ? 'speed' : 'search') : 'idle', 0);
    if (done) celebrateT += dt;
    if (i !== teamDrawn) {
      teamDrawn = i;
      const explored = new Set<number>();
      const expCells: number[] = [];
      const spdCells: number[] = [];
      for (let k = 0; k <= i; k++) {
        const c = cellOf(timeline[k].pt);
        if (timeline[k].phase === 'exploration') {
          explored.add(c);
          expCells.push(c);
        } else spdCells.push(c);
      }
      view.drawTeam(explored, expCells, spdCells, ALGO_COLORS[teamAlgo]);
    }
    const badge = badgeText(timeline, pb, maxExploreSec);
    if (cur.phase === 'exploration' && !pb.timedOutNoGoal) chrono.innerHTML = `<small>Exploration · run ${cur.runNum}/${cur.totalRuns}</small>${pb.exploreElapsedSec.toFixed(1).replace('.', ',')} s`;
    else if (pb.timedOutNoGoal) chrono.innerHTML = `<small>Temps max atteint</small>${maxExploreSec} s`;
    else chrono.innerHTML = `<small>Fast Run · ${teamBench().label}</small>${cur.phaseIdx}/${cur.phaseTotal} pas`;
    phaseChip.textContent = badge?.text ?? '';
    phaseChip.dataset.phase = badge?.kind === 'red' ? 'error' : badge?.kind === 'teal' ? 'speed' : 'search';
    if (done && banner.classList.contains('hidden')) {
      const b = teamBench();
      showBanner(`${b.label} : Fast Run de ${b.speed_steps} pas et ${b.turns_90} virages · Score MMS ${b.mms_score}/2000`, 'ok');
    }
    playBtn.textContent = pb.playing ? '⏸' : '▶';
  }

  // ---------------------------------------------------------------------------
  // Course chronométrée : simulation et lecture
  // ---------------------------------------------------------------------------
  function rebuild(): void {
    sim = simulate(grid, explorer, planner, model);
    const ex = sim.exploration;
    frames = ex.frames.slice();
    nExplore = frames.length;
    speedStart = Infinity;
    if (sim.speed) {
      speedStart = ex.tMaze + GAP;
      for (const f of sim.speed.frames) frames.push({ ...f, t: f.t + speedStart });
    }
    T = 0;
    lastIndex = -1;
    celebrateT = 0;
    if (mode === 'race') banner.classList.add('hidden');
    renderSide();
    if (mode === 'race') update(0);
  }

  function setExplorer(id: ExplorerId): void {
    explorer = id;
    rebuild();
  }
  function setPlanner(id: PlannerId): void {
    planner = id;
    rebuild();
  }

  const endT = () => (frames.length ? frames[frames.length - 1].t : 0);
  function indexAt(t: number): number {
    let lo = 0;
    let hi = frames.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (frames[mid].t <= t) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  function pose(t: number): { x: number; z: number; h: number; i: number } {
    const i = indexAt(t);
    const a = frames[i];
    const b = frames[i + 1];
    const [ax, az] = view.cellPos(a.cell);
    if (!b || t <= a.t) return { x: ax, z: az, h: headingOf(a.dir), i };
    const span = Math.max(1e-6, b.t - a.t);
    const q = quarterTurns(a.dir, b.dir);
    const turnT = q ? (b.phase === 'speed' && a.phase === 'speed' ? 0.18 * q : model.turnExplore * q) : 0;
    const turnF = Math.min(0.6, turnT / span);
    const f = (t - a.t) / span;
    const ha = headingOf(a.dir);
    let dh = headingOf(b.dir) - ha;
    while (dh > Math.PI) dh -= 2 * Math.PI;
    while (dh < -Math.PI) dh += 2 * Math.PI;
    if (q === 2) dh = Math.abs(dh); // demi-tour : toujours dans le même sens
    if (turnF > 0 && f < turnF) return { x: ax, z: az, h: ha + dh * (f / turnF), i };
    const [bx, bz] = view.cellPos(b.cell);
    const g = turnF > 0 ? (f - turnF) / (1 - turnF) : f;
    return { x: ax + (bx - ax) * g, z: az + (bz - az) * g, h: ha + dh, i };
  }

  function phaseAt(i: number): Frame['phase'] | 'done' | 'gap' {
    if (T >= endT()) return 'done';
    if (i >= nExplore - 1 && T < speedStart && sim.speed) return 'gap';
    const next = frames[i + 1] ?? frames[i];
    return next.phase;
  }

  function update(dt: number): void {
    if (mode === 'team') return updateTeam(dt);
    if (!frames.length) return;
    const p = pose(T);
    const ph = phaseAt(p.i);
    const moving = ph === 'speed' ? 'speed' : ph === 'search' || ph === 'return' ? 'search' : 'idle';
    if (ph === 'done' && sim.exploration.reachedGoal) celebrateT += dt;
    view.setRobot(p.x, p.z, p.h, dt, moving, ph === 'done' && sim.exploration.reachedGoal && celebrateT < 3 ? 1 : 0);
    if (p.i !== lastIndex) {
      lastIndex = p.i;
      const explored = p.i >= nExplore - 1;
      const fl = explorer === 'flood' && !explored ? (frames[Math.min(p.i + 1, frames.length - 1)].phase === 'return' ? 'start' : 'goal') : null;
      view.drawMap({ index: p.i, frames, flood: fl, plan: explored && sim.speed ? sim.speed.plan.path : null });
    }
    renderHud(p.i, ph);
    scrub.value = String(Math.round((T / Math.max(1e-6, endT())) * 1000));
  }

  function renderHud(i: number, ph: ReturnType<typeof phaseAt>): void {
    const ex = sim.exploration;
    let cells = 0;
    const seen = new Uint8Array(grid.size * grid.size);
    for (let k = 0; k <= Math.min(i, nExplore - 1); k++) if (!seen[frames[k].cell]) {
      seen[frames[k].cell] = 1;
      cells++;
    }
    if (T >= speedStart) {
      const tr = Math.min(T, endT()) - speedStart;
      chrono.innerHTML = `<small>speed run</small>${fmt(tr, 2)} s`;
    } else {
      chrono.innerHTML = `<small>temps dans le labyrinthe</small>${fmt(Math.min(T, ex.tMaze), 1)} s`;
    }
    const names: Record<string, string> = {
      search: `Exploration : ${cells} cases découvertes`,
      return: `Retour au départ, en continuant d'apprendre : ${cells} cases`,
      gap: 'De retour au départ : calcul du chemin le plus rapide…',
      speed: `Speed run : ${PLANNERS[planner].label}`,
      done: ex.reachedGoal ? (sim.speed ? `Arrivé ! score ${fmt(sim.score, 2)} s` : 'But atteint') : 'Échec : le but n\'a jamais été atteint',
    };
    phaseChip.textContent = names[ph];
    phaseChip.dataset.phase = ph;
    if (ph === 'done' && banner.classList.contains('hidden')) {
      if (!ex.reachedGoal) {
        const why = ex.outcome === 'loop' ? 'la souris est revenue sur ses pas : elle tourne en rond autour du but sans y entrer.' : ex.outcome === 'timeout' ? `temps maximal (${Math.round(model.limitS / 60)} min) écoulé.` : 'plus aucun passage à explorer.';
        showBanner(`${EXPLORERS[explorer].label} : échec, ${why} Les murs du but ne touchent pas le reste du labyrinthe.`, 'error');
      } else if (sim.speed) {
        showBanner(`Score : ${fmt(sim.score, 2)} s = speed run ${fmt(sim.speed.time, 2)} s + exploration ${fmt(ex.tMaze, 1)} s ÷ 30`, 'ok');
      }
    }
    playBtn.textContent = playing ? '⏸' : '▶';
  }

  function showBanner(text: string, kind: 'ok' | 'error'): void {
    banner.textContent = text;
    banner.className = `sim-banner ${kind}`;
  }

  function renderSide(): void {
    for (const id of ORDER) exBtns[id].classList.toggle('active', id === explorer);
    for (const id of Object.keys(plBtns) as PlannerId[]) plBtns[id].classList.toggle('active', id === planner);
    turnNote.textContent = String(model.turnCost).replace('.', ',');
    const ex = sim.exploration;
    const opt = optimalRun(grid, planner, model);
    const row = (k: string, v: string, cls = '') => el('div', { class: `row ${cls}` }, el('span', {}, k), el('b', {}, v));
    stats.textContent = '';
    stats.append(
      row('But atteint', ex.reachedGoal ? `oui, en ${fmt(ex.tGoal)} s` : 'non', ex.reachedGoal ? 'ok' : 'bad'),
      row('Cases visitées', `${ex.cells} / ${grid.size * grid.size}`),
      row('Exploration (aller + retour)', ex.returned ? `${fmt(ex.tMaze)} s · ${ex.steps} cases` : '—'),
      row('Speed run', sim.speed ? `${sim.speed.plan.path.length - 1} cases · ${sim.speed.plan.turns} virages · ${fmt(sim.speed.time, 2)} s` : '—'),
      row('Meilleur possible (carte complète)', opt ? `${fmt(opt.time, 2)} s` : '—', 'dim'),
      row('Score (APEC)', Number.isFinite(sim.score) ? `${fmt(sim.score, 2)} s` : '—', 'score'),
    );
    stats.append(el('p', { class: 'dim sim-note' }, 'Score = temps du run + temps passé à explorer ÷ 30 (règle APEC). On garde le meilleur des runs.'));
  }

  function renderRules(): void {
    rules.textContent = '';
    for (const r of checkRules(grid)) rules.append(el('div', { class: `row ${r.ok ? 'ok' : 'bad'}` }, el('span', {}, `${r.ok ? '✓' : '⚠'} ${r.rule}`), el('b', {}, r.detail)));
  }

  function renderModel(): void {
    modelBox.textContent = '';
    const fields: Array<[keyof RobotModel, string, number]> = [
      ['vExplore', 'Vitesse en exploration (m/s)', 0.05],
      ['turnExplore', 'Quart de tour en exploration (s)', 0.05],
      ['vMax', 'Vitesse max en speed run (m/s)', 0.1],
      ['accel', 'Accélération (m/s²)', 0.1],
      ['vTurn', 'Vitesse dans les virages (m/s)', 0.05],
      ['turnCost', 'Coût d\'un virage pour Dijkstra / A* (cases)', 0.5],
    ];
    for (const [k, label, stepV] of fields) {
      const inp = el('input', { type: 'number', step: String(stepV), min: String(stepV), value: String(model[k]) });
      inp.onchange = () => {
        const v = Number(inp.value);
        if (!(Number.isFinite(v) && v > 0)) inp.value = String(model[k]);
        else if (k === 'turnCost') setTurnCost(v);
        else {
          model = { ...model, [k]: v };
          rebuild();
        }
      };
      modelBox.append(el('label', { class: 'row' }, el('span', {}, label), inp));
    }
    const reset = el('button', {}, 'Valeurs par défaut');
    reset.onclick = () => {
      const tc = model.turnCost;
      model = { ...DEFAULT_MODEL };
      if (model.turnCost !== tc) setTurnCost(model.turnCost);
      else {
        renderModel();
        rebuild();
      }
    };
    modelBox.append(el('p', { class: 'dim sim-note' }, 'Capteurs parfaits, pas de glissement : la simulation est optimiste par rapport au vrai robot. Le coût d\'un virage est la « pénalité virage » du moteur IEEE.'), reset);
  }

  // ---------------------------------------------------------------------------
  // Comparaison (course chronométrée)
  // ---------------------------------------------------------------------------
  function openCompare(): void {
    const sims = ORDER.map((id) => simulate(grid, id, planner, model));
    const best = Math.min(...sims.map((s) => s.score));
    const tbl = el('table', { class: 'sim-table' });
    tbl.append(el('thead', {}, el('tr', {}, ...['Exploration', 'But atteint', 'Cases visitées', '1er run (s)', 'Exploration totale (s)', 'Speed run', 'Speed run (s)', 'Score (s)'].map((x) => el('th', {}, x)))));
    const tb = el('tbody');
    const maxScore = Math.max(...sims.filter((s) => Number.isFinite(s.score)).map((s) => s.score), 1);
    for (const s of sims) {
      const e = s.exploration;
      const bar = Number.isFinite(s.score) ? `<span class="bar" style="width:${Math.round((s.score / maxScore) * 100)}%"></span>` : '';
      tb.append(el('tr', { class: s.score === best && Number.isFinite(best) ? 'best' : '' },
        el('td', {}, el('b', {}, EXPLORERS[e.explorer].short)),
        el('td', { class: e.reachedGoal ? 'ok' : 'bad' }, e.reachedGoal ? 'oui' : e.outcome === 'loop' ? 'non (tourne en rond)' : 'non'),
        el('td', {}, `${e.cells}`),
        el('td', {}, fmt(e.tGoal)),
        el('td', {}, e.returned ? fmt(e.tMaze) : '—'),
        el('td', {}, s.speed ? `${s.speed.plan.path.length - 1} cases · ${s.speed.plan.turns} virages` : '—'),
        el('td', {}, s.speed ? fmt(s.speed.time, 2) : '—'),
        el('td', { class: 'score', html: `${bar}<span>${Number.isFinite(s.score) ? fmt(s.score, 2) : '—'}</span>` })));
    }
    tbl.append(tb);

    // planificateurs : même carte (celle apprise par le floodfill) puis carte complète
    const flood = sims[ORDER.indexOf('flood')].exploration;
    const ptbl = el('table', { class: 'sim-table' });
    ptbl.append(el('thead', {}, el('tr', {}, ...['Speed run', 'Carte', 'Cases', 'Virages', 'Temps (s)', 'États développés', 'Calcul (ms)'].map((x) => el('th', {}, x)))));
    const pbody = el('tbody');
    const csv: string[][] = [['Labyrinthe', 'Exploration', 'But atteint', 'Cases visitées', 'Premier run (s)', 'Exploration totale (s)', 'Speed run (cases)', 'Speed run (virages)', 'Speed run (s)', 'Score (s)']];
    for (const s of sims) {
      const e = s.exploration;
      csv.push([grid.name, EXPLORERS[e.explorer].short, e.reachedGoal ? 'oui' : 'non', String(e.cells), fmt(e.tGoal, 2), e.returned ? fmt(e.tMaze, 2) : '', s.speed ? String(s.speed.plan.path.length - 1) : '', s.speed ? String(s.speed.plan.turns) : '', s.speed ? fmt(s.speed.time, 2) : '', Number.isFinite(s.score) ? fmt(s.score, 2) : '']);
    }
    csv.push([], ['Labyrinthe', 'Speed run', 'Carte', 'Cases', 'Virages', 'Temps (s)', 'États développés', 'Calcul (ms)']);
    for (const [mapName, open] of [['apprise (floodfill)', flood.returned ? knownOpen(flood.know) : null], ['complète', trueOpen(grid)]] as const) {
      if (!open) continue;
      for (const id of ['bfs', 'dijkstra', 'astar'] as PlannerId[]) {
        const p = planPath(grid.size, open, 0, 0, goalCells(grid.size), id, model.turnCost);
        if (p.path.length < 2) continue;
        const t = speedRunFrames(grid.size, p.path, 0, model).time;
        pbody.append(el('tr', { class: id === planner ? 'sel' : '' }, el('td', {}, el('b', {}, PLANNERS[id].label)), el('td', {}, mapName), el('td', {}, String(p.path.length - 1)), el('td', {}, String(p.turns)), el('td', {}, fmt(t, 2)), el('td', {}, String(p.expanded)), el('td', {}, fmt(p.ms, 2))));
        csv.push([grid.name, PLANNERS[id].label, mapName, String(p.path.length - 1), String(p.turns), fmt(t, 2), String(p.expanded), fmt(p.ms, 2)]);
      }
    }
    ptbl.append(pbody);
    const close = el('button', { class: 'primary' }, 'Fermer ', el('kbd', {}, 'Échap'));
    close.onclick = () => compare.classList.add('hidden');
    const csvBtn = el('button', {}, 'Exporter en CSV');
    csvBtn.onclick = () => download(`comparaison-${grid.name.replace(/[^\w-]+/g, '_')}.csv`, '﻿' + csv.map((r) => r.map((c) => (/[;"\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(';')).join('\n'), 'text/csv');
    compare.textContent = '';
    compare.append(el('div', { class: 'sim-dialog' },
      el('div', { class: 'sim-dialog-head' }, el('h3', {}, `Comparaison · ${grid.name}`), el('span', { class: 'spacer' }), csvBtn, close),
      el('h4', {}, `Les 4 explorations, puis speed run ${PLANNERS[planner].label}`), tbl,
      el('p', { class: 'dim sim-note' }, 'Score = temps du meilleur run + temps d\'exploration ÷ 30 (APEC). La ligne surlignée gagne.'),
      el('h4', {}, 'Choisir le chemin du speed run'), ptbl,
      el('p', { class: 'dim sim-note' }, 'Dijkstra et A* trouvent le même chemin (le plus rapide) ; A* développe moins d\'états grâce à la distance au but. BFS donne le chemin le plus court en cases, souvent plus lent à cause des virages.')));
    compare.classList.remove('hidden');
  }
  compareBtn.onclick = openCompare;
  compare.addEventListener('click', (e) => {
    if (e.target === compare) compare.classList.add('hidden');
  });

  // ---------------------------------------------------------------------------
  // Commandes
  // ---------------------------------------------------------------------------
  const setPlaying = (on: boolean) => {
    if (mode === 'team') {
      if (on && (pb.timedOutNoGoal || pb.stepIdx >= timeline.length - 1)) {
        pb = initialPlayback();
        banner.classList.add('hidden');
        teamDrawn = -1;
      }
      pb = { ...pb, playing: on && timeline.length > 0 };
      tickAcc = 0;
      teamFrom = pb.stepIdx;
      playBtn.textContent = pb.playing ? '⏸' : '▶';
      return;
    }
    if (on && T >= endT()) {
      T = 0;
      lastIndex = -1;
      celebrateT = 0;
      banner.classList.add('hidden');
    }
    playing = on;
    playBtn.textContent = playing ? '⏸' : '▶';
  };
  const jumpTo = (i: number) => {
    playing = false;
    const k = Math.max(0, Math.min(frames.length - 1, i));
    T = frames[k].t;
    if (T < endT()) banner.classList.add('hidden');
    update(0);
  };
  const setSpeed = (k: number) => {
    speedIdx = Math.max(0, Math.min(SPEEDS.length - 1, k));
    speedBtn.textContent = `×${SPEEDS[speedIdx]}`;
  };
  const setTeamSpeed = (v: number) => {
    teamSpeed = Math.max(1, Math.min(10, Math.round(v)));
    teamSpeedIn.value = String(teamSpeed);
    teamSpeedLbl.firstChild!.textContent = `Vitesse (${teamSpeed}×) `;
  };
  const setCam = (m: CamMode) => {
    view.setCamera(m, true);
    for (const k of Object.keys(camBtns) as CamMode[]) camBtns[k].classList.toggle('active', k === m);
  };
  playBtn.onclick = () => setPlaying(mode === 'team' ? !pb.playing : !playing);
  restartBtn.onclick = () => {
    if (mode === 'team') {
      // « ↺ Début » : retour au premier pas, compteur de temps remis à zéro
      pb = initialPlayback();
      tickAcc = 0;
      teamFrom = 0;
      teamDrawn = -1;
      banner.classList.add('hidden');
      update(0);
      return;
    }
    T = 0;
    lastIndex = -1;
    celebrateT = 0;
    banner.classList.add('hidden');
    update(0);
  };
  stepBack.onclick = () => jumpTo(indexAt(T) - (T > frames[indexAt(T)].t ? 0 : 1));
  stepFwd.onclick = () => {
    if (mode === 'team') {
      // « ⏭ +1 Pas »
      pb = { ...pb, playing: false, stepIdx: Math.min(timeline.length - 1, pb.stepIdx + 1) };
      teamFrom = pb.stepIdx;
      update(0);
      return;
    }
    jumpTo(indexAt(T) + 1);
  };
  endBtn.onclick = () => jumpTo(frames.length - 1);
  speedBtn.onclick = () => setSpeed((speedIdx + 1) % SPEEDS.length);
  teamSpeedIn.oninput = () => setTeamSpeed(Number(teamSpeedIn.value));
  scrub.oninput = () => {
    playing = false;
    T = (Number(scrub.value) / 1000) * endT();
    banner.classList.add('hidden');
    update(0);
  };
  for (const k of Object.keys(camBtns) as CamMode[]) camBtns[k].onclick = () => setCam(k);
  closeBtn.onclick = () => opts.onClose?.();

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && t.closest('input[type=number], input[type=range], select')) return;
    const k = e.key;
    let used = true;
    if (k === 'Escape') {
      if (!compare.classList.contains('hidden')) compare.classList.add('hidden');
      else if (opts.onClose) opts.onClose();
      else used = false;
    } else if (step !== 2) used = false;
    else if (k === ' ' || k === 'k' || k === 'K') setPlaying(mode === 'team' ? !pb.playing : !playing);
    else if (k === 'ArrowRight') stepFwd.click();
    else if (k === 'ArrowLeft' && mode === 'race') stepBack.click();
    else if (k === 'Home') restartBtn.click();
    else if (k === 'End' && mode === 'race') endBtn.click();
    else if (k === '+' || k === '=') (mode === 'team' ? setTeamSpeed(teamSpeed + 1) : setSpeed(speedIdx + 1));
    else if (k === '-' || k === '_') (mode === 'team' ? setTeamSpeed(teamSpeed - 1) : setSpeed(speedIdx - 1));
    else if (k >= '1' && k <= '4') (mode === 'team' ? setTeamAlgo(TEAM_ORDER[Number(k) - 1]) : setExplorer(ORDER[Number(k) - 1]));
    else if (k === 'm' || k === 'M') setMode(mode === 'team' ? 'race' : 'team');
    else if (k === 'c' || k === 'C') {
      if (mode === 'team') setStep(3);
      else if (compare.classList.contains('hidden')) openCompare();
      else compare.classList.add('hidden');
    } else if (k === 'v' || k === 'V') {
      const modes: CamMode[] = ['overview', 'top', 'follow'];
      setCam(modes[(modes.indexOf(view.cameraMode) + 1) % modes.length]);
    } else used = false;
    if (used) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };
  window.addEventListener('keydown', onKey, true);

  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = lastNow ? Math.min(0.1, (now - lastNow) / 1000) : 0;
    lastNow = now;
    if (step !== 2) return;
    if (mode === 'race' && playing) {
      T += dt * SPEEDS[speedIdx];
      if (T >= endT()) {
        T = endT();
        playing = false;
      }
    }
    update(dt);
    view.render();
  };

  setSpeed(speedIdx);
  setTeamSpeed(teamSpeed);
  setCam('overview');
  renderModel();
  setGrid(grid, presentationBase);
  setMode(mode);
  setStep(step);
  raf = requestAnimationFrame(loop);

  let disposed = false;
  return {
    start: () => {
      if (step === 2) setPlaying(true);
    },
    pause: () => setPlaying(false),
    dispose: () => {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey, true);
      view.dispose();
      root.remove();
    },
  };
}
