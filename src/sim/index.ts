// Simulateur Micromouse intégré au Studio : exploration à l'aveugle, speed run, chrono et score,
// comparaison des algorithmes. Utilisable seul (#/sim) ou pendant la présentation (touche S).

import './sim.css';
import type { Maze } from '../core/maze.ts';
import { checkRules, parseMazeFile, toNum, toTxt, type Grid } from '../core/grid.ts';
import {
  DEFAULT_MODEL, EXPLORERS, PLANNERS, knownOpen, optimalRun, planPath, quarterTurns, simulate, speedRunFrames, trueOpen,
  type ExplorerId, type Frame, type PlannerId, type RobotModel, type Simulation,
} from '../core/solvers.ts';
import { goalCells } from '../core/grid.ts';
import { SAMPLES } from './samples.ts';
import { SimView, headingOf, type CamMode } from './view3d.ts';
import { isTeamAppOpen, openTeamApp } from '../equipe/ouvrir.ts';

export interface SimHandle {
  start(): void;
  pause(): void;
  dispose(): void;
}

export interface SimOptions {
  /** Bouton « fermer » (et Échap) : retour à la présentation ou à la configuration. */
  onClose?: () => void;
  closeLabel?: string;
}

type Attrs = Record<string, string>;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: Array<Node | string>): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids);
  return e;
}

/** Thème du simulateur mémorisé dans le navigateur ('light' par défaut, 'dark'). */
const THEME_KEY = 'micromouse-studio:sim-theme';

const fmt = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d).replace('.', ',') : '—');
const SPEEDS = [1, 2, 5, 10, 20];
const GAP = 1.2;
const ORDER: ExplorerId[] = ['left', 'right', 'flood', 'full'];

