// Simulation Micromouse — exploration à l'aveugle, planification du speed run, chronométrage et score.
// Logique pure (aucune dépendance au DOM ni à three.js), testée sous Node.
//
// « Course chronométrée » : extension du Studio, inspirée du moteur Python de l'équipe (dont le port fidèle est
// src/core/analyze.ts) ; ajoute le suivi de mur, l'exploration complète, des temps simulés et le score APEC.
// Hypothèses de simulation (à dire en soutenance) : capteurs parfaits, pas de glissement, virages à
// vitesse réduite. Le temps est calculé avec un modèle simple de notre robot (RobotModel).

import { DX, DY, gHas, gNext, goalCells, isGoal, type Grid } from './grid.ts';

export type ExplorerId = 'left' | 'right' | 'flood' | 'full';
export type PlannerId = 'bfs' | 'dijkstra' | 'astar';
export type Phase = 'search' | 'return' | 'speed';
export type Outcome = 'ok' | 'loop' | 'timeout' | 'stuck';

export const EXPLORERS: Record<ExplorerId, { label: string; short: string; info: string }> = {
  left: { label: 'Suivi de mur (main gauche)', short: 'Main gauche', info: 'garde toujours le mur à sa gauche' },
  right: { label: 'Suivi de mur (main droite)', short: 'Main droite', info: 'garde toujours le mur à sa droite' },
  flood: { label: 'Floodfill', short: 'Floodfill', info: 'numérote les cases jusqu\'au but et descend vers le plus petit numéro' },
  full: { label: 'Exploration complète', short: 'Exploration complète', info: 'visite toutes les cases avant de courir' },
};

export const PLANNERS: Record<PlannerId, { label: string; info: string }> = {
  bfs: { label: 'BFS (moins de cases)', info: 'chemin le plus court en nombre de cases' },
  dijkstra: { label: 'Dijkstra (cases + virages)', info: 'chemin le plus rapide : un virage coûte plus qu\'une case' },
  astar: { label: 'A* (cases + virages)', info: 'même résultat que Dijkstra, guidé par la distance au but' },
};

/** Modèle de temps de notre robot (moteurs N20). Valeurs prudentes, réglables. */
export interface RobotModel {
  /** côté d'une case (m) */
  cellM: number;
  /** vitesse en exploration (m/s) */
  vExplore: number;
  /** durée d'un quart de tour en exploration (s) */
  turnExplore: number;
  /** vitesse maximale en speed run (m/s) */
  vMax: number;
  /** accélération en speed run (m/s²) */
  accel: number;
  /** vitesse dans les virages en speed run (m/s) : virage en arc de cercle de rayon ½ case, sans s'arrêter */
  vTurn: number;
  /** coût d'un quart de tour pour Dijkstra / A*, en « cases » */
  turnCost: number;
  /** temps maximal dans le labyrinthe (s) : 10 min (IEEE), 7 min (All Japan) */
  limitS: number;
}

export const DEFAULT_MODEL: RobotModel = {
  cellM: 0.18,
  vExplore: 0.5,
  turnExplore: 0.3,
  vMax: 1.5,
  accel: 2,
  vTurn: 0.5,
  turnCost: 2,
  limitS: 600,
};

/** Une étape animée : la souris arrive dans `cell`, orientée `dir`, à l'instant `t` (s, chrono du labyrinthe). */
export interface Frame {
  cell: number;
  dir: number;
  phase: Phase;
  t: number;
  /** Murs découverts en arrivant ici : (case × 4 + côté), un mur présent. */
  walls: number[];
  /** Côtés observés en arrivant ici (case × 4 + côté), murs ou passages. */
  seen: number[];
}

export interface Knowledge {
  /** murs connus (bit d = mur vu côté d) */
  walls: Uint8Array;
  /** côtés observés (bit d = côté d vu, mur ou passage) */
  seen: Uint8Array;
  visited: Uint8Array;
}

