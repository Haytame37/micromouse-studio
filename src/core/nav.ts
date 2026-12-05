// Trajectoire du robot et machine à états de la présentation — logique pure, testable sous Node.
// Aucune allocation dans step() : seuls les changements d'état créent de (petits) objets.

import {
  DX, DY, cx, cy, dirBetween, hasWall, hash32, mulberry32, openings, type Maze,
} from './maze.ts';
import type { PresentationPlan } from './project.ts';

// ---------------------------------------------------------------------------
// Échelle du monde : 1 unité = 45 mm. Cellule = 4 u (180 mm).
// ---------------------------------------------------------------------------
export const UNIT_MM = 45;
export const CELL = 4;
export const WALL_T = 0.27;
/** Distance du centre d'une cellule à la face intérieure d'un mur. */
export const WALL_FACE = CELL / 2 - WALL_T / 2;
export const ROBOT_W = 2.0;
export const ROBOT_L = 2.2;
export const ROBOT_H = 0.8;
export const WHEEL_R = 12 / UNIT_MM;
/** Rayon des virages lissés (demi-cellule). */
export const ARC_R = CELL / 2;
/** « Longueur » virtuelle d'un pivot sur place : angle × PIVOT_R. */
export const PIVOT_R = 0.6;

/** Centre monde (x, z) d'une cellule. Le centre de la zone d'arrivée est à l'origine. Nord = −z. */
export function cellX(cell: number): number {
  return cx(cell) * CELL - 30;
}
export function cellZ(cell: number): number {
  return 30 - cy(cell) * CELL;
}
/** Vecteur monde (x, z) d'une direction de labyrinthe. */
export function dirX(d: number): number {
  return DX[d];
}
export function dirZ(d: number): number {
  return -DY[d];
}
/** Cap (rotation.y) tel que l'axe +z local pointe dans la direction d. */
export function headingOf(d: number): number {
  return Math.atan2(dirX(d), dirZ(d));
}
export function wrapAngle(a: number): number {
  let x = a;
  while (x > Math.PI) x -= 2 * Math.PI;
  while (x <= -Math.PI) x += 2 * Math.PI;
  return x;
}

// ---------------------------------------------------------------------------
// Trajectoire
// ---------------------------------------------------------------------------

export const SEG_LINE = 0;
export const SEG_ARC = 1;
export const SEG_PIVOT = 2;

export interface Seg {
  kind: number;
  s0: number;
  len: number;
  /** Ligne : point de départ ; pivot : position ; arc : centre de courbure. */
  x: number;
  z: number;
  /** Ligne : direction unitaire. Arc : v0 (centre → départ). */
  ux: number;
  uz: number;
  /** Arc : v1 (centre → arrivée). */
  vx: number;
  vz: number;
  h0: number;
  dh: number;
  cap: number;
  leg: number;
  boost: boolean;
  tight: boolean;
  scan: boolean;
  /** Cellule du labyrinthe concernée (virage, pivot) ou -1. */
  cell: number;
  /** Direction d'entrée (pour les arcs) ou -1. */
  din: number;
}

export interface HitPlan {
  leg: number;
  seg: number;
  /** s du contact avec le mur. */
  contactS: number;
  /** Fin de la fenêtre de perturbation. */
  endS: number;
  /** Décalage autorisé (sans interpénétration) échantillonné sur la fenêtre. */
  allowed: Float32Array;
  deltaMax: number;
  /** Signe du virage (+1 / −1). */
  turn: number;
  /** Direction monde du décalage après l'arc (= direction d'entrée). */
  outX: number;
  outZ: number;
}

export interface Trajectory {
  segs: Seg[];
  total: number;
  /** s de chaque arrêt (robot immobile au centre de la cellule, face au mur). */
  stopS: number[];
  goalS: number;
  /** Bornes des tronçons : legS[0] = 0, legS[k+1] = stopS[k], legS[K+1] = goalS. */
  legS: number[];
  hits: (HitPlan | null)[];
  /** Position du panneau de clôture : centre de la zone, direction du mur du fond. */
  goalX: number;
  goalZ: number;
  goalDir: number;
  /** Positions (pour scan aux intersections). */
  scanS: number[];
}

export interface TrajOptions {
  speedReactions: boolean;
  wallHits: boolean;
  seed: number;
}

/** Vitesse de base (u/s ≈ 0,4 m/s réels), accélération et décélération. */
export const V0 = 9;
export const A_ACC = 20;
export const A_DEC = 28;
export const BOOST = 1.6;
export const PIVOT_SPEED = 3.6;
const SCAN_HALF = 0.7;

function makeSeg(kind: number): Seg {
  return {
    kind, s0: 0, len: 0, x: 0, z: 0, ux: 0, uz: 0, vx: 0, vz: 0, h0: 0, dh: 0,
    cap: V0, leg: 0, boost: false, tight: false, scan: false, cell: -1, din: -1,
  };
}

