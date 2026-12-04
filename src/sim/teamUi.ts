// Étapes 1 et 3 du pipeline de l'équipe (App.jsx et DashboardCharts.jsx d'origine) :
// import + validation IEEE + vérification visuelle des murs, puis tableau de bord (jauges, KPI, barres par algorithme).
// Mêmes contenus, mêmes libellés et mêmes couleurs (Open Colors) que l'original ; seul le thème suit le Studio.

import { parseMazeFile, toNum, type Grid } from '../core/grid.ts';
import { benchmarkCsv, checkIeee2020Compliance, evaluateAll, teamTxt, type Benchmark, type Evaluation, type IeeeReport } from '../core/analyze.ts';
import { convertGrayImage, pngGamma, pngRgbaToGray, rgbaToGray, type GrayImage, type ImageConversion } from '../core/imageMaze.ts';
import { download, el, svg } from './dom.ts';
import { dashboardKpis } from './teamPlayback.ts';
import { simCredit } from './credits.ts';

export const ALGO_COLORS: Record<Benchmark['id'], string> = {
  astar: '#12b886', // Open Color Teal 6
  dijkstra: '#7950f2', // Violet 6
  bfs: '#228be6', // Blue 6
  flood_fill: '#f08c00', // Yellow 7
};
export const EXPLORE_COLOR = '#fcc419';

export const TURN_COSTS: ReadonlyArray<[number, string]> = [
  [2, 'Standard (2× ligne droite)'],
  [3, 'Élevée (3× — privilégie lignes droites)'],
  [1, 'Faible (1×)'],
];

export interface TeamAnalysis {
  /** maze_name (nom du fichier sans extension) */
  name: string;
  grid: Grid;
  ieee: IeeeReport;
  withExp: Evaluation;
  withoutExp: Evaluation;
  turnCost: number;
  /** image de contrôle (photo redressée + murs détectés), seulement pour un import d'image */
  debug: HTMLCanvasElement | null;
  /** chemin suivi par la conversion d'image */
  method?: ImageConversion['method'];
}

export function analyze(grid: Grid, name: string, turnCost: number, debug: HTMLCanvasElement | null = null, method?: ImageConversion['method']): TeamAnalysis {
  return {
    name, grid, turnCost, debug, method,
    ieee: checkIeee2020Compliance(grid),
    withExp: evaluateAll(grid, 1, turnCost, true),
    withoutExp: evaluateAll(grid, 1, turnCost, false),
  };
}

/** Décode une image avec le navigateur, en niveaux de gris comme cv2.imread(…, IMREAD_GRAYSCALE). */
export async function decodeImage(file: Blob): Promise<GrayImage> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error("Impossible de décoder l'image fournie.");
  }
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const img = ctx.getImageData(0, 0, c.width, c.height);
  // même conversion en gris qu'OpenCV : celle de libpng pour un PNG, celle de cvtColor sinon
  const gamma = pngGamma(new Uint8Array(await file.arrayBuffer()));
  return gamma === null ? rgbaToGray(img.data, c.width, c.height) : pngRgbaToGray(img.data, c.width, c.height, gamma);
}

/** Image de contrôle de l'original : photo redressée en gris, murs détectés tracés en vert. */
export function debugOverlay(conv: ImageConversion): HTMLCanvasElement {
  const { warped, size, cells } = conv;
  const c = document.createElement('canvas');
  c.width = warped.width;
  c.height = warped.height;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const img = ctx.createImageData(warped.width, warped.height);
  for (let i = 0; i < warped.data.length; i++) {
    const v = warped.data[i];
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const cell = warped.width / size;
  ctx.strokeStyle = 'rgb(80,200,60)';
  ctx.lineWidth = 4; // 2 px dans l'original (image affichée en 1024) ; 4 px restent lisibles une fois réduite
  ctx.beginPath();
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const [n, e, s, w] = cells[x][y];
      const r = size - 1 - y;
      const x0 = Math.round(x * cell);
      const x1 = Math.round((x + 1) * cell);
      const y0 = Math.round(r * cell);
      const y1 = Math.round((r + 1) * cell);
      const seg = (ax: number, ay: number, bx: number, by: number) => {
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
      };
      if (n) seg(x0, y0, x1, y0);
      if (e) seg(x1, y0, x1, y1);
      if (s) seg(x0, y1, x1, y1);
      if (w) seg(x0, y0, x0, y1);
    }
  }
  ctx.stroke();
  c.className = 'tm-debug';
  return c;
}