export interface Exploration {
  explorer: ExplorerId;
  frames: Frame[];
  outcome: Outcome;
  reachedGoal: boolean;
  /** Chrono au premier passage dans le but (= temps du 1er run), NaN si jamais atteint. */
  tGoal: number;
  /** true si la souris est revenue au départ (condition pour lancer un speed run). */
  returned: boolean;
  /** Temps total passé dans le labyrinthe pendant l'exploration (aller + retour). */
  tMaze: number;
  /** Cases différentes visitées. */
  cells: number;
  /** Nombre de déplacements d'une case. */
  steps: number;
  know: Knowledge;
  endDir: number;
}

export interface PlanResult {
  planner: PlannerId;
  path: number[];
  /** quarts de tour (un demi-tour = 2) */
  turns: number;
  /** coût pondéré : cases + virages × turnCost */
  cost: number;
  /** nœuds développés par la recherche */
  expanded: number;
  ms: number;
}

export interface SpeedRun {
  plan: PlanResult;
  frames: Frame[];
  /** durée du speed run (s) */
  time: number;
}

export interface Simulation {
  grid: Grid;
  model: RobotModel;
  exploration: Exploration;
  speed: SpeedRun | null;
  /** Score de chaque run (s) : 1er run = temps jusqu'au but ; speed run = temps + temps d'exploration ÷ 30. */
  scoreSearch: number;
  scoreSpeed: number;
  /** meilleur score (s), Infinity si le but n'est jamais atteint */
  score: number;
}

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

/** Quarts de tour pour passer de la direction a à b (0, 1 ou 2). */
export function quarterTurns(a: number, b: number): number {
  const d = (b - a + 4) & 3;
  return d === 0 ? 0 : d === 2 ? 2 : 1;
}

export function dirTo(size: number, a: number, b: number): number {
  const dx = (b % size) - (a % size);
  const dy = ((b / size) | 0) - ((a / size) | 0);
  for (let d = 0; d < 4; d++) if (DX[d] === dx && DY[d] === dy) return d;
  throw new Error(`cases non voisines ${a} → ${b}`);
}

/** Quarts de tour le long d'un chemin, en partant orienté startDir. */
export function pathTurns(size: number, path: readonly number[], startDir: number): number {
  let h = startDir;
  let t = 0;
  for (let i = 1; i < path.length; i++) {
    const d = dirTo(size, path[i - 1], path[i]);
    t += quarterTurns(h, d);
    h = d;
  }
  return t;
}

function newKnowledge(size: number): Knowledge {
  const n = size * size;
  const k: Knowledge = { walls: new Uint8Array(n), seen: new Uint8Array(n), visited: new Uint8Array(n) };
  // le bord est connu d'avance
  for (let c = 0; c < n; c++) {
    for (let d = 0; d < 4; d++) {
      if (gNext(size, c, d) < 0) {
        k.walls[c] |= 1 << d;
        k.seen[c] |= 1 << d;
      }
    }
  }
  return k;
}

/** La souris observe les 4 côtés de sa case (capteurs parfaits). Renvoie les nouveautés. */
function sense(g: Grid, k: Knowledge, cell: number, wallsOut: number[], seenOut: number[]): void {
  for (let d = 0; d < 4; d++) {
    if (k.seen[cell] & (1 << d)) continue;
    const wall = gHas(g, cell, d);
    k.seen[cell] |= 1 << d;
    seenOut.push(cell * 4 + d);
    if (wall) {
      k.walls[cell] |= 1 << d;
      wallsOut.push(cell * 4 + d);
    }
    const n = gNext(g.size, cell, d);
    if (n >= 0) {
      const o = (d + 2) & 3;
      k.seen[n] |= 1 << o;
      if (wall) k.walls[n] |= 1 << o;
    }
  }
}

const INF = 0x3fffffff;

/**
 * Distances (en cases) jusqu'à `targets` en supposant ouverts les côtés inconnus : la carte
 * « optimiste » du floodfill. `walls` = murs connus (ou vrais murs, en connaissance totale).
 */