export function buildTrajectory(maze: Maze, path: readonly number[], stopPathIdx: readonly number[], opts: TrajOptions): Trajectory {
  const segs: Seg[] = [];
  const stopS: number[] = [];
  const scanS: number[] = [];
  let s = 0;
  let curX = cellX(path[0]);
  let curZ = cellZ(path[0]);
  let heading = headingOf(dirBetween(path[0], path[1]));
  const stopSet = new Set(stopPathIdx);

  const addLine = (x1: number, z1: number): void => {
    const dx = x1 - curX;
    const dz = z1 - curZ;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) return;
    const g = makeSeg(SEG_LINE);
    g.s0 = s;
    g.len = len;
    g.x = curX;
    g.z = curZ;
    g.ux = dx / len;
    g.uz = dz / len;
    g.h0 = heading;
    segs.push(g);
    s += len;
    curX = x1;
    curZ = z1;
  };
  const addPivot = (dh: number, cell: number): void => {
    if (Math.abs(dh) < 1e-6) return;
    const g = makeSeg(SEG_PIVOT);
    g.s0 = s;
    g.len = Math.abs(dh) * PIVOT_R;
    g.x = curX;
    g.z = curZ;
    g.h0 = heading;
    g.dh = dh;
    g.cap = PIVOT_SPEED;
    g.cell = cell;
    segs.push(g);
    s += g.len;
    heading = wrapAngle(heading + dh);
  };

  const last = path.length - 1;
  let lineStartX = curX;
  let lineStartZ = curZ;
  let lineStartS = 0;
  for (let i = 1; i < last; i++) {
    const cell = path[i];
    const din = dirBetween(path[i - 1], cell);
    const dout = dirBetween(cell, path[i + 1]);
    const ccx = cellX(cell);
    const ccz = cellZ(cell);
    if (din === dout) {
      // Ligne droite : on note les intersections pour le « scan ».
      if (openings(maze, cell) >= 3) scanS.push(lineStartS + Math.hypot(ccx - lineStartX, ccz - lineStartZ));
      continue;
    }
    const dh = wrapAngle(headingOf(dout) - headingOf(din));
    if (stopSet.has(i)) {
      addLine(ccx, ccz);
      stopS.push(s);
      addPivot(dh, cell);
    } else {
      // Virage lissé : centre de courbure au coin intérieur.
      const p0x = ccx - ARC_R * dirX(din);
      const p0z = ccz - ARC_R * dirZ(din);
      addLine(p0x, p0z);
      const g = makeSeg(SEG_ARC);
      g.s0 = s;
      g.len = (Math.PI / 2) * ARC_R;
      g.x = ccx + ARC_R * dirX(dout) - ARC_R * dirX(din);
      g.z = ccz + ARC_R * dirZ(dout) - ARC_R * dirZ(din);
      g.ux = -ARC_R * dirX(dout);
      g.uz = -ARC_R * dirZ(dout);
      g.vx = ARC_R * dirX(din);
      g.vz = ARC_R * dirZ(din);
      g.h0 = heading;
      g.dh = dh;
      g.cell = cell;
      g.din = din;
      segs.push(g);
      s += g.len;
      heading = wrapAngle(heading + dh);
      curX = ccx + ARC_R * dirX(dout);
      curZ = ccz + ARC_R * dirZ(dout);
    }
    lineStartX = curX;
    lineStartZ = curZ;
    lineStartS = s;
  }
  // Entrée dans la zone centrale, puis alignement au centre de la zone face au mur du fond.
  const entry = path[last];
  addLine(cellX(entry), cellZ(entry));
  const goalDir = maze.entranceDir;
  const toX = 0 - curX;
  const toZ = 0 - curZ;
  const diag = Math.atan2(toX, toZ);
  addPivot(wrapAngle(diag - heading), entry);
  addLine(0, 0);
  addPivot(wrapAngle(headingOf(goalDir) - heading), entry);
  const goalS = s;

  // Bornes de tronçons et attribution des segments.
  const legS = [0, ...stopS, goalS];
  for (const g of segs) {
    const mid = g.s0 + g.len * 0.5;
    let leg = 0;
    while (leg + 1 < legS.length - 1 && mid > legS[leg + 1]) leg++;
    g.leg = leg;
  }
  // Découpe des lignes autour des intersections (zones de scan).
  if (opts.speedReactions) {
    for (const sm of scanS) splitScan(segs, sm);
  }
  assignCaps(segs, legS, opts);
  const hits = planHits(maze, segs, legS, opts);
  return {
    segs, total: s, stopS, goalS, legS, hits,
    goalX: 0, goalZ: 0, goalDir, scanS,
  };
}

function splitScan(segs: Seg[], sm: number): void {
  for (let i = 0; i < segs.length; i++) {
    const g = segs[i];
    if (g.kind !== SEG_LINE || g.scan) continue;
    if (sm - SCAN_HALF < g.s0 + 1e-6 || sm + SCAN_HALF > g.s0 + g.len - 1e-6) continue;
    const a = sm - SCAN_HALF - g.s0;
    const b = sm + SCAN_HALF - g.s0;
    const mk = (from: number, to: number, scan: boolean): Seg => {
      const n = makeSeg(SEG_LINE);
      n.s0 = g.s0 + from;
      n.len = to - from;
      n.x = g.x + g.ux * from;
      n.z = g.z + g.uz * from;
      n.ux = g.ux;
      n.uz = g.uz;
      n.h0 = g.h0;
      n.leg = g.leg;
      n.scan = scan;
      return n;
    };
    // la longueur totale de la ligne d'origine sert au boost : on la mémorise dans `cap` provisoirement
    const parts = [mk(0, a, false), mk(a, b, true), mk(b, g.len, false)];
    for (const p of parts) p.cap = -(g.cap < 0 ? -g.cap : g.len);
    segs.splice(i, 1, ...parts);
    return;
  }
}

function assignCaps(segs: Seg[], legS: number[], opts: TrajOptions): void {
  // Longueur des lignes droites continues (avant découpe) pour décider du boost.
  for (let i = 0; i < segs.length; ) {
    if (segs[i].kind !== SEG_LINE) {
      i++;
      continue;
    }
    let j = i;
    let len = 0;
    while (j < segs.length && segs[j].kind === SEG_LINE) {
      len += segs[j].len;
      j++;
    }
    for (let k = i; k < j; k++) {
      const g = segs[k];
      g.boost = opts.speedReactions && len >= 3 * CELL;
      g.cap = g.boost ? V0 * BOOST : V0;
      if (g.scan) g.cap = Math.min(g.cap, V0 * 0.7);
    }
    i = j;
  }
  for (let i = 0; i < segs.length; i++) {
    const g = segs[i];
    if (g.kind !== SEG_ARC) continue;
    const prev = segs[i - 1];
    const next = segs[i + 1];
    const chained = (prev !== undefined && prev.kind === SEG_ARC) || (next !== undefined && next.kind === SEG_ARC);
    g.tight = opts.speedReactions && chained;
    g.cap = V0 * (g.tight ? 0.55 : 0.72);
  }
  // Facteur de tronçon : un tronçon long est parcouru plus vite (durée raisonnable en soutenance).
  for (let leg = 0; leg + 1 < legS.length; leg++) {
    const len = legS[leg + 1] - legS[leg];
    const f = Math.min(2.2, Math.max(1, len / (V0 * 6)));
    for (const g of segs) if (g.leg === leg && g.kind !== SEG_PIVOT) g.cap *= f;
  }
}

// ---------------------------------------------------------------------------
// Pose
// ---------------------------------------------------------------------------

export interface Pose {
  x: number;
  z: number;
  h: number;
}