function download(name: string, text: string, type = 'text/plain'): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function mountSimulation(container: HTMLElement, maze: Maze, opts: SimOptions = {}): SimHandle {
  const presentation: Grid = { name: `Labyrinthe de la présentation (seed ${maze.seed})`, size: 16, walls: maze.walls };
  let grid = presentation;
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
  let raf = 0;
  let lastNow = 0;
  let imported: Grid | null = null;

  // ---------------------------------------------------------------------------
  // Interface
  // ---------------------------------------------------------------------------
  const root = el('div', { class: 'sim' });
  const mazeSel = el('select', { title: 'Labyrinthe' });
  const fileIn = el('input', { type: 'file', accept: '.txt,.num', class: 'hidden' });
  const importBtn = el('button', { title: 'Importer un labyrinthe .txt ou .num (format du simulateur mms)' }, 'Importer…');
  const exportBtn = el('button', { title: 'Exporter ce labyrinthe (.txt et .num) pour le simulateur mms' }, 'Exporter');
  const closeBtn = el('button', { class: 'primary', title: 'Échap' }, opts.closeLabel ?? 'Fermer', ' ', el('kbd', {}, 'Échap'));
  const themeBtn = el('button', { class: 'sim-theme' });
  const teamBtn = el('button', { title: 'Ouvrir l\u2019application de simulation de l\u2019équipe, telle quelle (Échap pour revenir)' }, 'Application de l\u2019équipe ', el('kbd', {}, 'M'));
  const top = el('header', { class: 'sim-top' },
    el('div', { class: 'sim-title' }, el('span', { class: 'sim-dot' }), 'Simulateur'),
    mazeSel, importBtn, fileIn, exportBtn, el('span', { class: 'spacer' }), teamBtn, themeBtn, closeBtn);
  if (!opts.onClose) closeBtn.classList.add('hidden');

  const stage = el('div', { class: 'sim-stage' });
  const chrono = el('div', { class: 'sim-chrono' });
  const phaseChip = el('div', { class: 'sim-phase' });
  const banner = el('div', { class: 'sim-banner hidden' });
  const legend = el('div', { class: 'sim-legend' },
    el('span', {}, el('i', { style: 'background:#ffb340' }), 'exploration'),
    el('span', {}, el('i', { style: 'background:#4aa8ff' }), 'retour'),
    el('span', {}, el('i', { style: 'background:#79dd6f' }), 'speed run'),
    el('span', {}, el('i', { style: 'background:#35d3c0' }), 'mur découvert'));
  const playBtn = el('button', { class: 'primary sim-play', title: 'Espace' }, '▶');
  const restartBtn = el('button', { title: 'Recommencer (Début)' }, '↺');
  const stepBack = el('button', { title: 'Étape précédente (←)' }, '⏮');
  const stepFwd = el('button', { title: 'Étape suivante (→)' }, '⏭');
  const endBtn = el('button', { title: 'Aller à la fin (Fin)' }, '⏩');
  const speedBtn = el('button', { title: 'Vitesse de lecture (+ / −)', class: 'sim-speed' });
  const scrub = el('input', { type: 'range', min: '0', max: '1000', value: '0', class: 'sim-scrub' });
  const camBtns: Record<CamMode, HTMLButtonElement> = {
    overview: el('button', { title: 'Vue d\'ensemble (V)' }, 'Ensemble'),
    top: el('button', { title: 'Vue du dessus (V)' }, 'Dessus'),
    follow: el('button', { title: 'Suivre le robot (V)' }, 'Suivre'),
  };
  const transport = el('div', { class: 'sim-transport' }, restartBtn, stepBack, playBtn, stepFwd, endBtn, speedBtn, scrub,
    el('div', { class: 'seg' }, camBtns.overview, camBtns.top, camBtns.follow));
  stage.append(el('div', { class: 'sim-hud' }, chrono, phaseChip), legend, banner, transport);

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
  const rules = el('div', { class: 'sim-rules' });
  const modelBox = el('div', { class: 'sim-model' });
  const side = el('aside', { class: 'sim-side' },
    el('section', {}, el('h4', {}, '1 · Exploration (à l\'aveugle)'), exList),
    el('section', {}, el('h4', {}, '2 · Speed run (carte apprise)'), plList, el('p', { class: 'dim sim-note' }, 'Dijkstra et A* comptent un virage comme ', el('b', {}, String(model.turnCost)), ' cases : le plus rapide n\'est pas toujours le plus court.')),
    el('section', {}, el('h4', {}, 'Résultats'), stats, compareBtn),
    el('details', {}, el('summary', {}, 'Règles du labyrinthe'), rules),
    el('details', {}, el('summary', {}, 'Hypothèses du robot'), modelBox));
  const compare = el('div', { class: 'sim-modal hidden' });
  root.append(top, el('div', { class: 'sim-body' }, stage, side), compare);
  container.append(root);

  const view = new SimView(stage);
  stage.prepend(view.canvas);

  // thème : clair par défaut, sombre au choix ; mémorisé dans le navigateur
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
    if (imported) mazeSel.append(el('option', { value: 'imp' }, `Importé : ${imported.name}`));
  }
  fillSources();
  mazeSel.onchange = () => {
    const v = mazeSel.value;
    if (v === 'pres') setGrid(presentation);
    else if (v === 'imp' && imported) setGrid(imported);
    else {
      const s = SAMPLES.find((x) => `s:${x.id}` === v);
      if (s) setGrid(s.load());
    }
  };
  importBtn.onclick = () => fileIn.click();
  fileIn.onchange = async () => {
    const f = fileIn.files?.[0];
    fileIn.value = '';
    if (!f) return;
    try {
      const g = parseMazeFile(f.name, await f.text());
      if (g.size > 32) throw new Error(`grille ${g.size} × ${g.size} : 32 × 32 au maximum.`);
      imported = g;
      fillSources();
      mazeSel.value = 'imp';
      setGrid(g);
    } catch (e) {
      showBanner(`Import impossible : ${(e as Error).message}`, 'error');
    }
  };
  exportBtn.onclick = () => {
    const base = grid === presentation ? `micromouse-studio-seed-${maze.seed}` : grid.name.replace(/[^\w-]+/g, '_');
    download(`${base}.txt`, toTxt(grid));
    download(`${base}.num`, toNum(grid));
  };

  // ---------------------------------------------------------------------------
  // Simulation et lecture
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
    banner.classList.add('hidden');
    renderSide();
    update(0);
  }

  function setGrid(g: Grid): void {
    grid = g;
    view.setGrid(g);
    rebuild();
    renderRules();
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
    for (const [k, label, step] of fields) {
      const inp = el('input', { type: 'number', step: String(step), min: String(step), value: String(model[k]) });
      inp.onchange = () => {
        const v = Number(inp.value);
        if (Number.isFinite(v) && v > 0) {
          model = { ...model, [k]: v };
          rebuild();
        } else inp.value = String(model[k]);
      };
      modelBox.append(el('label', { class: 'row' }, el('span', {}, label), inp));
    }
    const reset = el('button', {}, 'Valeurs par défaut');
    reset.onclick = () => {
      model = { ...DEFAULT_MODEL };
      renderModel();
      rebuild();
    };
    modelBox.append(el('p', { class: 'dim sim-note' }, 'Capteurs parfaits, pas de glissement : la simulation est optimiste par rapport au vrai robot.'), reset);
  }

  // ---------------------------------------------------------------------------
  // Comparaison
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
    const pb = el('tbody');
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
        pb.append(el('tr', { class: id === planner ? 'sel' : '' }, el('td', {}, el('b', {}, PLANNERS[id].label)), el('td', {}, mapName), el('td', {}, String(p.path.length - 1)), el('td', {}, String(p.turns)), el('td', {}, fmt(t, 2)), el('td', {}, String(p.expanded)), el('td', {}, fmt(p.ms, 2))));
        csv.push([grid.name, PLANNERS[id].label, mapName, String(p.path.length - 1), String(p.turns), fmt(t, 2), String(p.expanded), fmt(p.ms, 2)]);
      }
    }
    ptbl.append(pb);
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
  const setCam = (m: CamMode) => {
    view.setCamera(m, true);
    for (const k of Object.keys(camBtns) as CamMode[]) camBtns[k].classList.toggle('active', k === m);
  };
  playBtn.onclick = () => setPlaying(!playing);
  restartBtn.onclick = () => {
    T = 0;
    lastIndex = -1;
    celebrateT = 0;
    banner.classList.add('hidden');
    update(0);
  };
  stepBack.onclick = () => jumpTo(indexAt(T) - (T > frames[indexAt(T)].t ? 0 : 1));
  stepFwd.onclick = () => jumpTo(indexAt(T) + 1);
  endBtn.onclick = () => jumpTo(frames.length - 1);
  speedBtn.onclick = () => setSpeed((speedIdx + 1) % SPEEDS.length);
  scrub.oninput = () => {
    playing = false;
    T = (Number(scrub.value) / 1000) * endT();
    banner.classList.add('hidden');
    update(0);
  };
  for (const k of Object.keys(camBtns) as CamMode[]) camBtns[k].onclick = () => setCam(k);
  closeBtn.onclick = () => opts.onClose?.();
  const openTeam = () => {
    setPlaying(false);
    openTeamApp();
  };
  teamBtn.onclick = openTeam;

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || isTeamAppOpen()) return;
    const t = e.target as HTMLElement | null;
    if (t && t.closest('input[type=number], select')) return;
    const k = e.key;
    let used = true;
    if (k === 'Escape') {
      if (!compare.classList.contains('hidden')) compare.classList.add('hidden');
      else if (opts.onClose) opts.onClose();
      else used = false;
    } else if (k === ' ' || k === 'k' || k === 'K') setPlaying(!playing);
    else if (k === 'ArrowRight') stepFwd.click();
    else if (k === 'ArrowLeft') stepBack.click();
    else if (k === 'Home') restartBtn.click();
    else if (k === 'End') endBtn.click();
    else if (k === '+' || k === '=') setSpeed(speedIdx + 1);
    else if (k === '-' || k === '_') setSpeed(speedIdx - 1);
    else if (k >= '1' && k <= '4') setExplorer(ORDER[Number(k) - 1]);
    else if (k === 'c' || k === 'C') {
      if (compare.classList.contains('hidden')) openCompare();
      else compare.classList.add('hidden');
    } else if (k === 'm' || k === 'M') openTeam();
    else if (k === 'v' || k === 'V') {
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
    if (playing) {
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
  setCam('overview');
  renderModel();
  setGrid(grid);
  raf = requestAnimationFrame(loop);

  let disposed = false;
  return {
    start: () => setPlaying(true),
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