export function floodDistances(size: number, walls: Uint8Array, targets: readonly number[], out?: Int32Array): Int32Array {
  const dist = out ?? new Int32Array(size * size);
  dist.fill(INF);
  const q = new Int32Array(size * size);
  let head = 0;
  let tail = 0;
  for (const t of targets) {
    dist[t] = 0;
    q[tail++] = t;
  }
  while (head < tail) {
    const c = q[head++];
    const nd = dist[c] + 1;
    for (let d = 0; d < 4; d++) {
      if (walls[c] & (1 << d)) continue;
      const n = gNext(size, c, d);
      if (n >= 0 && dist[n] > nd) {
        dist[n] = nd;
        q[tail++] = n;
      }
    }
  }
  return dist;
}
export const FLOOD_INF = INF;

// ---------------------------------------------------------------------------
// Exploration
// ---------------------------------------------------------------------------

/** Ordre de préférence des directions : tout droit, droite, gauche, demi-tour. */
const PREF = [0, 1, 3, 2] as const;

export function explore(g: Grid, explorer: ExplorerId, model: RobotModel = DEFAULT_MODEL): Exploration {
  const size = g.size;
  const k = newKnowledge(size);
  const goals = goalCells(size);
  const frames: Frame[] = [];
  let cell = 0;
  let dir = 0;
  let t = 0;
  let steps = 0;
  let tGoal = NaN;
  let outcome: Outcome = 'ok';
  const cellT = model.cellM / model.vExplore;
  const dist = new Int32Array(size * size);

  const w0: number[] = [];
  const s0: number[] = [];
  k.visited[0] = 1;
  sense(g, k, 0, w0, s0);
  frames.push({ cell: 0, dir: 0, phase: 'search', t: 0, walls: w0, seen: s0 });

  const move = (d: number, phase: Phase): void => {
    const n = gNext(size, cell, d);
    t += quarterTurns(dir, d) * model.turnExplore + cellT;
    dir = d;
    cell = n;
    steps++;
    k.visited[n] = 1;
    const ws: number[] = [];
    const ss: number[] = [];
    sense(g, k, n, ws, ss);
    frames.push({ cell: n, dir, phase, t, walls: ws, seen: ss });
    if (Number.isNaN(tGoal) && isGoal(size, n)) tGoal = t;
  };
  const known = (c: number, d: number) => (k.walls[c] & (1 << d)) !== 0;

  /** Floodfill vers `targets` jusqu'à y arriver. */
  const floodTo = (targets: readonly number[], phase: Phase): boolean => {
    const tset = new Set(targets);
    while (!tset.has(cell)) {
      if (t > model.limitS) {
        outcome = 'timeout';
        return false;
      }
      floodDistances(size, k.walls, targets, dist);
      let best = -1;
      let bestD = INF;
      for (const off of PREF) {
        const d = (dir + off) & 3;
        if (known(cell, d)) continue;
        const n = gNext(size, cell, d);
        if (n >= 0 && dist[n] < bestD) {
          bestD = dist[n];
          best = d;
        }
      }
      if (best < 0 || bestD >= INF) {
        outcome = 'stuck';
        return false;
      }
      move(best, phase);
    }
    return true;
  };

  /** Premier pas du plus court chemin (carte optimiste) vers la case la plus proche vérifiant `want`. */
  const stepToward = (want: (c: number) => boolean): number => {
    const prev = new Int32Array(size * size).fill(-1);
    const q = new Int32Array(size * size);
    let head = 0;
    let tail = 0;
    prev[cell] = cell;
    // départ : on essaie d'abord tout droit, pour des trajets plus fluides
    for (const off of PREF) {
      const d = (dir + off) & 3;
      if (known(cell, d)) continue;
      const n = gNext(size, cell, d);
      if (n >= 0 && prev[n] < 0) {
        prev[n] = cell;
        q[tail++] = n;
      }
    }
    while (head < tail) {
      const c = q[head++];
      if (want(c)) {
        let x = c;
        while (prev[x] !== cell) x = prev[x];
        return dirTo(size, cell, x);
      }
      // on ne traverse que des cases connues (les côtés d'une case non visitée sont inconnus)
      if (!k.visited[c]) continue;
      for (let d = 0; d < 4; d++) {
        if (known(c, d)) continue;
        const n = gNext(size, c, d);
        if (n >= 0 && prev[n] < 0) {
          prev[n] = c;
          q[tail++] = n;
        }
      }
    }
    return -1;
  };

  if (explorer === 'left' || explorer === 'right') {
    const turn = explorer === 'left' ? [3, 0, 1, 2] : [1, 0, 3, 2];
    const states = new Uint8Array(size * size * 4);
    states[0] = 1;
    while (!isGoal(size, cell)) {
      if (t > model.limitS) {
        outcome = 'timeout';
        break;
      }
      let d = -1;
      for (const off of turn) {
        const dd = (dir + off) & 3;
        if (!gHas(g, cell, dd)) {
          d = dd;
          break;
        }
      }
      if (d < 0) {
        outcome = 'stuck';
        break;
      }
      move(d, 'search');
      const s = cell * 4 + dir;
      if (states[s]) {
        // même case, même orientation : la souris tourne en rond, elle ne trouvera jamais le but
        outcome = 'loop';
        break;
      }
      states[s] = 1;
    }
  } else if (explorer === 'flood') {
    floodTo(goals, 'search');
  } else {
    // exploration complète : la case non visitée la plus proche, jusqu'à ce qu'il n'y en ait plus
    let phase: Phase = 'search';
    for (;;) {
      if (t > model.limitS) {
        outcome = 'timeout';
        break;
      }
      const d = stepToward((c) => !k.visited[c]);
      if (d < 0) break;
      move(d, phase);
      if (isGoal(size, cell)) phase = 'return';
    }
  }

  const reachedGoal = !Number.isNaN(tGoal);
  let returned = false;
  if (reachedGoal && outcome === 'ok') {
    if (explorer === 'flood' || explorer === 'full') {
      // retour au départ : le floodfill continue d'apprendre en revenant
      returned = floodTo([0], 'return');
    } else {
      // suiveur de mur : retour par le plus court chemin connu
      const back = planPath(size, knownOpen(k), cell, dir, [0], 'bfs', model.turnCost);
      for (let i = 1; i < back.path.length; i++) move(dirTo(size, back.path[i - 1], back.path[i]), 'return');
      returned = cell === 0;
    }
  }
  let cells = 0;
  for (let i = 0; i < k.visited.length; i++) cells += k.visited[i];
  return { explorer, frames, outcome, reachedGoal, tGoal, returned, tMaze: t, cells, steps, know: k, endDir: dir };
}