export function segIndexAt(segs: readonly Seg[], s: number): number {
  let lo = 0;
  let hi = segs.length - 1;
  if (hi < 0) return -1;
  if (s <= segs[0].s0) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (segs[mid].s0 <= s) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function poseOnSeg(g: Seg, s: number, out: Pose): Pose {
  const u = g.len > 0 ? Math.min(1, Math.max(0, (s - g.s0) / g.len)) : 1;
  if (g.kind === SEG_LINE) {
    const d = u * g.len;
    out.x = g.x + g.ux * d;
    out.z = g.z + g.uz * d;
    out.h = g.h0;
  } else if (g.kind === SEG_ARC) {
    const a = u * (Math.PI / 2);
    const c = Math.cos(a);
    const sn = Math.sin(a);
    out.x = g.x + c * g.ux + sn * g.vx;
    out.z = g.z + c * g.uz + sn * g.vz;
    out.h = wrapAngle(g.h0 + g.dh * u);
  } else {
    out.x = g.x;
    out.z = g.z;
    out.h = wrapAngle(g.h0 + g.dh * u);
  }
  return out;
}

export function poseAt(t: Trajectory, s: number, out: Pose): Pose {
  if (t.segs.length === 0) {
    out.x = cellX(0);
    out.z = cellZ(0);
    out.h = Math.PI;
    return out;
  }
  const i = segIndexAt(t.segs, s);
  return poseOnSeg(t.segs[i], s, out);
}

// ---------------------------------------------------------------------------
// Frappe de mur (sous-virage) : plan déterministe et contact sans interpénétration
// ---------------------------------------------------------------------------

const HIT_SAMPLES = 40;
const HIT_RECOVER = 1.8;
const HIT_YAW = 0.12;

/** Décalage maximal (le long de out) avant qu'un coin du robot ne dépasse un des plans de mur. */
function allowedOffset(px: number, pz: number, h: number, outX: number, outZ: number, planes: number[]): number {
  // planes : [nx, nz, d] → contrainte nx*x + nz*z ≤ d
  let best = Infinity;
  const fx = Math.sin(h);
  const fz = Math.cos(h);
  const rx = fz;
  const rz = -fx;
  for (let c = 0; c < 4; c++) {
    const sl = c & 1 ? 1 : -1;
    const sw = c & 2 ? 1 : -1;
    const kx = px + fx * (ROBOT_L / 2) * sl + rx * (ROBOT_W / 2) * sw;
    const kz = pz + fz * (ROBOT_L / 2) * sl + rz * (ROBOT_W / 2) * sw;
    for (let p = 0; p < planes.length; p += 3) {
      const nx = planes[p];
      const nz = planes[p + 1];
      const d = planes[p + 2];
      const along = nx * outX + nz * outZ;
      if (along <= 1e-6) continue;
      const room = (d - (nx * kx + nz * kz)) / along;
      if (room < best) best = room;
    }
  }
  return best;
}

function hitProfile(q: number, qc: number): number {
  // q : progression dans la fenêtre normalisée ; qc : progression du contact.
  if (q <= 0) return 0;
  if (q < qc) {
    const u = q / qc;
    return u * u * (3 - 2 * u);
  }
  const tau = Math.min(1, (q - qc) / (1 - qc));
  return Math.exp(-4 * tau) * Math.cos(3 * Math.PI * tau) * (1 - tau);
}

function hitYawProfile(q: number, qc: number): number {
  if (q <= 0) return 0;
  if (q < qc) {
    const u = q / qc;
    return u * u * (3 - 2 * u);
  }
  const tau = Math.min(1, (q - qc) / (1 - qc));
  return Math.exp(-3 * tau) * Math.cos(4 * Math.PI * tau) * (1 - tau);
}

function planHits(maze: Maze, segs: Seg[], legS: number[], opts: TrajOptions): (HitPlan | null)[] {
  const legs = legS.length - 1;
  const hits: (HitPlan | null)[] = new Array(legs).fill(null);
  if (!opts.wallHits) return hits;
  const tmp: Pose = { x: 0, z: 0, h: 0 };
  let prevHit = false;
  for (let leg = 0; leg < legs; leg++) {
    const rnd = mulberry32(hash32(opts.seed, 0x417, leg));
    const roll = rnd();
    if (prevHit || roll >= 0.25) {
      prevHit = false;
      continue;
    }
    // Arcs éligibles : mur présent devant (sens d'entrée) dans la cellule du virage.
    const eligible: number[] = [];
    for (let i = 0; i < segs.length; i++) {
      const g = segs[i];
      if (g.kind === SEG_ARC && g.leg === leg && hasWall(maze, g.cell, g.din)) eligible.push(i);
    }
    let plan: HitPlan | null = null;
    const order = eligible.slice();
    // ordre déterministe pseudo-aléatoire
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = order[i];
      order[i] = order[j];
      order[j] = t;
    }
    for (const si of order) {
      const g = segs[si];
      const din = g.din;
      const ccx = cellX(g.cell);
      const ccz = cellZ(g.cell);
      // Sortie du virage = direction dout ; mur extérieur devant (din) et mur opposé à la sortie (−dout).
      const doutX = -g.ux / ARC_R;
      const doutZ = -g.uz / ARC_R;
      const dinX = dirX(din);
      const dinZ = dirZ(din);
      const planes = [
        dinX, dinZ, dinX * ccx + dinZ * ccz + WALL_FACE,
        -doutX, -doutZ, -doutX * ccx - doutZ * ccz + WALL_FACE,
      ];
      const windowLen = g.len + HIT_RECOVER;
      const allowed = new Float32Array(HIT_SAMPLES + 1);
      const turn = Math.sign(g.dh) || 1;
      let minA = Infinity;
      let minQ = 0.55;
      for (let k = 0; k <= HIT_SAMPLES; k++) {
        const q = k / HIT_SAMPLES;
        const sAbs = g.s0 + q * windowLen;
        let ox: number;
        let oz: number;
        if (sAbs <= g.s0 + g.len) {
          poseOnSeg(g, sAbs, tmp);
          const rx = tmp.x - g.x;
          const rz = tmp.z - g.z;
          const rl = Math.hypot(rx, rz) || 1;
          ox = rx / rl;
          oz = rz / rl;
        } else {
          const ni = segIndexAt(segs, sAbs);
          poseOnSeg(segs[ni], sAbs, tmp);
          ox = dinX;
          oz = dinZ;
        }
        // lacet appliqué au pic du contact pour un calcul conservateur
        const yawRef = -turn * HIT_YAW;
        const a = Math.min(
          allowedOffset(tmp.x, tmp.z, tmp.h + yawRef, ox, oz, planes),
          allowedOffset(tmp.x, tmp.z, tmp.h, ox, oz, planes),
        );
        allowed[k] = Math.max(0, a);
        const qArc = (q * windowLen) / g.len;
        if (qArc >= 0.35 && qArc <= 0.85 && a < minA) {
          minA = a;
          minQ = q;
        }
      }
      if (!(minA > 0.05 && minA < 0.95)) continue;
      plan = {
        leg, seg: si, contactS: g.s0 + minQ * windowLen, endS: g.s0 + windowLen,
        allowed, deltaMax: minA, turn, outX: dinX, outZ: dinZ,
      };
      // Le contact se produit à minQ : on mémorise minQ dans la fenêtre via contactS.
      g.cap *= 0.85;
      break;
    }
    hits[leg] = plan;
    prevHit = plan !== null;
  }
  return hits;
}