/** Import d'un fichier comme l'API /api/analyze : .num / .txt lus directement, sinon conversion d'image. */
export async function importFile(file: File, size: number): Promise<{ grid: Grid; name: string; debug: HTMLCanvasElement | null; method?: ImageConversion['method'] }> {
  const name = file.name.replace(/\.[^.]+$/, '') || 'maze';
  const ext = (file.name.match(/\.[^.]+$/)?.[0] ?? '').toLowerCase();
  if (ext === '.num' || ext === '.txt') {
    const grid = parseMazeFile(file.name, await file.text());
    if (grid.size > 32) throw new Error(`grille ${grid.size} × ${grid.size} : 32 × 32 au maximum.`);
    return { grid: { ...grid, name }, name, debug: null };
  }
  const gray = await decodeImage(file);
  const conv = convertGrayImage(gray, size, name);
  return { grid: conv.grid, name, debug: debugOverlay(conv), method: conv.method };
}

// ---------------------------------------------------------------------------
// Étape 1 : Import & Validation IEEE
// ---------------------------------------------------------------------------

export interface ImportStepState {
  analysis: TeamAnalysis;
  /** fichier choisi dans la zone d'import (null = labyrinthe courant) */
  file: File | null;
  /** taille demandée pour les images : 0 = détection automatique */
  size: number;
  loading: boolean;
  error: string;
}

export interface ImportStepActions {
  pickFile(f: File): void;
  setSize(n: number): void;
  setTurnCost(v: number): void;
  analyze(): void;
  goto3d(): void;
}

function turnCostSelect(value: number, onChange: (v: number) => void): HTMLSelectElement {
  const sel = el('select');
  const opts = TURN_COSTS.some(([v]) => v === value) ? TURN_COSTS : [...TURN_COSTS, [value, `Personnalisée (${value}×)`] as [number, string]];
  for (const [v, label] of opts) sel.append(el('option', { value: String(v) }, label));
  sel.value = String(value);
  sel.onchange = () => onChange(Number(sel.value));
  return sel;
}
export { turnCostSelect };

export function renderImportStep(host: HTMLElement, st: ImportStepState, act: ImportStepActions): void {
  host.textContent = '';
  const a = st.analysis;
  const input = el('input', { type: 'file', accept: '.png,.jpg,.jpeg,.bmp,.num,.txt', class: 'hidden' });
  input.onchange = () => {
    const f = input.files?.[0];
    input.value = '';
    if (f) act.pickFile(f);
  };
  const zone = el('div', { class: 'tm-upload', tabindex: '0', role: 'button' },
    el('div', { class: 'tm-upload-title' }, st.file ? `Fichier sélectionné : ${st.file.name}` : 'Cliquez ici ou glissez une photo (.png, .jpg) ou un labyrinthe (.num, .txt)'),
    el('div', { class: 'tm-upload-sub' }, st.file ? 'Le système convertit l\'image, vérifie les règles IEEE et prépare la simulation 3D.' : `Labyrinthe actuel : ${a.grid.name}. Le système convertit l'image, vérifie les règles IEEE et prépare la simulation 3D.`),
    input);
  zone.onclick = () => input.click();
  zone.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      input.click();
    }
  };
  zone.ondragover = (e) => {
    e.preventDefault();
    zone.classList.add('over');
  };
  zone.ondragleave = () => zone.classList.remove('over');
  zone.ondrop = (e) => {
    e.preventDefault();
    zone.classList.remove('over');
    const f = e.dataTransfer?.files?.[0];
    if (f) act.pickFile(f);
  };

  const sizeSel = el('select');
  for (const [v, label] of [[0, 'Détection automatique (16×16 / 32×32)'], [16, '16×16 (Classic IEEE)'], [32, '32×32 (Half-Size)']] as const) sizeSel.append(el('option', { value: String(v) }, label));
  sizeSel.value = String(st.size);
  sizeSel.onchange = () => act.setSize(Number(sizeSel.value));
  const go = el('button', { class: 'primary' }, st.loading ? 'Analyse en cours...' : 'Analyser & Préparer');
  if (st.loading) go.setAttribute('disabled', '');
  go.onclick = () => act.analyze();
  const to3d = el('button', { class: 'tm-teal' }, 'Voir en 3D →');
  to3d.onclick = () => act.goto3d();
  const controls = el('div', { class: 'tm-controls' },
    el('label', { class: 'tm-field' }, 'Taille de grille (images)', sizeSel),
    el('label', { class: 'tm-field' }, 'Pénalité virage 90°', turnCostSelect(st.analysis.turnCost, act.setTurnCost)),
    go, to3d);
  const card = el('div', { class: 'tm-card' }, zone, controls);
  if (st.error) card.append(el('div', { class: 'tm-error' }, st.error));

  // conformité IEEE
  const r = a.ieee;
  const list = el('div', { class: 'tm-ieee' });
  for (const c of r.checks) list.append(el('div', { class: 'tm-ieee-item' }, el('span', {}, c.rule), el('span', { class: `tm-badge ${c.passed ? 'teal' : 'yellow'}` }, `${c.passed ? '✔ ' : '⚠ '}${c.detail}`)));
  const dlNum = el('button', { class: 'tm-teal' }, 'Télécharger .num (mms)');
  dlNum.onclick = () => download(`${a.name}.num`, toNum(a.grid));
  const dlTxt = el('button', {}, 'Télécharger .txt (mms)');
  dlTxt.onclick = () => download(`${a.name}.txt`, teamTxt(a.grid));
  const ieeeCard = el('div', { class: 'tm-card' },
    el('div', { class: 'tm-card-head' }, el('h3', {}, `Conformité ${r.standard || 'Règles IEEE'}`), el('span', { class: `tm-badge ${r.compliant ? 'teal' : 'yellow'}` }, `${r.passed_count} / ${r.total_checks} règles`)),
    list, el('div', { class: 'tm-controls' }, dlNum, dlTxt));
  const visual = el('div', { class: 'tm-card' }, el('h3', {}, 'Vérification Visuelle des Murs'));
  if (a.debug) {
    a.debug.classList.add('tm-debug');
    visual.append(el('div', { class: 'tm-canvas-wrap' }, a.debug));
    if (a.method) visual.append(el('p', { class: 'tm-muted' }, a.method === 'perspective' ? 'Contour du labyrinthe trouvé : image redressée en perspective.' : a.method === 'crop' ? 'Contour non rectangulaire : image recadrée sur le labyrinthe.' : 'Aucun contour assez grand : image entière redimensionnée.'));
  } else {
    visual.append(el('p', { class: 'tm-muted' }, `Fichier importé directement au format ${a.grid.size}×${a.grid.size} (.num / .txt). Passez à l'étape 2 pour le visualiser en 3D.`));
  }
  host.append(card, el('div', { class: 'tm-split' }, ieeeCard, visual), el('p', { class: 'tm-credit' }, simCredit()));
}

