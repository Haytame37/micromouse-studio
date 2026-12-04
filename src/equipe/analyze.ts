// Moteur d'analyse de la simulation de l'équipe — port fidèle, fonction par fonction, du moteur Python
// `final-project/micromouse-app/backend/engine/` (solvers.py et maze_io.py), de l'application de simulation de l'équipe.
//
// Même algorithme, mêmes règles de départage (ordre du tas Python : f, puis g, puis x, y, cap), mêmes arrondis
// (round() de Python, arrondi au pair) : les résultats sont identiques à ceux de l'API /api/analyze.
// Vérifié par tests/analyze.test.ts sur 13 labyrinthes de compétition, 3 pénalités de virage et les 2 modes.

import { gHas, type Grid } from '../core/grid.ts';

const NORTH = 0;
const DXP = [0, 1, 0, -1] as const;
const DYP = [1, 0, -1, 0] as const;
const INF = 1e9;

type Coord = [number, number];
/** murs[x][y] = [N, E, S, O] (booléens), comme le dictionnaire Python. */
type WallsMap = boolean[][][];

export interface Benchmark {
  id: 'bfs' | 'dijkstra' | 'astar' | 'flood_fill';
  label: string;
  role: string;
  mode: 'IEEE (Exploration)' | 'Connaissance totale';
  reached_goal: boolean;
  mms_score: number;
  total_steps: number;
  search_steps: number;
  speed_steps: number;
  turns_90: number;
  cells_explored: number;
  optimal_path_len: number;
  weighted_cost: number;
  time_ms: number;
  search_path: Coord[];
  path: Coord[];
  explored: Coord[];
}

export interface RefPath {
  total_steps: number;
  turns_90: number;
  weighted_cost: number;
  path: Coord[];
}

export interface Evaluation {
  exploration_enabled: boolean;
  shortest_path: RefPath;
  fastest_path: RefPath;
  benchmarks: Benchmark[];
}

export interface IeeeReport {
  standard: string;
  is_half_size: boolean;
  compliant: boolean;
  score_pct: number;
  passed_count: number;
  total_checks: number;
  entrances: number;
  checks: Array<{ rule: string; passed: boolean; detail: string }>;
}

/** round() de Python 3 : arrondi au plus proche, et au pair en cas d'égalité exacte. */
export function pyRound(x: number, digits = 0): number {
  const m = 10 ** digits;
  const v = x * m;
  const f = Math.floor(v);
  const diff = v - f;
  let r: number;
  if (diff > 0.5) r = f + 1;
  else if (diff < 0.5) r = f;
  else r = f % 2 === 0 ? f : f + 1;
  return r / m;
}

export function ieeeGoals(size: number): Coord[] {
  const c0 = Math.floor(size / 2) - 1; // size // 2 - 1
  const c1 = Math.floor(size / 2);
  return [[c0, c0], [c0, c1], [c1, c0], [c1, c1]];
}

const key = (x: number, y: number) => x * 4096 + y;