/** Applique la perturbation de frappe de mur à une pose (gain 0..1). */
export function applyHit(t: Trajectory, hit: HitPlan, s: number, gain: number, out: Pose): Pose {
  if (gain <= 0 || s <= t.segs[hit.seg].s0 || s >= hit.endS) return out;
  const g = t.segs[hit.seg];
  const windowLen = hit.endS - g.s0;
  const q = (s - g.s0) / windowLen;
  const qc = (hit.contactS - g.s0) / windowLen;
  const f = hitProfile(q, qc);
  const k = Math.min(HIT_SAMPLES, Math.max(0, q * HIT_SAMPLES));
  const k0 = Math.floor(k);
  const k1 = Math.min(HIT_SAMPLES, k0 + 1);
  const allowed = hit.allowed[k0] + (hit.allowed[k1] - hit.allowed[k0]) * (k - k0);
  let delta = hit.deltaMax * f;
  if (delta > allowed) delta = allowed;
  let ox: number;
  let oz: number;
  if (s <= g.s0 + g.len) {
    const rx = out.x - g.x;
    const rz = out.z - g.z;
    const rl = Math.hypot(rx, rz) || 1;
    ox = rx / rl;
    oz = rz / rl;
  } else {
    ox = hit.outX;
    oz = hit.outZ;
  }
  out.x += ox * delta * gain;
  out.z += oz * delta * gain;
  out.h = wrapAngle(out.h - hit.turn * HIT_YAW * hitYawProfile(q, qc) * gain);
  return out;
}

// ---------------------------------------------------------------------------
// Positions de présentation
// ---------------------------------------------------------------------------

export type PosKind = 'cover' | 'build' | 'start' | 'stop' | 'goal' | 'overview';

export interface Position {
  kind: PosKind;
  /** Index global de slide, -1 pour le départ et la vue d'ensemble. */
  slide: number;
  stop: number;
  sub: number;
  s: number;
}

export interface NavPlan {
  positions: Position[];
  traj: Trajectory;
  slideToPos: number[];
  coverPos: number;
  /** Première position d'assemblage (-1 si pas de séquence) ; buildCount = composants + écran du total. */
  buildPos: number;
  buildCount: number;
  startPos: number;
  goalPos: number;
  overviewPos: number;
  S: number;
  K: number;
}

export function buildNavPlan(plan: PresentationPlan, opts: TrajOptions): NavPlan {
  const { maze, path } = plan.search;
  const traj = buildTrajectory(maze, path, plan.stops.map((s) => s.pathIndex), opts);
  const positions: Position[] = [];
  const slideToPos = new Array<number>(plan.S).fill(-1);
  let coverPos = -1;
  const cover = plan.slides.find((s) => s.role === 'cover');
  if (cover) {
    coverPos = positions.length;
    slideToPos[cover.index] = coverPos;
    positions.push({ kind: 'cover', slide: cover.index, stop: -1, sub: 0, s: 0 });
  }
  // séquence d'assemblage : une position par composant + l'écran du total (sub = n)
  let buildPos = -1;
  let buildCount = 0;
  if (plan.build && plan.build.steps.length > 0) {
    buildPos = positions.length;
    buildCount = plan.build.steps.length + 1;
    for (let i = 0; i < buildCount; i++) positions.push({ kind: 'build', slide: -1, stop: -1, sub: i, s: 0 });
  }
  const startPos = positions.length;
  positions.push({ kind: 'start', slide: -1, stop: -1, sub: 0, s: 0 });
  plan.stops.forEach((st, k) => {
    st.slides.forEach((si, j) => {
      slideToPos[si] = positions.length;
      positions.push({ kind: 'stop', slide: si, stop: k, sub: j, s: traj.stopS[k] });
    });
  });
  const closing = plan.slides.find((s) => s.role === 'closing');
  const goalPos = positions.length;
  positions.push({ kind: 'goal', slide: closing ? closing.index : -1, stop: -1, sub: 0, s: traj.goalS });
  if (closing) slideToPos[closing.index] = goalPos;
  const overviewPos = positions.length;
  positions.push({ kind: 'overview', slide: -1, stop: -1, sub: 0, s: traj.goalS });
  return { positions, traj, slideToPos, coverPos, buildPos, buildCount, startPos, goalPos, overviewPos, S: plan.S, K: plan.stops.length };
}

// ---------------------------------------------------------------------------
// Machine à états
// ---------------------------------------------------------------------------

export type StateName =
  | 'COVER' | 'BUILD' | 'INTRO' | 'READY' | 'MOVING' | 'AT_STOP' | 'CLOSING_MOVE'
  | 'AT_GOAL' | 'CELEBRATING' | 'OUTRO_ZOOM' | 'OVERVIEW' | 'MENU';

export type NavState =
  | { name: 'COVER' }
  /**
   * Assemblage : t = temps passé sur le composant courant (avancement automatique) ;
   * zoom = temps écoulé depuis l'entrée par zoom depuis la couverture (absent sinon ou une fois terminé).
   */
  | { name: 'BUILD'; t: number; zoom?: number }
  /** Immersion ; fromBuild = enchaînement depuis l'assemblage (mise sous tension, pas de couverture). */
  | { name: 'INTRO'; t: number; fromBuild?: boolean }
  | { name: 'READY' }
  | { name: 'MOVING' }
  | { name: 'AT_STOP'; stop: number }
  | { name: 'CLOSING_MOVE' }
  | { name: 'AT_GOAL' }
  | { name: 'CELEBRATING'; t: number }
  | { name: 'OUTRO_ZOOM'; t: number; dir: 1 | -1 }
  | { name: 'OVERVIEW' }
  | { name: 'MENU'; prev: NavState };

export const INTRO_DUR = 4.5;
export const CELEB_DUR = 3.0;
export const OUTRO_DUR = 3.0;
export const SUB_DUR = 0.4;
export const REVEAL_DUR = 0.7;
export const PANEL_OUT_DUR = 0.25;
export const TELEPORT_DUR = 0.28;
export const COVER_FADE_DUR = 0.5;
/** Couverture → assemblage : plongée continue vers le robot (s), sans fondu au noir. */
export const BUILD_ZOOM_DUR = 2.4;
export const JUMP_SPEED = 1.8;