// ---------------------------------------------------------------------------
// Planification (speed run)
// ---------------------------------------------------------------------------

export type OpenFn = (cell: number, d: number) => boolean;

/** Passage connu : côté observé et sans mur. */
export function knownOpen(k: Knowledge): OpenFn {
  return (c, d) => (k.seen[c] & (1 << d)) !== 0 && (k.walls[c] & (1 << d)) === 0;
}
export function trueOpen(g: Grid): OpenFn {
  return (c, d) => !gHas(g, c, d);
}

/** Tas binaire minimal sur (priorité, valeur). */
class MinHeap {
  private p: number[] = [];
  private v: number[] = [];
  get size(): number {
    return this.v.length;
  }
  push(pr: number, val: number): void {
    const p = this.p;
    const v = this.v;
    let i = v.length;
    p.push(pr);
    v.push(val);
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (p[j] <= pr) break;
      p[i] = p[j];
      v[i] = v[j];
      i = j;
    }
    p[i] = pr;
    v[i] = val;
  }
  pop(): number {
    const p = this.p;
    const v = this.v;
    const top = v[0];
    const lp = p.pop() as number;
    const lv = v.pop() as number;
    const n = v.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && p[c + 1] < p[c]) c++;
        if (p[c] >= lp) break;
        p[i] = p[c];
        v[i] = v[c];
        i = c;
      }
      p[i] = lp;
      v[i] = lv;
    }
    return top;
  }
}

/**
 * Chemin de `start` (orienté startDir) vers l'une des `targets`.
 * BFS : minimise les cases. Dijkstra / A* : minimise cases + virages × turnCost, sur les états (case, orientation).
 */