// ---------------------------------------------------------------------------
// Étape 3 : Dashboard & KPIs
// ---------------------------------------------------------------------------

/** Jauge demi-donut en SVG (SemiDonutGauge d'origine). */
export function semiDonutGauge(title: string, value: number, color: string, subtitle: string, max = 100, unit = '%'): HTMLElement {
  const pct = Math.max(0, Math.min(1, max > 0 ? value / max : 0));
  const r = 68;
  const cx = 90;
  const cy = 84;
  const circ = Math.PI * r;
  const d = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
  const g = svg('svg', { viewBox: '0 0 180 105', class: 'tm-gauge-svg' },
    svg('path', { d, fill: 'none', stroke: 'var(--tm-track)', 'stroke-width': '16', 'stroke-linecap': 'round' }),
    svg('path', { d, fill: 'none', stroke: color, 'stroke-width': '16', 'stroke-linecap': 'round', 'stroke-dasharray': String(circ), 'stroke-dashoffset': String(circ * (1 - pct)), class: 'tm-gauge-arc' }),
    svg('text', { x: String(cx), y: String(cy - 12), 'text-anchor': 'middle', 'font-size': '24', 'font-weight': '700', fill: 'currentColor' }, `${value}${unit}`));
  return el('div', { class: 'tm-gauge' }, el('div', { class: 'tm-kpi-title' }, title), g, el('div', { class: 'tm-kpi-sub center' }, subtitle));
}