export const EV_DEPART = 1;
export const EV_ARRIVE = 2;
export const EV_HIT = 3;
export const EV_CELEBRATE = 4;
export const EV_CUT = 5;
export const EV_SUBSLIDE = 6;
export const EV_INTRO = 7;
export const EV_REVEAL = 8;
/** Changement de composant pendant l'assemblage. */
export const EV_BUILD = 9;

export interface PanelView {
  visible: boolean;
  where: 'stop' | 'goal';
  stop: number;
  slide: number;
  /** Slide précédente pendant un fondu entre slides d'un même arrêt (-1 sinon). */
  from: number;
  mix: number;
  reveal: number;
  opacity: number;
}

export interface DirectorOptions {
  cinematic: boolean;
  /** Facteur de vitesse du robot (1 = normal). Vitesses × k, accélérations × k² : même profil, durée ÷ k. */
  speed?: number;
  /** Assemblage : secondes par composant en avancement automatique (0 ou absent = au clic). */
  buildAuto?: number;
  /** Couverture → assemblage par un zoom continu (la couverture montre déjà le robot) au lieu d'un fondu. */
  coverZoom?: boolean;
  /** Durées d'apparition (reveal) et de transition entre slides (mix) selon l'animation de la slide. */
  panelDur?: (slide: number, kind: 'reveal' | 'mix') => number;
}

const EV_CAP = 32;

export class Director {
  plan: NavPlan;
  opts: DirectorOptions;
  state: NavState;
  /** Position atteinte (affichée). */
  pos: number;
  /** Position demandée. */
  target: number;
  s = 0;
  v = 0;
  acc = 0;
  time = 0;
  coverT = 0;
  introPlayed = false;
  /** Déplacement en cours déclenché par suivant/précédent (sinon : saut). */
  seq = true;
  speedMul = 1;
  /** Facteur de vitesse réglable en direct (touches + / −). */
  speedScale = 1;
  /** Avancement automatique de l'assemblage en pause (touche P). */
  buildPaused = false;
  hitLeg = -1;
  /** Tronçon dont la perturbation est appliquée à la pose (persiste pendant l'effacement). */
  hitPoseLeg = -1;
  hitGain = 0;
  private hitFired = false;
  private pendingAfterFade = -1;
  fadeActive = false;
  fadeT = 0;
  fadeDur = 0;
  fadeApplied = false;
  private fadeIntro = false;
  readonly panel: PanelView = { visible: false, where: 'stop', stop: -1, slide: -1, from: -1, mix: 1, reveal: 1, opacity: 0 };
  private events = new Int32Array(EV_CAP);
  private evHead = 0;
  private evTail = 0;
  private cursor = 0;

  constructor(plan: NavPlan, opts: DirectorOptions) {
    this.plan = plan;
    this.opts = opts;
    if (plan.coverPos >= 0) {
      this.pos = plan.coverPos;
      this.state = { name: 'COVER' };
    } else if (plan.buildPos >= 0) {
      this.pos = plan.buildPos;
      this.state = { name: 'BUILD', t: 0 };
    } else {
      this.pos = plan.startPos;
      this.state = { name: 'READY' };
      this.introPlayed = true;
    }
    this.target = this.pos;
    this.speedScale = Math.min(2.5, Math.max(0.5, opts.speed ?? 1));
  }

  // ----- Entrées -----------------------------------------------------------

  get stateName(): StateName {
    return this.state.name;
  }

  private base(): NavState {
    return this.state.name === 'MENU' ? this.state.prev : this.state;
  }

  /** Dernière position d'assemblage (écran du total), -1 sans séquence. */
  get buildEnd(): number {
    return this.plan.buildPos < 0 ? -1 : this.plan.buildPos + this.plan.buildCount - 1;
  }

  isBuildPos(p: number): boolean {
    return this.plan.buildPos >= 0 && p >= this.plan.buildPos && p <= this.buildEnd;
  }

  /** Étape d'assemblage affichée (0..n ; n = total), -1 hors assemblage. */
  buildStep(): number {
    return this.isBuildPos(this.pos) ? this.pos - this.plan.buildPos : -1;
  }

  next(): void {
    if (this.state.name === 'MENU') return;
    if (this.target < this.plan.positions.length - 1) this.target++;
    this.seq = true;
    this.speedMul = 1;
  }

  prev(): void {
    if (this.state.name === 'MENU') return;
    if (this.target > 0) this.target--;
    this.seq = true;
    this.speedMul = 1;
  }

  /** Saut vers une position (téléportation par défaut, trajet animé si animated). */
  gotoPos(p: number, animated = false): void {
    if (this.state.name === 'MENU') this.state = this.state.prev;
    const n = this.plan.positions.length;
    const t = Math.max(0, Math.min(n - 1, Math.round(p)));
    this.seq = false;
    const kind = this.plan.positions[t].kind;
    const st = this.state.name;
    const canAnimate = animated && kind !== 'cover' && kind !== 'build' && st !== 'COVER' && st !== 'BUILD' && st !== 'INTRO';
    if (!canAnimate) {
      this.target = t;
      this.startFade(TELEPORT_DUR, false);
      return;
    }
    this.target = t;
    this.speedMul = JUMP_SPEED;
  }

  gotoSlide(slide: number, animated = false): void {
    const p = this.plan.slideToPos[slide];
    if (p === undefined || p < 0) return;
    this.gotoPos(p, animated);
  }

  home(): void {
    this.gotoPos(0);
  }

  end(): void {
    this.gotoPos(this.plan.goalPos);
  }

  /** Maj+Début : rejoue la cinématique d'immersion depuis la couverture. */
  replayIntro(): void {
    if (this.plan.coverPos < 0) {
      this.gotoPos(this.plan.buildPos >= 0 ? this.plan.buildPos : this.plan.startPos);
      return;
    }
    if (this.state.name === 'MENU') this.state = this.state.prev;
    this.introPlayed = false;
    this.target = this.plan.coverPos;
    if (this.state.name === 'COVER' && !this.fadeActive) {
      this.target = this.plan.startPos;
      return;
    }
    this.startFade(COVER_FADE_DUR, true);
  }

  setMenu(open: boolean): void {
    if (open && this.state.name !== 'MENU') this.state = { name: 'MENU', prev: this.state };
    else if (!open && this.state.name === 'MENU') this.state = this.state.prev;
  }