export function planPath(size: number, open: OpenFn, start: number, startDir: number, targets: readonly number[], planner: PlannerId, turnCost: number): PlanResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const n = size * size;
  const tset = new Uint8Array(n);
  for (const t of targets) tset[t] = 1;
  let path: number[] = [];
  let expanded = 0;
  if (planner === 'bfs') {
    const prev = new Int32Array(n).fill(-1);
    const q = new Int32Array(n);
    let head = 0;
    let tail = 0;
    prev[start] = start;
    q[tail++] = start;
    let goal = -1;
    while (head < tail) {
      const c = q[head++];
      expanded++;
      if (tset[c]) {
        goal = c;
        break;
      }
      for (const off of PREF) {
        const d = (startDir + off) & 3;
        if (!open(c, d)) continue;
        const nb = gNext(size, c, d);
        if (nb >= 0 && prev[nb] < 0) {
          prev[nb] = c;
          q[tail++] = nb;
        }
      }
    }
    if (goal >= 0) {
      for (let c = goal; ; c = prev[c]) {
        path.push(c);
        if (c === start) break;
      }
      path.reverse();
    }
  } else {
    // états : case × 4 + orientation
    const g = new Float64Array(n * 4).fill(Infinity);
    const prev = new Int32Array(n * 4).fill(-1);
    const closed = new Uint8Array(n * 4);
    const tx = targets.map((c) => c % size);
    const ty = targets.map((c) => (c / size) | 0);
    const h = (c: number): number => {
      if (planner !== 'astar') return 0;
      const x = c % size;
      const y = (c / size) | 0;
      let m = Infinity;
      for (let i = 0; i < tx.length; i++) m = Math.min(m, Math.abs(x - tx[i]) + Math.abs(y - ty[i]));
      return m;
    };
    const heap = new MinHeap();
    const s0 = start * 4 + startDir;
    g[s0] = 0;
    heap.push(h(start), s0);
    let goalState = -1;
    while (heap.size) {
      const s = heap.pop();
      if (closed[s]) continue;
      closed[s] = 1;
      expanded++;
      const c = s >> 2;
      const d = s & 3;
      if (tset[c]) {
        goalState = s;
        break;
      }
      const relax = (ns: number, cost: number, cell: number) => {
        const ng = g[s] + cost;
        if (ng < g[ns]) {
          g[ns] = ng;
          prev[ns] = s;
          heap.push(ng + h(cell), ns);
        }
      };
      if (open(c, d)) {
        const nb = gNext(size, c, d);
        if (nb >= 0) relax(nb * 4 + d, 1, nb);
      }
      relax(c * 4 + ((d + 1) & 3), turnCost, c);
      relax(c * 4 + ((d + 3) & 3), turnCost, c);
    }
    if (goalState >= 0) {
      for (let s = goalState; s >= 0; s = prev[s]) {
        const c = s >> 2;
        if (path[path.length - 1] !== c) path.push(c);
        if (s === s0) break;
      }
      path.reverse();
    }
  }
  if (path.length === 0 && tset[start]) path = [start];
  const turns = path.length > 1 ? pathTurns(size, path, startDir) : 0;
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return { planner, path, turns, cost: path.length ? path.length - 1 + turns * turnCost : Infinity, expanded, ms: t1 - t0 };
}

// ---------------------------------------------------------------------------
// Chronométrage du speed run : profil trapézoïdal sur chaque ligne droite, virages en arc à vTurn
// ---------------------------------------------------------------------------

/**
 * Temps pour parcourir x mètres d'une ligne droite de L mètres, entrée à v0 et sortie à v1 au plus
 * (accélération a, vitesse plafonnée à vMax).
 */
export function straightTime(x: number, L: number, v0: number, v1: number, vMax: number, a: number): number {
  const v1e = Math.min(v1, Math.sqrt(v0 * v0 + 2 * a * L));
  const vp = Math.min(vMax, Math.sqrt((2 * a * L + v0 * v0 + v1e * v1e) / 2));
  const d1 = Math.max(0, (vp * vp - v0 * v0) / (2 * a));
  const d3 = Math.max(0, (vp * vp - v1e * v1e) / (2 * a));
  const d2 = Math.max(0, L - d1 - d3);
  const t1 = (vp - v0) / a;
  if (x <= d1) return (-v0 + Math.sqrt(v0 * v0 + 2 * a * x)) / a;
  if (x <= d1 + d2) return t1 + (x - d1) / vp;
  const xd = Math.min(x - d1 - d2, d3);
  return t1 + d2 / vp + (vp - Math.sqrt(Math.max(0, vp * vp - 2 * a * xd))) / a;
}

