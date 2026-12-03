// Labyrinthe Micromouse 16×16 — logique pure (aucune dépendance à three.js ni au DOM).
//
// Conventions :
//  - cellule (x, y), x de 0 (ouest) à 15 (est), y de 0 (sud) à 15 (nord). Départ = (0, 0), coin bas-gauche.
//  - directions : 0 = Nord (+y), 1 = Est (+x), 2 = Sud (−y), 3 = Ouest (−x).
//  - walls[idx] : masque de bits, bit d = mur présent sur le côté d de la cellule.
//  - zone d'arrivée : bloc central 2×2 (7..8, 7..8), une seule entrée.

export const SIZE = 16;
export const NORTH = 0;
export const EAST = 1;
export const SOUTH = 2;
export const WEST = 3;
export const DX = [0, 1, 0, -1] as const;
export const DY = [1, 0, -1, 0] as const;
export const DIR_NAMES = ['N', 'E', 'S', 'O'] as const;

/** Seuil de recherche de seed et bornes imposées par le cahier des charges. */
export const SEED_SEARCH_LIMIT = 2000;
export const MIN_TURNS = 12;
/** Écart minimal (en cellules le long du trajet) entre deux arrêts, et avec le départ / l'arrivée. */
export const STOP_SPACING = 2;

export function idx(x: number, y: number): number {
  return y * SIZE + x;
}
export function cx(i: number): number {
  return i % SIZE;
}
export function cy(i: number): number {
  return (i / SIZE) | 0;
}
export function opposite(d: number): number {
  return (d + 2) & 3;
}
export function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < SIZE && y < SIZE;
}
export function isCenter(x: number, y: number): boolean {
  return (x === 7 || x === 8) && (y === 7 || y === 8);
}

// ---------------------------------------------------------------------------
// PRNG déterministe
// ---------------------------------------------------------------------------

/** Mulberry32 : PRNG 32 bits rapide et déterministe. Retourne des nombres dans [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return function next(): number {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mélange déterministe de plusieurs entiers en une seed 32 bits (dérivation seed/cellule/face…). */
export function hash32(...values: number[]): number {
  let h = 0x811c9dc5 | 0;
  for (let i = 0; i < values.length; i++) {
    let k = values[i] | 0;
    k = Math.imul(k, 0xcc9e2d51);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, 0x1b873593);
    h ^= k;
    h = (h << 13) | (h >>> 19);
    h = (Math.imul(h, 5) + 0xe6546b64) | 0;
  }
  h ^= values.length;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Normalise une seed saisie par l'utilisateur (entier 32 bits non signé). */
export function normalizeSeed(n: number): number {
  if (!Number.isFinite(n)) return 1;
  return Math.abs(Math.trunc(n)) >>> 0;
}

// ---------------------------------------------------------------------------
// Génération
// ---------------------------------------------------------------------------

export interface Maze {
  readonly seed: number;
  /** Masque des murs par cellule (bit d = mur côté d). */
  readonly walls: Uint8Array;
  /** Cellule extérieure par laquelle on entre dans la zone centrale. */
  readonly entranceFrom: number;
  /** Cellule centrale d'entrée. */
  readonly entranceCell: number;
  /** Direction de marche en franchissant l'entrée. */
  readonly entranceDir: number;
}

export function hasWall(m: Maze, cell: number, d: number): boolean {
  return (m.walls[cell] & (1 << d)) !== 0;
}

function carve(walls: Uint8Array, x: number, y: number, d: number): void {
  const nx = x + DX[d];
  const ny = y + DY[d];
  walls[idx(x, y)] &= ~(1 << d);
  walls[idx(nx, ny)] &= ~(1 << opposite(d));
}

/** Les 8 passages possibles vers la zone centrale : [x, y, d] depuis une cellule du pourtour. */
const CENTER_DOORS: ReadonlyArray<readonly [number, number, number]> = [
  [7, 6, NORTH], [8, 6, NORTH],
  [9, 7, WEST], [9, 8, WEST],
  [7, 9, SOUTH], [8, 9, SOUTH],
  [6, 7, EAST], [6, 8, EAST],
];

/**
 * Labyrinthe parfait par DFS (backtracker itératif) piloté par Mulberry32.
 * Le bloc central 2×2 est traité comme un seul nœud feuille : on construit l'arbre couvrant
 * des 251 autres cellules, puis on ouvre UNE seule porte vers le centre. La cellule de départ
 * est elle aussi une feuille (ouverte uniquement au nord), comme dans les règles officielles.
 */