  // ----- Événements -------------------------------------------------------

  private emit(e: number): void {
    const next = (this.evTail + 1) % EV_CAP;
    if (next === this.evHead) this.evHead = (this.evHead + 1) % EV_CAP;
    this.events[this.evTail] = e;
    this.evTail = next;
  }

  /** Défile les événements (0 = plus rien). */
  pollEvent(): number {
    if (this.evHead === this.evTail) return 0;
    const e = this.events[this.evHead];
    this.evHead = (this.evHead + 1) % EV_CAP;
    return e;
  }

  // ----- Requêtes ------------------------------------------------------------

  get position() {
    return this.plan.positions[this.pos];
  }

  get targetPosition() {
    return this.plan.positions[this.target];
  }

  /** Slide réellement affichée (-1 si aucune). */
  displayedSlide(): number {
    const st = this.base();
    if (this.fadeActive) return -1;
    switch (st.name) {
      case 'COVER':
        return this.plan.positions[this.pos].slide;
      case 'AT_STOP':
        return this.panel.visible && this.panel.mix >= 1 ? this.panel.slide : -1;
      case 'AT_GOAL':
      case 'CELEBRATING':
      case 'OUTRO_ZOOM':
      case 'OVERVIEW':
        return this.plan.positions[this.plan.goalPos].slide;
      default:
        return -1;
    }
  }

  requestedSlide(): number {
    const p = this.plan.positions[this.target];
    return p.kind === 'overview' ? this.plan.positions[this.plan.goalPos].slide : p.slide;
  }

  isIdle(): boolean {
    const st = this.base();
    if (this.fadeActive || this.pos !== this.target || this.v !== 0) return false;
    if (st.name === 'AT_STOP' || st.name === 'AT_GOAL') return this.panel.mix >= 1 && this.panel.reveal >= 1;
    return st.name === 'COVER' || st.name === 'BUILD' || st.name === 'READY' || st.name === 'OVERVIEW';
  }

  /** Alpha du fondu au noir (0..1). */
  fadeAlpha(): number {
    if (!this.fadeActive) return 0;
    const half = this.fadeDur * 0.45;
    return this.fadeT < half ? this.fadeT / half : Math.max(0, 1 - (this.fadeT - half) / (this.fadeDur - half));
  }

  /** Lacet additionnel (célébration). */
  extraYaw(): number {
    const st = this.base();
    if (st.name !== 'CELEBRATING') return 0;
    const u = Math.min(1, st.t / (CELEB_DUR * 0.85));
    const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    return e * Math.PI * 4;
  }

  /** Pose du robot à l'abscisse s (avec perturbation de frappe de mur). */
  robotPose(s: number, out: Pose): Pose {
    poseAt(this.plan.traj, s, out);
    if (this.hitPoseLeg >= 0 && this.hitGain > 0) {
      const h = this.plan.traj.hits[this.hitPoseLeg];
      if (h) applyHit(this.plan.traj, h, s, this.hitGain, out);
    }
    out.h += this.extraYaw();
    return out;
  }

  currentSeg(): Seg | null {
    const segs = this.plan.traj.segs;
    return segs.length ? segs[this.cursor] : null;
  }

  // ----- Simulation (pas fixe) -------------------------------------------------