export function speedRunFrames(size: number, path: readonly number[], startDir: number, model: RobotModel, t0 = 0): { frames: Frame[]; time: number } {
  const frames: Frame[] = [{ cell: path[0], dir: startDir, phase: 'speed', t: t0, walls: [], seen: [] }];
  const arcT = (Math.PI / 2) * (model.cellM / 2) / model.vTurn;
  let t = t0;
  let dir = startDir;
  let v = 0;
  let i = 1;
  while (i < path.length) {
    const d = dirTo(size, path[i - 1], path[i]);
    const q = quarterTurns(dir, d);
    if (q > 0) {
      // virage : en arc à vTurn si on roule, sur place (comme en exploration) si on part de l'arrêt
      t += v > 0 ? q * arcT : q * model.turnExplore;
      v = v > 0 ? model.vTurn : 0;
    }
    dir = d;
    let j = i;
    while (j + 1 < path.length && dirTo(size, path[j], path[j + 1]) === d) j++;
    const nCells = j - i + 1;
    const L = nCells * model.cellM;
    // dernière ligne droite : on franchit l'arrivée lancé
    const vOut = j === path.length - 1 ? model.vMax : model.vTurn;
    for (let k = 1; k <= nCells; k++) {
      frames.push({ cell: path[i + k - 1], dir: d, phase: 'speed', t: t + straightTime(k * model.cellM, L, v, vOut, model.vMax, model.accel), walls: [], seen: [] });
    }
    t += straightTime(L, L, v, vOut, model.vMax, model.accel);
    v = Math.min(vOut, Math.sqrt(v * v + 2 * model.accel * L));
    i = j + 1;
  }
  return { frames, time: t - t0 };
}

// ---------------------------------------------------------------------------
// Simulation complète et comparaisons
// ---------------------------------------------------------------------------

export function simulate(g: Grid, explorer: ExplorerId, planner: PlannerId, model: RobotModel = DEFAULT_MODEL): Simulation {
  const ex = explore(g, explorer, model);
  let speed: SpeedRun | null = null;
  if (ex.returned) {
    const plan = planPath(g.size, knownOpen(ex.know), 0, 0, goalCells(g.size), planner, model.turnCost);
    if (plan.path.length > 1) {
      const sr = speedRunFrames(g.size, plan.path, 0, model);
      speed = { plan, frames: sr.frames, time: sr.time };
    }
  }
  // APEC : score = temps du run + temps passé dans le labyrinthe avant ce run ÷ 30
  const scoreSearch = ex.reachedGoal ? ex.tGoal : Infinity;
  const scoreSpeed = speed ? speed.time + ex.tMaze / 30 : Infinity;
  return { grid: g, model, exploration: ex, speed, scoreSearch, scoreSpeed, score: Math.min(scoreSearch, scoreSpeed) };
}

/** Référence : meilleur chemin avec la carte complète (ce qu'un robot omniscient ferait). */
export function optimalRun(g: Grid, planner: PlannerId = 'astar', model: RobotModel = DEFAULT_MODEL): SpeedRun | null {
  const plan = planPath(g.size, trueOpen(g), 0, 0, goalCells(g.size), planner, model.turnCost);
  if (plan.path.length < 2) return null;
  const sr = speedRunFrames(g.size, plan.path, 0, model);
  return { plan, frames: sr.frames, time: sr.time };
}

/** Le suiveur de mur atteint-il le but ? (utilisé par le générateur pour piéger les suiveurs, comme en compétition) */
export function wallFollowerReachesGoal(g: Grid, hand: 'left' | 'right'): boolean {
  return explore(g, hand, { ...DEFAULT_MODEL, limitS: Infinity }).reachedGoal;
}