function wallsOf(g: Grid): WallsMap {
  const n = g.size;
  const out: WallsMap = [];
  for (let x = 0; x < n; x++) {
    out.push([]);
    for (let y = 0; y < n; y++) {
      const c = y * n + x;
      out[x].push([gHas(g, c, 0), gHas(g, c, 1), gHas(g, c, 2), gHas(g, c, 3)]);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// maze_io.py : conformité IEEE
// ---------------------------------------------------------------------------

export function countGoalEntrances(g: Grid): number {
  const goals = new Set(ieeeGoals(g.size).map(([x, y]) => key(x, y)));
  let entrances = 0;
  for (const [gx, gy] of ieeeGoals(g.size)) {
    for (let d = 0; d < 4; d++) {
      const nx = gx + DXP[d];
      const ny = gy + DYP[d];
      if (!goals.has(key(nx, ny)) && !gHas(g, gy * g.size + gx, d)) entrances++;
    }
  }
  return entrances;
}

export function checkIeee2020Compliance(g: Grid): IeeeReport {
  const size = g.size;
  const w = (x: number, y: number, d: number) => gHas(g, y * size + x, d);
  const isHalf = size > 16;
  const standard = isHalf ? 'Half-Size (≤32×32)' : 'Classic IEEE (16×16)';
  const sizeOk = isHalf ? size >= 16 && size <= 32 : size === 16;
  let startWalls = 0;
  for (let d = 0; d < 4; d++) if (w(0, 0, d)) startWalls++;
  const entrances = countGoalEntrances(g);
  const gatewayOk = isHalf ? entrances >= 1 : entrances === 1;
  let periphOk = true;
  for (let x = 0; x < size; x++) if (!(w(x, 0, 2) && w(x, size - 1, 0))) periphOk = false;
  for (let y = 0; y < size; y++) if (!(w(0, y, 3) && w(size - 1, y, 1))) periphOk = false;
  let missing = 0;
  const cp = size / 2;
  for (let px = 1; px < size; px++) {
    for (let py = 1; py < size; py++) {
      if (px === cp && py === cp) continue;
      const has = w(px - 1, py - 1, 0) || w(px - 1, py - 1, 1) || w(px, py, 2) || w(px, py, 3);
      if (!has) missing++;
    }
  }
  const latticeOk = missing === 0;
  const checks = [
    { rule: isHalf ? 'Dimensions Half-Size (≤ 32×32)' : 'Dimensions Classic (16×16)', passed: sizeOk, detail: `${size}×${size}` },
    { rule: 'Départ fermé sur 3 côtés', passed: startWalls === 3, detail: `${startWalls} murs` },
    { rule: isHalf ? "Entrée(s) zone d'arrivée (≥ 1)" : '1 seule entrée au centre', passed: gatewayOk, detail: `${entrances} entrée(s)` },
    { rule: 'Points de treillis & bordures', passed: latticeOk && periphOk, detail: latticeOk && periphOk ? 'OK' : `${missing} treillis` },
  ];
  const passed = checks.filter((c) => c.passed).length;
  return {
    standard, is_half_size: isHalf, compliant: passed === checks.length, score_pct: pyRound((100 * passed) / checks.length),
    passed_count: passed, total_checks: checks.length, entrances, checks,
  };
}

// ---------------------------------------------------------------------------
// solvers.py
// ---------------------------------------------------------------------------

function turnCounts(path: Coord[], startHeading = NORTH): [number, number] {
  if (path.length < 2) return [0, 0];
  let h = startHeading;
  let t90 = 0;
  let t180 = 0;
  for (let i = 1; i < path.length; i++) {
    const dx = path[i][0] - path[i - 1][0];
    const dy = path[i][1] - path[i - 1][1];
    let nd = 0;
    while (!(DXP[nd] === dx && DYP[nd] === dy)) nd++;
    const diff = (((nd - h) % 4) + 4) % 4;
    if (diff === 1 || diff === 3) t90++;
    else if (diff === 2) t180++;
    h = nd;
  }
  return [t90, t180];
}

/** Tas minimal ordonné comme heapq sur des tuples Python (comparaison lexicographique). */
class TupleHeap {
  private a: number[][] = [];
  get size(): number {
    return this.a.length;
  }
  private less(p: number[], q: number[]): boolean {
    for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return p[i] < q[i];
    return false;
  }
  push(t: number[]): void {
    const a = this.a;
    a.push(t);
    let i = a.length - 1;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (!this.less(a[i], a[j])) break;
      [a[i], a[j]] = [a[j], a[i]];
      i = j;
    }
  }
  pop(): number[] {
    const a = this.a;
    const top = a[0];
    const last = a.pop() as number[];
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.less(a[l], a[m])) m = l;
        if (r < a.length && this.less(a[r], a[m])) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}

/** Dijkstra (useHeuristic = false) / A* (true) unifié sur (x, y, cap) — _solve_graph. */
export function solveGraph(
  size: number, walls: WallsMap, start: Coord, startHeading: number, targets: Coord[],
  forwardCost: number, turnCost: number, useHeuristic: boolean, allowed: Set<number> | null = null,
): { path: Coord[]; cost: number; turns: number; expanded: number } {
  const tset = new Set(targets.map(([x, y]) => key(x, y)));
  const hFn = (x: number, y: number) => (useHeuristic ? forwardCost * Math.min(...targets.map(([gx, gy]) => Math.abs(x - gx) + Math.abs(y - gy))) : 0);
  const sk = (x: number, y: number, h: number) => (x * 4096 + y) * 4 + h;
  const gCost = new Map<number, number>();
  const parent = new Map<number, number>();
  const s0 = sk(start[0], start[1], startHeading);
  gCost.set(s0, 0);
  parent.set(s0, -1);
  const pq = new TupleHeap();
  pq.push([hFn(start[0], start[1]), 0, start[0], start[1], startHeading]);
  let goal = -1;
  let expanded = 0;
  while (pq.size) {
    const [, curG, x, y, h] = pq.pop();
    const st = sk(x, y, h);
    if (curG > (gCost.get(st) ?? Infinity)) continue;
    expanded++;
    if (tset.has(key(x, y))) {
      goal = st;
      break;
    }
    if (!walls[x][y][h]) {
      const nx = x + DXP[h];
      const ny = y + DYP[h];
      if (nx >= 0 && nx < size && ny >= 0 && ny < size && (allowed === null || allowed.has(key(nx, ny)) || tset.has(key(nx, ny)))) {
        const ns = sk(nx, ny, h);
        const ng = curG + forwardCost;
        if (ng < (gCost.get(ns) ?? Infinity)) {
          gCost.set(ns, ng);
          parent.set(ns, st);
          pq.push([ng + hFn(nx, ny), ng, nx, ny, h]);
        }
      }
    }
    for (const delta of [-1, 1]) {
      const nh = (((h + delta) % 4) + 4) % 4;
      const ns = sk(x, y, nh);
      const ng = curG + turnCost;
      if (ng < (gCost.get(ns) ?? Infinity)) {
        gCost.set(ns, ng);
        parent.set(ns, st);
        pq.push([ng + hFn(x, y), ng, x, y, nh]);
      }
    }
  }
  if (goal < 0) return { path: [], cost: Infinity, turns: 0, expanded };
  const coords: Coord[] = [];
  for (let cur = goal; cur !== -1; cur = parent.get(cur) as number) {
    const cell = (cur - (cur % 4)) / 4;
    const pt: Coord = [Math.floor(cell / 4096), cell % 4096];
    const last = coords[coords.length - 1];
    if (!last || last[0] !== pt[0] || last[1] !== pt[1]) coords.push(pt);
  }
  coords.reverse();
  const [t90, t180] = turnCounts(coords, startHeading);
  return { path: coords, cost: gCost.get(goal) as number, turns: t90 + 2 * t180, expanded };
}

/** _compute_flood_dist : distances (en cases) jusqu'aux cibles, murs inconnus supposés ouverts. dist[x][y]. */
export function computeFloodDist(size: number, known: WallsMap, targets: Coord[], allowed: Set<number> | null = null): number[][] {
  const dist = Array.from({ length: size }, () => new Array<number>(size).fill(INF));
  const tset = new Set(targets.map(([x, y]) => key(x, y)));
  const q: Coord[] = [];
  for (const [tx, ty] of targets) {
    dist[tx][ty] = 0;
    q.push([tx, ty]);
  }
  for (let head = 0; head < q.length; head++) {
    const [x, y] = q[head];
    const nd = dist[x][y] + 1;
    for (let d = 0; d < 4; d++) {
      if (known[x][y][d]) continue;
      const nx = x + DXP[d];
      const ny = y + DYP[d];
      if (nx >= 0 && nx < size && ny >= 0 && ny < size && dist[nx][ny] > nd) {
        if (allowed === null || allowed.has(key(nx, ny)) || tset.has(key(nx, ny))) {
          dist[nx][ny] = nd;
          q.push([nx, ny]);
        }
      }
    }
  }
  return dist;
}

function bfsShortestKnown(size: number, known: WallsMap, start: Coord, targets: (x: number, y: number) => boolean): Coord[] {
  const q: Coord[] = [start];
  const parent = new Map<number, number>([[key(start[0], start[1]), -1]]);
  let goal: Coord | null = null;
  for (let head = 0; head < q.length; head++) {
    const [x, y] = q[head];
    if (targets(x, y)) {
      goal = [x, y];
      break;
    }
    for (let d = 0; d < 4; d++) {
      if (known[x][y][d]) continue;
      const nx = x + DXP[d];
      const ny = y + DYP[d];
      if (nx >= 0 && nx < size && ny >= 0 && ny < size && !parent.has(key(nx, ny))) {
        parent.set(key(nx, ny), key(x, y));
        q.push([nx, ny]);
      }
    }
  }
  if (!goal) return [];
  const path: Coord[] = [];
  for (let c = key(goal[0], goal[1]); c !== -1; c = parent.get(c) as number) path.push([Math.floor(c / 4096), c % 4096]);
  return path.reverse();
}

export function initKnownWalls(size: number): WallsMap {
  const k: WallsMap = Array.from({ length: size }, () => Array.from({ length: size }, () => [false, false, false, false]));
  for (let x = 0; x < size; x++) {
    k[x][0][2] = true;
    k[x][size - 1][0] = true;
  }
  for (let y = 0; y < size; y++) {
    k[0][y][3] = true;
    k[size - 1][y][1] = true;
  }
  return k;
}

/** _sense : la souris lit les murs de sa case. `onWall` reçoit chaque mur lu (pour l'animation). */
function sense(size: number, truth: WallsMap, known: WallsMap, x: number, y: number, onWall?: (x: number, y: number, d: number) => void): void {
  for (let d = 0; d < 4; d++) {
    if (truth[x][y][d]) {
      if (onWall && !known[x][y][d]) onWall(x, y, d);
      known[x][y][d] = true;
      const nx = x + DXP[d];
      const ny = y + DYP[d];
      if (nx >= 0 && nx < size && ny >= 0 && ny < size) known[nx][ny][(d + 2) % 4] = true;
    }
  }
}

export interface ExploreTrace {
  known: WallsMap;
  visited: Set<number>;
  searchPath: Coord[];
  /** cap final si la souris est revenue au départ, sinon -1 */
  endH: number;
  /** index (dans searchPath) de l'arrivée au but, -1 si jamais atteint */
  goalIndex: number;
  /** murs lus à chaque étape : sensed[i] = murs découverts en quittant la case searchPath[i] */
  sensed: Array<Array<[number, number, number]>>;
}

/** _explore_flood_fill : exploration Flood-Fill à l'aveugle (0,0) → but → (0,0). */
export function exploreFloodFill(size: number, truth: WallsMap, goals: Coord[], stepLimit: number): ExploreTrace {
  const known = initKnownWalls(size);
  let x = 0;
  let y = 0;
  let h = NORTH;
  const visited = new Set<number>([key(0, 0)]);
  const searchPath: Coord[] = [[0, 0]];
  const sensed: ExploreTrace['sensed'] = [[]];
  let goalIndex = -1;
  const navigate = (targets: Coord[]): boolean => {
    const tset = new Set(targets.map(([a, b]) => key(a, b)));
    while (!tset.has(key(x, y)) && searchPath.length - 1 < stepLimit) {
      sense(size, truth, known, x, y, (a, b, d) => sensed[searchPath.length - 1].push([a, b, d]));
      const dist = computeFloodDist(size, known, targets);
      let bestD = -1;
      let best: [number, number] = [INF, 1];
      for (const off of [0, 1, 3, 2]) {
        const d = (h + off) % 4;
        if (known[x][y][d]) continue;
        const nx = x + DXP[d];
        const ny = y + DYP[d];
        if (nx >= 0 && nx < size && ny >= 0 && ny < size) {
          const sc: [number, number] = [dist[nx][ny], off === 0 ? 0 : 1];
          if (sc[0] < best[0] || (sc[0] === best[0] && sc[1] < best[1])) {
            best = sc;
            bestD = d;
          }
        }
      }
      if (bestD < 0 || best[0] >= INF) return false;
      h = bestD;
      x += DXP[h];
      y += DYP[h];
      visited.add(key(x, y));
      searchPath.push([x, y]);
      sensed.push([]);
    }
    return tset.has(key(x, y));
  };
  const reached = navigate(goals);
  if (reached) goalIndex = searchPath.length - 1;
  const returned = reached ? navigate([[0, 0]]) : false;
  return { known, visited, searchPath, endH: returned ? h : -1, goalIndex, sensed };
}

/** _explore_online_bfs : exploration BFS en ligne à l'aveugle (0,0) → but → (0,0). */
export function exploreOnlineBfs(size: number, truth: WallsMap, goals: Coord[], stepLimit: number): ExploreTrace {
  const known = initKnownWalls(size);
  let x = 0;
  let y = 0;
  const visited = new Set<number>([key(0, 0)]);
  const searchPath: Coord[] = [[0, 0]];
  const sensed: ExploreTrace['sensed'] = [[]];
  let goalIndex = -1;
  const walkTo = (targets: Coord[], exploreUnvisited: boolean): boolean => {
    const tset = new Set(targets.map(([a, b]) => key(a, b)));
    while (!tset.has(key(x, y)) && searchPath.length - 1 < stepLimit) {
      sense(size, truth, known, x, y, (a, b, d) => sensed[searchPath.length - 1].push([a, b, d]));
      const anyUnvisited = visited.size < size * size;
      const want = exploreUnvisited && anyUnvisited
        ? (a: number, b: number) => tset.has(key(a, b)) || !visited.has(key(a, b))
        : (a: number, b: number) => tset.has(key(a, b));
      const seg = bfsShortestKnown(size, known, [x, y], want);
      if (seg.length < 2) return false;
      [x, y] = seg[1];
      visited.add(key(x, y));
      searchPath.push([x, y]);
      sensed.push([]);
    }
    return tset.has(key(x, y));
  };
  const reached = walkTo(goals, true);
  if (reached) goalIndex = searchPath.length - 1;
  const returned = reached ? walkTo([[0, 0]], false) : false;
  if (!returned || searchPath.length < 2) return { known, visited, searchPath, endH: -1, goalIndex, sensed };
  const dx = searchPath[searchPath.length - 1][0] - searchPath[searchPath.length - 2][0];
  const dy = searchPath[searchPath.length - 1][1] - searchPath[searchPath.length - 2][1];
  let endH = NORTH;
  for (let d = 0; d < 4; d++) if (DXP[d] === dx && DYP[d] === dy) endH = d;
  return { known, visited, searchPath, endH, goalIndex, sensed };
}

/** Speed run du Flood Fill : descente du gradient (distance au but) sur les cases visitées. */
export function floodDescent(size: number, known: WallsMap, visited: Set<number>, goals: Coord[], endH: number, stepLimit: number): { path: Coord[]; reached: boolean } {
  const dist = computeFloodDist(size, known, goals, visited);
  const gset = new Set(goals.map(([a, b]) => key(a, b)));
  const sp: Coord[] = [[0, 0]];
  let cx = 0;
  let cy = 0;
  let ch = endH;
  while (!gset.has(key(cx, cy)) && sp.length < stepLimit) {
    let bestD = -1;
    let best: [number, number] = [INF, 1];
    for (const off of [0, 1, 3, 2]) {
      const d = (ch + off) % 4;
      if (known[cx][cy][d]) continue;
      const nx = cx + DXP[d];
      const ny = cy + DYP[d];
      if (nx >= 0 && nx < size && ny >= 0 && ny < size && (visited.has(key(nx, ny)) || gset.has(key(nx, ny)))) {
        const sc: [number, number] = [dist[nx][ny], off === 0 ? 0 : 1];
        if (sc[0] < best[0] || (sc[0] === best[0] && sc[1] < best[1])) {
          best = sc;
          bestD = d;
        }
      }
    }
    if (bestD < 0 || best[0] >= INF) break;
    ch = bestD;
    cx += DXP[ch];
    cy += DYP[ch];
    sp.push([cx, cy]);
  }
  return { path: sp, reached: gset.has(key(cx, cy)) };
}

export function stepLimitFor(size: number): number {
  return Math.max(4000, size * size * 12);
}

function formatResult(
  id: Benchmark['id'], label: string, role: string, exploration: boolean, searchPath: Coord[], speedPath: Coord[],
  visited: Set<number>, weightedCost: number, speedTurns: number, timeMs: number, reached: boolean,
): Benchmark {
  const searchSteps = exploration ? Math.max(0, searchPath.length - 1) : 0;
  const speedSteps = Math.max(0, speedPath.length - 1);
  const mms = reached ? Math.max(0, pyRound(2000 - (weightedCost + 0.1 * searchSteps))) : 0;
  const explored: Coord[] = exploration ? [...visited].sort((a, b) => a - b).map((k) => [Math.floor(k / 4096), k % 4096] as Coord) : [];
  return {
    id, label, role, mode: exploration ? 'IEEE (Exploration)' : 'Connaissance totale', reached_goal: reached, mms_score: mms,
    total_steps: searchSteps + speedSteps, search_steps: searchSteps, speed_steps: speedSteps, turns_90: speedTurns,
    cells_explored: visited.size, optimal_path_len: speedSteps, weighted_cost: reached ? pyRound(weightedCost, 1) : 0,
    time_ms: pyRound(timeMs, 2), search_path: exploration ? searchPath : [], path: speedPath, explored,
  };
}

export const TEAM_ALGOS: ReadonlyArray<{ id: Benchmark['id']; label: string; role: string; heuristic: boolean; exploration: 'bfs' | 'flood' }> = [
  { id: 'bfs', label: 'BFS (Plus court chemin)', role: 'Minimise les cases', heuristic: false, exploration: 'bfs' },
  { id: 'dijkstra', label: 'Dijkstra Pondéré', role: 'Minimise pas + virages (sans heuristique)', heuristic: false, exploration: 'flood' },
  { id: 'astar', label: 'A* Pondéré Virages', role: 'Minimise pas + virages (avec heuristique)', heuristic: true, exploration: 'flood' },
  { id: 'flood_fill', label: 'Flood Fill (IEEE)', role: 'Standard Micromouse IEEE', heuristic: true, exploration: 'flood' },
];

/** evaluate_all : les 4 algorithmes, avec ou sans exploration IEEE. */
export function evaluateAll(g: Grid, forwardCost = 1, turnCost = 2, exploration = true): Evaluation {
  const size = g.size;
  const goals = ieeeGoals(size);
  const truth = wallsOf(g);
  const stepLimit = stepLimitFor(size);
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  const shortest = solveGraph(size, truth, [0, 0], NORTH, goals, 1, 0, false);
  const shortestSteps = Math.max(0, shortest.path.length - 1);
  const fastest = solveGraph(size, truth, [0, 0], NORTH, goals, forwardCost, turnCost, true);
  const fastestSteps = Math.max(0, fastest.path.length - 1);

  const benchmarks: Benchmark[] = [];
  for (const a of TEAM_ALGOS) {
    const tCost = a.id === 'bfs' ? 0 : turnCost;
    const t0 = now();
    let searchPath: Coord[] = [];
    let visited = new Set<number>();
    let sp: Coord[] = [];
    let spCost = 0;
    let spTurns = 0;
    let reached = false;
    if (exploration) {
      const ex = a.exploration === 'bfs' ? exploreOnlineBfs(size, truth, goals, stepLimit) : exploreFloodFill(size, truth, goals, stepLimit);
      searchPath = ex.searchPath;
      visited = ex.visited;
      if (ex.endH >= 0) {
        if (a.id === 'flood_fill') {
          const d = floodDescent(size, ex.known, visited, goals, ex.endH, stepLimit);
          sp = d.path;
          const [t90, t180] = turnCounts(sp, ex.endH);
          spTurns = t90 + 2 * t180;
          spCost = (sp.length - 1) * forwardCost + spTurns * turnCost;
          reached = d.reached;
        } else {
          const r = solveGraph(size, ex.known, [0, 0], ex.endH, goals, forwardCost, tCost, a.heuristic, visited);
          sp = r.path;
          spCost = r.cost;
          spTurns = r.turns;
          if (a.id === 'bfs' && sp.length) spCost = (sp.length - 1) * forwardCost + spTurns * turnCost;
          reached = sp.length > 0;
        }
      }
    } else {
      const r = solveGraph(size, truth, [0, 0], NORTH, goals, forwardCost, tCost, a.heuristic);
      sp = r.path;
      spCost = r.cost;
      spTurns = r.turns;
      if (a.id === 'bfs' && sp.length) spCost = (sp.length - 1) * forwardCost + spTurns * turnCost;
      reached = sp.length > 0;
    }
    benchmarks.push(formatResult(a.id, a.label, a.role, exploration, searchPath, sp, visited, spCost, spTurns, now() - t0, reached));
  }
  return {
    exploration_enabled: exploration,
    shortest_path: { total_steps: shortestSteps, turns_90: shortest.turns, weighted_cost: pyRound(shortestSteps * forwardCost + shortest.turns * turnCost, 1), path: shortest.path },
    fastest_path: { total_steps: fastestSteps, turns_90: fastest.turns, weighted_cost: pyRound(fastest.cost, 1), path: fastest.path },
    benchmarks,
  };
}

/** serialize_txt de l'équipe : format .txt de mms avec des « + » aux coins (sans étiquettes S / G). */
export function teamTxt(g: Grid): string {
  const n = g.size;
  const w = (x: number, y: number, d: number) => gHas(g, y * n + x, d);
  const hline = (y: number, d: number) => '+' + Array.from({ length: n }, (_, x) => (w(x, y, d) ? '---' : '   ')).join('+') + '+';
  const lines = [hline(n - 1, 0)];
  for (let y = n - 1; y >= 0; y--) {
    let row = w(0, y, 3) ? '|' : ' ';
    for (let x = 0; x < n; x++) row += '   ' + (w(x, y, 1) ? '|' : ' ');
    lines.push(row, hline(y, 2));
  }
  return lines.join('\n') + '\n';
}

/** Écriture d'un float comme Python (79 → « 79.0 »). */
const pyFloat = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : String(v));

/** CSV « 2 modes inclus », mêmes colonnes que l'export de l'application de l'équipe. */
export function benchmarkCsv(withExp: Evaluation, withoutExp: Evaluation): string {
  const rows = [['Algorithme', 'Mode', 'But_Atteint', 'Score_MMS', 'Pas_Totaux', 'Pas_Exploration', 'Best_Run_Pas', 'Virages_90', 'Cases_Explorees', 'Cout_Pondere', 'Temps_ms']];
  for (const b of [...withExp.benchmarks, ...withoutExp.benchmarks]) {
    rows.push([b.label, b.mode, b.reached_goal ? 'Oui' : 'Non', String(b.mms_score), String(b.total_steps), String(b.search_steps), String(b.speed_steps), String(b.turns_90), String(b.cells_explored), pyFloat(b.weighted_cost), pyFloat(b.time_ms)]);
  }
  return rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\r\n') + '\r\n';
}

export { wallsOf };
export type { Coord, WallsMap };