  step(dt: number): void {
    if (this.state.name === 'MENU') return;
    this.time += dt;
    this.stepPanel(dt);
    if (this.hitLeg >= 0) {
      this.hitPoseLeg = this.hitLeg;
      this.hitGain = Math.min(1, this.hitGain + dt * 5);
    } else {
      this.hitGain = Math.max(0, this.hitGain - dt * 4);
      if (this.hitGain === 0) this.hitPoseLeg = -1;
    }

    if (this.fadeActive) {
      this.fadeT += dt;
      const half = this.fadeDur * 0.45;
      if (!this.fadeApplied && this.fadeT >= half) {
        this.applyTeleport(this.target);
        this.fadeApplied = true;
        if (this.fadeIntro) {
          this.fadeIntro = false;
          this.target = this.plan.startPos;
        }
      }
      if (this.fadeT >= this.fadeDur) this.fadeActive = false;
      return;
    }

    const P = this.plan.positions;
    const st = this.state;
    switch (st.name) {
      case 'COVER': {
        this.coverT += dt;
        if (this.target > this.pos && this.plan.buildPos >= 0) {
          // la couverture enchaîne toujours sur le début de l'assemblage : zoom continu vers le robot, ou fondu
          this.target = this.plan.buildPos;
          if (this.opts.coverZoom) {
            this.pos = this.target;
            this.s = this.plan.positions[this.pos].s;
            this.v = 0;
            this.buildPaused = false;
            this.state = { name: 'BUILD', t: 0, zoom: 0 };
            this.emit(EV_BUILD);
          } else this.startFade(COVER_FADE_DUR, false);
          break;
        }
        if (this.target > this.pos) {
          if (this.opts.cinematic && !this.introPlayed) {
            this.state = { name: 'INTRO', t: 0 };
            this.emit(EV_INTRO);
          } else {
            const t = this.target;
            this.target = this.plan.startPos;
            this.startFade(COVER_FADE_DUR, false);
            this.pendingAfterFade = t;
          }
        }
        break;
      }
      case 'BUILD': {
        if (st.zoom !== undefined) {
          // plongée depuis la couverture : le premier composant attend la fin du zoom (un « suivant » aussi)
          st.zoom += dt;
          if (st.zoom >= BUILD_ZOOM_DUR) st.zoom = undefined;
          else if (this.target >= this.pos) break;
        }
        if (this.target === this.pos) {
          if (!this.buildPaused) st.t += dt;
          const auto = this.opts.buildAuto ?? 0;
          if (auto > 0 && !this.buildPaused && this.pos < this.buildEnd && st.t >= auto) {
            this.target = this.pos + 1;
            this.seq = true;
          }
        }
        if (this.target === this.pos) break;
        if (this.isBuildPos(this.target)) {
          this.pos = this.target;
          st.t = 0;
          this.emit(EV_BUILD);
        } else if (this.target < this.pos) {
          this.startFade(COVER_FADE_DUR, false);
        } else if (this.opts.cinematic) {
          // fin de l'assemblage : mise sous tension et plongée vers le départ
          this.state = { name: 'INTRO', t: 0, fromBuild: true };
          this.emit(EV_INTRO);
        } else {
          const t = this.target;
          this.target = this.plan.startPos;
          this.startFade(COVER_FADE_DUR, false);
          this.pendingAfterFade = t;
        }
        break;
      }
      case 'INTRO': {
        st.t += dt;
        this.coverT += dt;
        if (this.target < this.plan.startPos) {
          this.introPlayed = true;
          if (st.fromBuild && this.isBuildPos(this.target)) {
            // retour à l'assemblage : sans fondu, la caméra revient d'elle-même
            this.pos = this.target;
            this.state = { name: 'BUILD', t: 0 };
            this.emit(EV_BUILD);
            break;
          }
          this.startFade(COVER_FADE_DUR, false);
          break;
        }
        if (st.t >= INTRO_DUR) {
          this.introPlayed = true;
          this.pos = this.plan.startPos;
          this.state = { name: 'READY' };
        }
        break;
      }
      case 'READY': {
        if (this.target > this.pos) this.beginMove();
        else if (this.target < this.pos) this.startFade(COVER_FADE_DUR, false);
        break;
      }
      case 'AT_STOP': {
        if (this.target === this.pos) break;
        const tp = P[this.target];
        if (tp.kind === 'stop' && tp.stop === st.stop) {
          this.panel.from = this.panel.mix >= 0.5 ? this.panel.slide : this.panel.from;
          this.panel.slide = tp.slide;
          this.panel.mix = 0;
          this.pos = this.target;
          this.emit(EV_SUBSLIDE);
        } else {
          this.beginMove();
        }
        break;
      }
      case 'MOVING':
      case 'CLOSING_MOVE': {
        const tp = P[this.target];
        const goalBound = tp.kind === 'goal' || tp.kind === 'overview';
        if (goalBound && st.name !== 'CLOSING_MOVE') this.state = { name: 'CLOSING_MOVE' };
        else if (!goalBound && st.name !== 'MOVING') this.state = { name: 'MOVING' };
        const sT = tp.kind === 'cover' || tp.kind === 'build' ? 0 : tp.s;
        const prevS = this.s;
        const arrived = this.integrate(dt, sT);
        this.checkHit(prevS);
        if (arrived) this.settle();
        break;
      }
      case 'AT_GOAL': {
        if (this.target > this.pos) {
          this.state = { name: 'OUTRO_ZOOM', t: 0, dir: 1 };
        } else if (this.target < this.pos) {
          this.beginMove();
        }
        break;
      }
      case 'CELEBRATING': {
        st.t += dt;
        if (this.target !== this.pos || st.t >= CELEB_DUR) this.state = { name: 'AT_GOAL' };
        break;
      }
      case 'OUTRO_ZOOM': {
        const wantOut = this.target === this.plan.overviewPos;
        st.dir = wantOut ? 1 : -1;
        st.t += (dt / (wantOut ? OUTRO_DUR : OUTRO_DUR * 0.5)) * st.dir;
        if (st.t >= 1) {
          st.t = 1;
          this.pos = this.plan.overviewPos;
          this.state = { name: 'OVERVIEW' };
        } else if (st.t <= 0) {
          st.t = 0;
          this.pos = this.plan.goalPos;
          this.state = { name: 'AT_GOAL' };
        }
        break;
      }
      case 'OVERVIEW': {
        if (this.target < this.pos) this.state = { name: 'OUTRO_ZOOM', t: 1, dir: -1 };
        break;
      }
    }
    if (this.pendingAfterFade >= 0 && !this.fadeActive) {
      this.target = this.pendingAfterFade;
      this.pendingAfterFade = -1;
    }
  }

  private stepPanel(dt: number): void {
    const p = this.panel;
    if (!p.visible) return;
    const st = this.base().name;
    const showing = st === 'AT_STOP' || st === 'AT_GOAL' || st === 'CELEBRATING' || st === 'OUTRO_ZOOM' || st === 'OVERVIEW';
    if (showing) {
      if (p.opacity < 1) p.opacity = Math.min(1, p.opacity + dt / PANEL_OUT_DUR);
      if (p.reveal < 1) p.reveal = Math.min(1, p.reveal + dt / Math.max(1e-3, this.opts.panelDur?.(p.slide, 'reveal') ?? REVEAL_DUR));
      if (p.mix < 1) {
        p.mix = Math.min(1, p.mix + dt / Math.max(1e-3, this.opts.panelDur?.(p.slide, 'mix') ?? SUB_DUR));
        if (p.mix >= 1) p.from = -1;
      }
    } else {
      p.opacity -= dt / PANEL_OUT_DUR;
      if (p.opacity <= 0) {
        p.opacity = 0;
        p.visible = false;
        p.from = -1;
        p.mix = 1;
      }
    }
  }

  private startFade(dur: number, intro: boolean): void {
    if (this.fadeActive && !this.fadeApplied) {
      // un fondu est déjà en cours : la cible a été mise à jour, il l'appliquera.
      this.fadeIntro = this.fadeIntro || intro;
      return;
    }
    // Si un fondu se rouvre, on repart du noir courant (alpha continu, pas d'empilement).
    const a = this.fadeAlpha();
    this.fadeActive = true;
    this.fadeT = a * dur * 0.45;
    this.fadeDur = dur;
    this.fadeApplied = false;
    this.fadeIntro = intro;
  }

  /** Placement immédiat à une position (milieu du fondu) : aucune animation rejouée. */
  private applyTeleport(p: number): void {
    const P = this.plan.positions[p];
    this.pos = p;
    this.s = P.s;
    this.v = 0;
    this.acc = 0;
    this.hitLeg = -1;
    this.hitPoseLeg = -1;
    this.hitGain = 0;
    this.cursor = Math.max(0, segIndexAt(this.plan.traj.segs, this.s));
    const panel = this.panel;
    switch (P.kind) {
      case 'cover':
        this.state = { name: 'COVER' };
        panel.visible = false;
        panel.opacity = 0;
        break;
      case 'build':
        // retour dans l'assemblage depuis l'extérieur : l'avancement automatique reprend
        if (this.state.name !== 'BUILD') this.buildPaused = false;
        this.state = { name: 'BUILD', t: 0 };
        panel.visible = false;
        panel.opacity = 0;
        break;
      case 'start':
        this.state = { name: 'READY' };
        this.introPlayed = true;
        panel.visible = false;
        panel.opacity = 0;
        break;
      case 'stop':
        this.introPlayed = true;
        this.state = { name: 'AT_STOP', stop: P.stop };
        this.showPanel('stop', P.stop, P.slide, false);
        break;
      case 'goal':
        this.introPlayed = true;
        this.state = { name: 'AT_GOAL' };
        this.showPanel('goal', -1, P.slide, false);
        break;
      case 'overview':
        this.introPlayed = true;
        this.state = { name: 'OVERVIEW' };
        this.showPanel('goal', -1, this.plan.positions[this.plan.goalPos].slide, false);
        break;
    }
    this.emit(EV_CUT);
  }