export function generateMaze(seed: number): Maze {
  const s = normalizeSeed(seed);
  const rnd = mulberry32(hash32(s, 0x4d415a45));
  const walls = new Uint8Array(SIZE * SIZE).fill(15);
  const visited = new Uint8Array(SIZE * SIZE);
  for (let y = 7; y <= 8; y++) for (let x = 7; x <= 8; x++) visited[idx(x, y)] = 1;
  visited[idx(0, 0)] = 1;

  const stack = new Int32Array(SIZE * SIZE);
  let sp = 0;
  const start = idx(0, 1);
  visited[start] = 1;
  stack[sp++] = start;
  const options = [0, 0, 0, 0];
  while (sp > 0) {
    const cur = stack[sp - 1];
    const x = cx(cur);
    const y = cy(cur);
    let n = 0;
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d];
      const ny = y + DY[d];
      if (inBounds(nx, ny) && !visited[idx(nx, ny)]) options[n++] = d;
    }
    if (n === 0) {
      sp--;
      continue;
    }
    const d = options[Math.floor(rnd() * n)];
    carve(walls, x, y, d);
    const next = idx(x + DX[d], y + DY[d]);
    visited[next] = 1;
    stack[sp++] = next;
  }
  // Départ : feuille ouverte au nord.
  carve(walls, 0, 0, NORTH);
  // Intérieur de la zone centrale ouvert.
  carve(walls, 7, 7, EAST);
  carve(walls, 7, 8, EAST);
  carve(walls, 7, 7, NORTH);
  carve(walls, 8, 7, NORTH);
  // Une seule porte vers le centre.
  const door = CENTER_DOORS[Math.floor(rnd() * CENTER_DOORS.length)];
  carve(walls, door[0], door[1], door[2]);
  return {
    seed: s,
    walls,
    entranceFrom: idx(door[0], door[1]),
    entranceCell: idx(door[0] + DX[door[2]], door[1] + DY[door[2]]),
    entranceDir: door[2],
  };
}

// ---------------------------------------------------------------------------
// Trajet et arrêts
// ---------------------------------------------------------------------------

/** Trajet BFS du départ (0,0) à la première cellule de la zone centrale (inclus). */
export function solvePath(m: Maze): number[] {
  const prev = new Int32Array(SIZE * SIZE).fill(-1);
  const queue = new Int32Array(SIZE * SIZE);
  let head = 0;
  let tail = 0;
  const start = idx(0, 0);
  prev[start] = start;
  queue[tail++] = start;
  let goal = -1;
  while (head < tail) {
    const cur = queue[head++];
    const x = cx(cur);
    const y = cy(cur);
    if (isCenter(x, y)) {
      goal = cur;
      break;
    }
    for (let d = 0; d < 4; d++) {
      if (hasWall(m, cur, d)) continue;
      const nx = x + DX[d];
      const ny = y + DY[d];
      if (!inBounds(nx, ny)) continue;
      const n = idx(nx, ny);
      if (prev[n] !== -1) continue;
      prev[n] = cur;
      queue[tail++] = n;
    }
  }
  if (goal < 0) throw new Error('Labyrinthe invalide : centre inaccessible');
  const path: number[] = [];
  for (let c = goal; ; c = prev[c]) {
    path.push(c);
    if (c === start) break;
  }
  path.reverse();
  return path;
}

/** Direction de la cellule a vers la cellule voisine b. */
export function dirBetween(a: number, b: number): number {
  const dx = cx(b) - cx(a);
  const dy = cy(b) - cy(a);
  if (dx === 1 && dy === 0) return EAST;
  if (dx === -1 && dy === 0) return WEST;
  if (dx === 0 && dy === 1) return NORTH;
  if (dx === 0 && dy === -1) return SOUTH;
  throw new Error(`Cellules non voisines : ${a} → ${b}`);
}

/**
 * Candidats d'arrêt : indices i du trajet où le robot tourne ET fait face à un mur dans son sens
 * de marche. Le départ, l'arrivée et leurs voisins immédiats (STOP_SPACING) sont exclus.
 */
export function turnCandidates(m: Maze, path: readonly number[]): number[] {
  const out: number[] = [];
  const last = path.length - 1;
  for (let i = STOP_SPACING; i <= last - STOP_SPACING; i++) {
    const din = dirBetween(path[i - 1], path[i]);
    const dout = dirBetween(path[i], path[i + 1]);
    if (din !== dout && hasWall(m, path[i], din)) out.push(i);
  }
  return out;
}

