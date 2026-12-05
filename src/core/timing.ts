// Chronométrage du labyrinthe : barrière infrarouge de départ (sortie de la case de départ), barrière d'arrivée
// (entrée de la zone centrale) et temps de course affiché par le chronomètre à afficheur 7 segments.
// Logique pure, testée sous Node.
//
// Le temps affiché dépend seulement de la position du robot sur sa trajectoire : temps de parcours continu
// (sans les arrêts de lecture) entre le moment où son nez coupe la barrière de départ et celui où il coupe la
// barrière d'arrivée, avec les mêmes vitesses et accélérations que le robot à l'écran. Il reste donc juste après
// un saut, un retour arrière ou un changement de slide.

import { dirBetween, NORTH, type Maze } from './maze.ts';
import {
  A_ACC, A_DEC, CELL, ROBOT_L, cellX, cellZ, dirX, dirZ, poseAt, segIndexAt, type Pose, type Trajectory,
} from './nav.ts';

/** Barrière infrarouge posée sur les deux poteaux d'une ouverture de case. */
export interface Gate {
  /** Case et direction franchie (sens de marche du robot). */
  cell: number;
  dir: number;
  /** Milieu de l'ouverture (monde). */
  x: number;
  z: number;
  /** Sens de franchissement (vecteur monde unitaire). */
  nx: number;
  nz: number;
  /** Poteaux portant l'émetteur (a) et le récepteur (b). */
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export function gateOn(cell: number, dir: number): Gate {
  const nx = dirX(dir);
  const nz = dirZ(dir);
  const x = cellX(cell) + nx * CELL / 2;
  const z = cellZ(cell) + nz * CELL / 2;
  // perpendiculaire (à droite du sens de marche)
  const px = -nz;
  const pz = nx;
  return { cell, dir, x, z, nx, nz, ax: x - px * CELL / 2, az: z - pz * CELL / 2, bx: x + px * CELL / 2, bz: z + pz * CELL / 2 };
}

export interface RunTiming {
  start: Gate;
  finish: Gate;
  /** Abscisses où le nez du robot coupe chaque faisceau. */
  sStart: number;
  sFinish: number;
  /** Temps de course (s) entre les deux barrières. */
  runTime: number;
  /** Table du temps de parcours cumulé, échantillonné tous les `ds`. */
  ds: number;
  t: Float64Array;
}

const DS = 0.05;

/** Abscisse où le nez du robot franchit la ligne de la barrière (à partir de s0), ou -1. */
function crossing(traj: Trajectory, g: Gate, s0: number): number {
  const p: Pose = { x: 0, z: 0, h: 0 };
  const side = (s: number) => {
    poseAt(traj, s, p);
    const fx = p.x + Math.sin(p.h) * ROBOT_L / 2 - g.x;
    const fz = p.z + Math.cos(p.h) * ROBOT_L / 2 - g.z;
    const lateral = Math.abs(fx * g.nz - fz * g.nx);
    return { d: fx * g.nx + fz * g.nz, lateral };
  };
  const step = 0.02;
  let prev = side(s0).d;
  for (let s = s0 + step; s <= traj.total + 1e-9; s += step) {
    const { d, lateral } = side(s);
    if (prev < 0 && d >= 0 && lateral <= CELL / 2) {
      // affinage par dichotomie
      let lo = s - step;
      let hi = s;
      for (let k = 0; k < 30; k++) {
        const mid = (lo + hi) / 2;
        if (side(mid).d >= 0) hi = mid;
        else lo = mid;
      }
      return hi;
    }
    prev = d;
  }
  return -1;
}

export function runTiming(maze: Maze, path: readonly number[], traj: Trajectory): RunTiming {
  const startCell = path[0] ?? 0;
  const startDir = path.length > 1 ? dirBetween(path[0], path[1]) : NORTH;
  const start = gateOn(startCell, startDir < 0 ? NORTH : startDir);
  const finish = gateOn(maze.entranceFrom, maze.entranceDir);
  // profil de vitesse d'une course continue : plafonds des segments, accélération puis freinage
  const n = Math.max(2, Math.ceil(traj.total / DS) + 1);
  const v = new Float64Array(n);
  const segs = traj.segs;
  for (let i = 0; i < n; i++) {
    const s = Math.min(traj.total, i * DS);
    v[i] = segs.length ? segs[Math.max(0, segIndexAt(segs, s))].cap : 0;
  }
  v[0] = 0;
  for (let i = 1; i < n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] * v[i - 1] + 2 * A_ACC * DS));
  v[n - 1] = 0;
  for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] * v[i + 1] + 2 * A_DEC * DS));
  const t = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const vm = (v[i - 1] + v[i]) / 2;
    t[i] = t[i - 1] + (vm > 1e-6 ? DS / vm : 0);
  }
  let sStart = crossing(traj, start, 0);
  if (sStart < 0) sStart = 0;
  let sFinish = crossing(traj, finish, sStart);
  if (sFinish < 0) sFinish = traj.goalS;
  const rt: RunTiming = { start, finish, sStart, sFinish, runTime: 0, ds: DS, t };
  rt.runTime = timeAt(rt, sFinish) - timeAt(rt, sStart);
  return rt;
}

/** Temps de parcours cumulé (course continue) à l'abscisse s. */
function timeAt(rt: RunTiming, s: number): number {
  const n = rt.t.length;
  const f = Math.min(n - 1, Math.max(0, s / rt.ds));
  const i = Math.min(n - 2, Math.floor(f));
  return rt.t[i] + (rt.t[i + 1] - rt.t[i]) * (f - i);
}

/** Temps de course à l'abscisse s : 0 avant la barrière de départ, figé après celle d'arrivée. */
export function chronoAt(rt: RunTiming, s: number): number {
  const c = Math.min(rt.sFinish, Math.max(rt.sStart, s));
  return Math.max(0, timeAt(rt, c) - timeAt(rt, rt.sStart));
}

/**
 * Affichage sur 4 chiffres 7 segments : « SS.cc » sous 100 s (point après le 2e chiffre),
 * « MM:SS » ensuite (deux-points), plafonné à 99:59.
 */
export function chronoDigits(sec: number): { digits: string; dot: boolean; colon: boolean } {
  const x = Math.max(0, sec);
  if (x < 100) {
    const c = Math.min(9999, Math.floor(x * 100 + 1e-6));
    return { digits: String(c).padStart(4, '0'), dot: true, colon: false };
  }
  const total = Math.min(99 * 60 + 59, Math.floor(x));
  const mm = Math.floor(total / 60);
  const ss = total % 60;
  return { digits: `${String(mm).padStart(2, '0')}${String(ss).padStart(2, '0')}`, dot: false, colon: true };
}

/** Segments allumés par chiffre (a b c d e f g, bit 0 = a). */
export const SEG_BITS: readonly number[] = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f];