  private showPanel(where: 'stop' | 'goal', stop: number, slide: number, animate: boolean): void {
    const p = this.panel;
    p.visible = slide >= 0;
    p.where = where;
    p.stop = stop;
    p.slide = slide;
    p.from = -1;
    p.mix = 1;
    p.opacity = 1;
    p.reveal = animate ? 0 : 1;
    if (animate && p.visible) this.emit(EV_REVEAL);
  }

  private beginMove(): void {
    const tp = this.plan.positions[this.target];
    this.state = tp.kind === 'goal' || tp.kind === 'overview' ? { name: 'CLOSING_MOVE' } : { name: 'MOVING' };
    // Frappe de mur : uniquement en marche avant séquentielle, sur le tronçon qui commence ici.
    this.hitLeg = -1;
    this.hitFired = false;
    if (this.seq && tp.s > this.s) {
      const legS = this.plan.traj.legS;
      let leg = 0;
      while (leg + 1 < legS.length - 1 && this.s >= legS[leg + 1] - 1e-6) leg++;
      if (this.plan.traj.hits[leg]) this.hitLeg = leg;
    }
    this.emit(EV_DEPART);
  }

  private checkHit(prevS: number): void {
    if (this.hitLeg < 0) return;
    const h = this.plan.traj.hits[this.hitLeg];
    if (!h) return;
    if (this.v < 0) {
      // marche arrière : la perturbation s'efface
      this.hitLeg = -1;
      return;
    }
    if (!this.hitFired && prevS < h.contactS && this.s >= h.contactS) {
      this.hitFired = true;
      this.emit(EV_HIT);
    }
    if (this.s > h.endS) this.hitLeg = -1;
  }

  private settle(): void {
    const tp = this.plan.positions[this.target];
    this.hitLeg = -1;
    this.emit(EV_ARRIVE);
    switch (tp.kind) {
      case 'cover':
      case 'build':
      case 'start':
        this.pos = this.plan.startPos;
        this.state = { name: 'READY' };
        break;
      case 'stop':
        this.pos = this.target;
        this.state = { name: 'AT_STOP', stop: tp.stop };
        this.showPanel('stop', tp.stop, tp.slide, true);
        break;
      case 'goal':
      case 'overview': {
        this.pos = this.plan.goalPos;
        const goalSlide = this.plan.positions[this.plan.goalPos].slide;
        this.showPanel('goal', -1, goalSlide, true);
        if (this.seq && tp.kind === 'goal') {
          this.state = { name: 'CELEBRATING', t: 0 };
          this.emit(EV_CELEBRATE);
        } else {
          this.state = { name: 'AT_GOAL' };
        }
        break;
      }
    }
  }

  /** Intègre le mouvement vers sT avec profil de vitesse ; retourne true à l'arrivée. */
  private integrate(dt: number, sT: number): boolean {
    const segs = this.plan.traj.segs;
    const dist = sT - this.s;
    if (Math.abs(dist) < 1e-4 && Math.abs(this.v) < 0.05) {
      this.s = sT;
      this.v = 0;
      this.acc = 0;
      return true;
    }
    if (segs.length === 0) {
      this.s = sT;
      this.v = 0;
      return true;
    }
    const dir = dist > 0 ? 1 : -1;
    this.updateCursor(dir);
    const cap = this.capLookahead(dir, Math.abs(dist));
    const desired = dir * cap;
    const prevV = this.v;
    let dv = desired - this.v;
    const speeding = Math.abs(desired) > Math.abs(this.v) && desired * this.v >= 0;
    const k2 = this.speedScale * this.speedScale;
    const lim = (speeding ? A_ACC * k2 * this.speedMul : A_DEC * k2 * Math.max(1, this.speedMul * 0.8)) * dt;
    if (dv > lim) dv = lim;
    else if (dv < -lim) dv = -lim;
    this.v += dv;
    this.s += this.v * dt;
    this.acc = (this.v - prevV) / dt;
    if ((sT - this.s) * dir <= 0 && this.v * dir >= 0) {
      this.s = sT;
      this.v = 0;
      this.acc = 0;
      this.updateCursor(dir);
      return true;
    }
    const total = this.plan.traj.total;
    if (this.s < 0) this.s = 0;
    if (this.s > total) this.s = total;
    this.updateCursor(dir);
    return false;
  }

  private updateCursor(dir: number): void {
    const segs = this.plan.traj.segs;
    let c = this.cursor;
    if (c >= segs.length) c = segs.length - 1;
    if (c < 0) c = 0;
    const eps = 1e-7;
    while (c + 1 < segs.length && this.s >= segs[c + 1].s0 + (dir < 0 ? eps : 0)) c++;
    while (c > 0 && this.s < segs[c].s0 + (dir < 0 ? eps : 0)) c--;
    this.cursor = c;
  }

  private capLookahead(dir: number, distToTarget: number): number {
    const segs = this.plan.traj.segs;
    const k = this.speedScale;
    const mul = this.speedMul * k;
    const aDec = A_DEC * k * k;
    const cur = segs[this.cursor];
    let cap = cur.kind === SEG_PIVOT ? cur.cap * k : cur.cap * mul;
    const brake = Math.sqrt(2 * aDec * distToTarget);
    if (brake < cap) cap = brake;
    const LOOK = 24;
    if (dir > 0) {
      let d = cur.s0 + cur.len - this.s;
      for (let k = this.cursor + 1; k < segs.length && d < LOOK; k++) {
        const g = segs[k];
        const c = g.kind === SEG_PIVOT ? g.cap * k : g.cap * mul;
        const allowed = Math.sqrt(c * c + 2 * aDec * d);
        if (allowed < cap) cap = allowed;
        d += g.len;
      }
    } else {
      let d = this.s - cur.s0;
      for (let k = this.cursor - 1; k >= 0 && d < LOOK; k--) {
        const g = segs[k];
        const c = g.kind === SEG_PIVOT ? g.cap * k : g.cap * mul;
        const allowed = Math.sqrt(c * c + 2 * aDec * d);
        if (allowed < cap) cap = allowed;
        d += g.len;
      }
    }
    return Math.max(cap, 0.05);
  }
}