/** Une ligne par algorithme, 4 métriques (RichAlgoBarChart d'origine). */
export function richAlgoBarChart(benchmarks: Benchmark[]): HTMLElement {
  const maxSteps = Math.max(...benchmarks.map((b) => b.total_steps), 1);
  const maxTurns = Math.max(...benchmarks.map((b) => b.turns_90), 1);
  const maxBest = Math.max(...benchmarks.map((b) => b.speed_steps), 1);
  const legend = el('div', { class: 'tm-legend' },
    ...[['#12b886', 'Score MMS (/2000)'], ['#228be6', 'Pas totaux'], ['#fcc419', 'Virages 90°'], ['#7950f2', 'Best Run (pas)']].map(([c, t]) => el('span', {}, el('i', { style: `background:${c}` }), t)));
  const rows = el('div', { class: 'tm-algos' });
  for (const b of benchmarks) {
    const metrics = [
      { val: b.mms_score ?? 0, max: 2000, color: '#12b886', label: 'Score MMS', suffix: '/2000' },
      { val: b.total_steps, max: maxSteps, color: '#228be6', label: 'Pas totaux', suffix: '' },
      { val: b.turns_90, max: maxTurns, color: '#fcc419', label: 'Virages 90°', suffix: '' },
      { val: b.speed_steps, max: maxBest, color: '#7950f2', label: 'Best Run', suffix: ' pas' },
    ];
    rows.append(el('div', { class: 'tm-algo' },
      el('div', { class: 'tm-algo-title' },
        el('span', {}, el('i', { class: 'tm-dot', style: `background:${ALGO_COLORS[b.id]}` }), b.label, ' ', el('span', { class: 'tm-role' }, `— ${b.role}`)),
        el('span', { class: 'tm-badge blue' }, b.mode)),
      ...metrics.map((m) => el('div', { class: 'tm-bar-row' },
        el('span', { class: 'tm-bar-name' }, m.label),
        el('div', { class: 'tm-bar-track' }, el('div', { class: 'tm-bar-fill', style: `width:${Math.max(4, Math.round((m.val / m.max) * 100))}%;background:${m.color}` })),
        el('span', { class: 'tm-bar-val' }, `${m.val}${m.suffix}`)))));
  }
  return el('div', {}, legend, rows);
}

export function explorationPill(on: boolean, long: boolean, toggle: () => void): HTMLButtonElement {
  const b = el('button', { class: `tm-pill ${on ? 'yellow' : 'blue'}`, title: 'Exploration IEEE à l\'aveugle, ou connaissance totale du labyrinthe' },
    long ? (on ? 'Mode : Exploration IEEE (ON)' : 'Mode : Connaissance totale (OFF)') : on ? 'Exploration : ON' : 'Exploration : OFF');
  b.onclick = toggle;
  return b;
}

export function renderDashboard(host: HTMLElement, a: TeamAnalysis, exploration: boolean, toggleExploration: () => void): void {
  host.textContent = '';
  const view = exploration ? a.withExp : a.withoutExp;
  const k = dashboardKpis({ ...view, size: a.grid.size });
  const csv = el('button', {}, 'Exporter CSV (2 modes inclus)');
  csv.onclick = () => download(`${a.name}_benchmark_complet.csv`, benchmarkCsv(a.withExp, a.withoutExp), 'text/csv');
  const head = el('div', { class: 'tm-controls tm-between' },
    el('div', { class: 'tm-inline' }, el('span', { class: 'tm-label' }, 'Affichage des KPIs :'), explorationPill(exploration, true, toggleExploration)),
    csv);
  const n2 = a.grid.size * a.grid.size;
  const kpis = el('div', { class: 'tm-kpis' },
    semiDonutGauge(`Conformité ${a.ieee.standard || 'IEEE'}`, a.ieee.score_pct, a.ieee.compliant ? '#12b886' : '#fcc419', `${a.ieee.passed_count}/${a.ieee.total_checks} règles respectées`),
    semiDonutGauge('Efficacité Speed Run IEEE', k.speedRatioPct, '#228be6', 'Ratio vs optimum théorique'),
    semiDonutGauge(view.exploration_enabled ? 'Exploration A* / Flood Fill' : 'Couverture Carte', k.explorePct, '#7950f2',
      view.exploration_enabled ? `${k.astar?.cells_explored || 0} / ${n2} cases visitées` : 'Connaissance totale (100%)'),
    el('div', { class: 'tm-kpi-card' },
      el('div', { class: 'tm-kpi-title' }, 'Plus Court vs Plus Rapide'),
      el('div', { class: 'tm-kpi-value' }, `${view.shortest_path.total_steps} vs ${view.fastest_path.total_steps} pas`),
      el('div', { class: 'tm-kpi-sub' }, k.turnSaved > 0 ? `✔ ${k.turnSaved} virage(s) économisé(s) grâce à A* pondéré.` : '✔ Chemin le plus court déjà optimal en virages.')));
  const chart = el('div', { class: 'tm-card' },
    el('h3', {}, `Comparaison des Algorithmes (${exploration ? 'Mode Exploration IEEE' : 'Mode Connaissance totale'})`),
    richAlgoBarChart(view.benchmarks));
  host.append(head, kpis, chart, el('p', { class: 'tm-credit' }, `${simCredit()} · Score MMS (/2000) = max(0, 2000 − (coût du Best Run + 0,1 × pas d'exploration)), inspiré du score du simulateur mms.`));
}