/** Nombre maximal d'arrêts sélectionnables en respectant l'écart minimal (glouton = optimal ici). */
export function stopCapacity(candidates: readonly number[]): number {
  let count = 0;
  let last = -Infinity;
  for (const c of candidates) {
    if (c - last >= STOP_SPACING) {
      count++;
      last = c;
    }
  }
  return count;
}

/**
 * Choisit K arrêts parmi les candidats, répartis régulièrement le long du trajet
 * (cibles idéales (t+1)/(K+1)·L) en garantissant toujours la faisabilité pour les arrêts restants.
 * Retourne les indices du trajet (croissants). K est plafonné à la capacité.
 */
export function selectStops(candidates: readonly number[], pathLength: number, K: number): number[] {
  const n = candidates.length;
  if (K <= 0 || n === 0) return [];
  // maxFrom[j] = nombre max d'arrêts sélectionnables à partir du candidat j (inclus).
  const maxFrom = new Int32Array(n + 1);
  const nextIdx = new Int32Array(n);
  for (let j = 0, k = 0; j < n; j++) {
    if (k <= j) k = j + 1;
    while (k < n && candidates[k] - candidates[j] < STOP_SPACING) k++;
    nextIdx[j] = k;
  }
  maxFrom[n] = 0;
  for (let j = n - 1; j >= 0; j--) maxFrom[j] = Math.max(maxFrom[j + 1], 1 + maxFrom[nextIdx[j]]);
  // withJ[j] = nombre max d'arrêts si l'on choisit j (non croissant en j).
  const withJ = new Int32Array(n);
  for (let j = 0; j < n; j++) withJ[j] = 1 + maxFrom[nextIdx[j]];
  const kk = Math.min(K, maxFrom[0]);
  const out: number[] = [];
  let lo = 0;
  const L = pathLength - 1;
  for (let t = 0; t < kk; t++) {
    const remaining = kk - t;
    let hi = lo;
    while (hi + 1 < n && withJ[hi + 1] >= remaining) hi++;
    const ideal = ((t + 1) * L) / (kk + 1);
    let best = lo;
    let bestDist = Infinity;
    for (let j = lo; j <= hi; j++) {
      const dist = Math.abs(candidates[j] - ideal);
      if (dist < bestDist) {
        bestDist = dist;
        best = j;
      }
    }
    out.push(candidates[best]);
    lo = nextIdx[best];
  }
  return out;
}

export interface MazeSearch {
  readonly requestedSeed: number;
  readonly mazeSeed: number;
  readonly maze: Maze;
  readonly path: number[];
  readonly candidates: number[];
  readonly capacity: number;
  /** Nombre de virages exigé : max(⌈K × 1,5⌉, 12). */
  readonly needed: number;
  /** true si une seed satisfaisant le besoin a été trouvée. */
  readonly ok: boolean;
  readonly tried: number;
}

const searchCache = new Map<string, MazeSearch>();

/**
 * À partir de la seed de l'utilisateur, teste jusqu'à 2000 seeds successives et prend la première
 * dont la capacité en arrêts atteint max(⌈K × 1,5⌉, 12). Sinon, retourne la meilleure trouvée (ok = false).
 */
export function findMaze(userSeed: number, kWanted: number): MazeSearch {
  const seed = normalizeSeed(userSeed);
  const needed = Math.max(Math.ceil(Math.max(0, kWanted) * 1.5), MIN_TURNS);
  const key = `${seed}:${needed}`;
  const cached = searchCache.get(key);
  if (cached) return cached;
  let best: MazeSearch | null = null;
  let tried = 0;
  for (let i = 0; i < SEED_SEARCH_LIMIT; i++) {
    tried = i + 1;
    const s = (seed + i) >>> 0;
    const maze = generateMaze(s);
    const path = solvePath(maze);
    const candidates = turnCandidates(maze, path);
    const capacity = stopCapacity(candidates);
    const res: MazeSearch = {
      requestedSeed: seed, mazeSeed: s, maze, path, candidates, capacity, needed,
      ok: capacity >= needed, tried: i + 1,
    };
    if (res.ok) {
      best = res;
      break;
    }
    if (!best || capacity > best.capacity) best = res;
  }
  const result: MazeSearch = { ...(best as MazeSearch), tried };
  if (searchCache.size > 64) searchCache.clear();
  searchCache.set(key, result);
  return result;
}

/** Nombre de cellules ouvertes autour d'une cellule (≥ 3 = intersection). */
export function openings(m: Maze, cell: number): number {
  let n = 0;
  for (let d = 0; d < 4; d++) if (!hasWall(m, cell, d)) n++;
  return n;
}
