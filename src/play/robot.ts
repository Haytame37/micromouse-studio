// Robot Micromouse procédural (aucun GLB) : PCB sérigraphié, composants CMS instanciés, micro-moteurs
// à réducteur avec encodeurs magnétiques, roues imprimées 3D, LiPo 2S, 4 paires IR (émetteur + phototransistor).
// Dimensions ≈ 90 × 100 × 35 mm (2,0 × 2,2 × 0,8 u), roues Ø 24 mm. Repère local : +Z avant, +X gauche, +Y haut.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { UNIT_MM, WHEEL_R } from '../core/nav.ts';
import { PART_KEYS, partIndex, type PartKey } from '../core/bom.ts';
import { makeCanvas, type TextureKit } from './textures.ts';

const MM = 1 / UNIT_MM;
/** Version non indexée (sans avertissement si elle l'est déjà). */
const ni = (g: THREE.BufferGeometry): THREE.BufferGeometry => (g.index ? g.toNonIndexed() : g);
export const AXLE_Y = WHEEL_R;
export const WHEEL_W = 7.5 * MM;
export const WHEEL_X = 1.0 - WHEEL_W / 2 - 0.01;
export const PCB_Y = 0.405;
export const PCB_T = 1.6 * MM;
export const PCB_TOP = PCB_Y + PCB_T;
const TRACK = WHEEL_X;

export type LedMode = 'off' | 'idle' | 'run' | 'boost' | 'slow' | 'hit' | 'reverse' | 'rainbow' | 'scan';

export interface IrSensor {
  name: 'irFL' | 'irFR' | 'irL' | 'irR';
  /** position locale de l'émetteur et direction locale (unitaire, plan XZ) */
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
}

const deg = Math.PI / 180;
export const IR_SENSORS: IrSensor[] = [
  { name: 'irFL', x: 0.42, y: 0.56, z: 0.93, dx: Math.sin(6 * deg), dz: Math.cos(6 * deg) },
  { name: 'irFR', x: -0.42, y: 0.56, z: 0.93, dx: -Math.sin(6 * deg), dz: Math.cos(6 * deg) },
  { name: 'irL', x: 0.74, y: 0.56, z: 0.74, dx: Math.sin(55 * deg), dz: Math.cos(55 * deg) },
  { name: 'irR', x: -0.74, y: 0.56, z: 0.74, dx: -Math.sin(55 * deg), dz: Math.cos(55 * deg) },
];

// ---------------------------------------------------------------------------
// Composants (placement partagé par la géométrie et la sérigraphie du PCB)
// ---------------------------------------------------------------------------

type Kind = 'R0805' | 'R1206' | 'C0805' | 'C1206' | 'LED' | 'LQFP64' | 'SO20' | 'QFN' | 'SOT223' | 'SOT23' | 'XTAL' | 'JST2' | 'JST6' | 'HDR4' | 'SW' | 'BTN' | 'BZ';
interface Comp {
  kind: Kind;
  ref: string;
  x: number;
  z: number;
  /** rotation en degrés (0 = grand côté selon X) */
  rot: number;
  color?: number;
  label?: string;
}

const COMPONENTS: Comp[] = [
  { kind: 'LQFP64', ref: 'U1', x: 0, z: 0.3, rot: 45, label: 'STM32F405' },
  { kind: 'XTAL', ref: 'Y1', x: 0.36, z: 0.42, rot: 90 },
  { kind: 'SO20', ref: 'U2', x: 0, z: -0.1, rot: 0, label: 'L293DD' },
  { kind: 'QFN', ref: 'U3', x: -0.3, z: 0.52, rot: 0, label: 'IMU' },
  { kind: 'SOT223', ref: 'U4', x: 0.56, z: -0.3, rot: 0, label: '3V3' },
  { kind: 'SOT23', ref: 'Q1', x: 0.6, z: 0.56, rot: 90 },
  { kind: 'SOT23', ref: 'Q2', x: 0.22, z: 0.72, rot: 0 },
  { kind: 'SOT23', ref: 'Q3', x: -0.22, z: 0.72, rot: 0 },
  { kind: 'SOT23', ref: 'Q4', x: -0.6, z: 0.56, rot: 90 },
  { kind: 'JST2', ref: 'J1', x: 0.72, z: -0.62, rot: 90, label: '7V4' },
  { kind: 'JST6', ref: 'J2', x: 0.6, z: 0.1, rot: 90, label: 'MOT_L' },
  { kind: 'JST6', ref: 'J3', x: -0.6, z: 0.1, rot: 90, label: 'MOT_R' },
  { kind: 'HDR4', ref: 'J4', x: -0.56, z: -0.32, rot: 0, label: 'SWD' },
  { kind: 'SW', ref: 'SW1', x: 0.72, z: -0.92, rot: 0, label: 'ON' },
  { kind: 'BTN', ref: 'SW2', x: -0.72, z: -0.62, rot: 90 },
  { kind: 'BTN', ref: 'SW3', x: -0.72, z: -0.85, rot: 90 },
  { kind: 'BZ', ref: 'BZ1', x: 0.6, z: 0.3, rot: 0 },
  { kind: 'LED', ref: 'D1', x: -0.24, z: -0.3, rot: 0, color: 0x3fd0ff },
  { kind: 'LED', ref: 'D2', x: -0.08, z: -0.3, rot: 0, color: 0x3fd0ff },
  { kind: 'LED', ref: 'D3', x: 0.08, z: -0.3, rot: 0, color: 0x3fd0ff },
  { kind: 'LED', ref: 'D4', x: 0.24, z: -0.3, rot: 0, color: 0x3fd0ff },
  { kind: 'LED', ref: 'D5', x: 0.52, z: -0.86, rot: 0, color: 0x40ff60 },
];

// Passifs : découplage du MCU, régulateur (10 µF + 22 µF), pont en H, chaîne IR (R1..R16).
(() => {
  const caps: Array<[number, number, number, Kind]> = [
    [-0.2, 0.3, 90, 'C0805'], [0.2, 0.3, 90, 'C0805'], [0, 0.5, 0, 'C0805'], [0, 0.1, 0, 'C0805'],
    [0.14, 0.52, 0, 'C0805'], [0.44, -0.18, 0, 'C1206'], [0.44, -0.42, 0, 'C1206'], [0.27, -0.1, 90, 'C0805'],
    [-0.27, -0.1, 90, 'C0805'], [0.36, 0.22, 90, 'C0805'], [0.36, 0.6, 90, 'C0805'], [-0.42, 0.3, 90, 'C0805'],
    [-0.15, -0.3, 0, 'C0805'], [0.38, -0.62, 0, 'C1206'],
  ];
  caps.forEach(([x, z, rot, kind], i) => COMPONENTS.push({ kind, ref: `C${i + 1}`, x, z, rot }));
  const res: Array<[number, number, number, Kind]> = [
    [0.66, 0.68, 90, 'R0805'], [0.54, 0.68, 90, 'R0805'], [0.48, 0.5, 0, 'R0805'],
    [0.3, 0.84, 0, 'R0805'], [0.14, 0.84, 0, 'R0805'], [0.22, 0.6, 0, 'R0805'],
    [-0.3, 0.84, 0, 'R0805'], [-0.14, 0.84, 0, 'R0805'], [-0.22, 0.6, 0, 'R0805'],
    [-0.66, 0.68, 90, 'R0805'], [-0.54, 0.68, 90, 'R0805'], [-0.48, 0.5, 0, 'R0805'],
    [0.46, 0.84, 0, 'R1206'], [-0.46, 0.84, 0, 'R1206'], [0.8, 0.42, 90, 'R1206'], [-0.8, 0.42, 90, 'R1206'],
    [-0.4, -0.44, 0, 'R0805'], [-0.24, -0.44, 0, 'R0805'], [-0.08, -0.44, 0, 'R0805'], [0.08, -0.44, 0, 'R0805'],
  ];
  res.forEach(([x, z, rot, kind], i) => COMPONENTS.push({ kind, ref: `R${i + 1}`, x, z, rot }));
})();

/** Pièce d'assemblage (séquence des coûts) d'un composant CMS. */
function partOf(c: Comp): PartKey {
  switch (c.kind) {
    case 'LQFP64': return 'mcu';
    case 'XTAL': return 'crystal';
    case 'SO20': return 'driver';
    case 'QFN': return 'imu';
    case 'SOT223': return 'regulator';
    case 'SOT23': return 'transistors';
    case 'R0805': case 'R1206': return 'resistors';
    case 'C0805': case 'C1206': return 'capacitors';
    case 'JST2': case 'JST6': case 'HDR4': return 'connectors';
    case 'SW': case 'BTN': return 'switches';
    case 'LED': return 'leds';
    case 'BZ': return 'buzzer';
  }
}

/** Empreinte (mm) : corps [L, l, h], pastilles. */
const BODY: Record<Kind, [number, number, number]> = {
  R0805: [2.0, 1.25, 0.5], R1206: [3.2, 1.6, 0.55], C0805: [2.0, 1.25, 0.9], C1206: [3.2, 1.6, 1.1],
  LED: [2.0, 1.25, 0.8], LQFP64: [10, 10, 1.4], SO20: [12.8, 7.5, 2.4], QFN: [3, 3, 0.85], SOT223: [6.5, 3.5, 1.6],
  SOT23: [2.9, 1.3, 1.0], XTAL: [11.4, 4.7, 3.6], JST2: [6.0, 4.5, 6.0], JST6: [14.0, 4.5, 6.0], HDR4: [10.16, 2.54, 2.5],
  SW: [8.6, 3.6, 3.5], BTN: [6.0, 3.5, 2.5], BZ: [9, 9, 5.5],
};

// ---------------------------------------------------------------------------
// Textures du robot (canvas)
// ---------------------------------------------------------------------------

const PCB_PX_PER_U = 930;

function pcbOutline(): THREE.Shape {
  // forme vue de dessus (x, -z) ; avant arrondi, encoches de roues
  const s = new THREE.Shape();
  const W = 1.0;
  const F = 1.1;
  const B = -1.1;
  const wz = 0.37;
  const wx = 0.79;
  const pts: Array<[number, number]> = [];
  const arc = (cxp: number, czp: number, r: number, a0: number, a1: number, n = 10) => {
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      pts.push([cxp + Math.cos(a) * r, czp + Math.sin(a) * r]);
    }
  };
  // contour anti-horaire en (x, z), en partant de l'arrière droit
  arc(-W + 0.32, B + 0.32, 0.32, Math.PI, Math.PI * 1.5);
  arc(W - 0.32, B + 0.32, 0.32, Math.PI * 1.5, Math.PI * 2);
  pts.push([W, -wz], [wx, -wz], [wx, wz], [W - 0.05, wz]);
  arc(W - 0.5, F - 0.42, 0.45, 0, Math.PI / 2, 12);
  arc(-W + 0.5, F - 0.42, 0.45, Math.PI / 2, Math.PI, 12);
  pts.push([-W + 0.05, wz], [-wx, wz], [-wx, -wz], [-W, -wz]);
  pts.forEach(([x, z], i) => (i === 0 ? s.moveTo(x, -z) : s.lineTo(x, -z)));
  s.closePath();
  return s;
}

interface PcbMaps {
  color: HTMLCanvasElement;
  rm: HTMLCanvasElement;
  height: HTMLCanvasElement;
}

function drawPcb(): PcbMaps {
  const W = Math.round(2.0 * PCB_PX_PER_U);
  const H = Math.round(2.2 * PCB_PX_PER_U);
  const col = makeCanvas(W, H);
  const rm = makeCanvas(W, H);
  const ht = makeCanvas(W, H);
  const k = PCB_PX_PER_U;
  const X = (x: number) => (1.0 - x) * k; // +X (gauche) à gauche de l'image vue de dessus depuis l'arrière… on garde l'orientation de la face
  const Y = (z: number) => (1.1 - z) * k;
  const mm = k * MM;
  const rnd = (() => {
    let a = 1234567;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  })();
  const g = col.g;
  const r = rm.g;
  const hh = ht.g;
  // fonds : vernis épargne vert, rugosité 0,35, non métallique ; bord FR4 crème
  g.fillStyle = '#e8dcb5';
  g.fillRect(0, 0, W, H);
  r.fillStyle = 'rgb(0,150,0)';
  r.fillRect(0, 0, W, H);
  hh.fillStyle = '#000';
  hh.fillRect(0, 0, W, H);
  g.fillStyle = '#0f5a32';
  g.fillRect(6, 6, W - 12, H - 12);
  r.fillStyle = 'rgb(0,88,0)';
  r.fillRect(6, 6, W - 12, H - 12);
  // grain du vernis
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,0'},${0.015 + rnd() * 0.03})`;
    g.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 4, 2 + rnd() * 4);
  }
  // plan de masse hachuré discret
  g.strokeStyle = 'rgba(40,140,80,0.10)';
  g.lineWidth = 2;
  for (let d = -H; d < W; d += 26) {
    g.beginPath();
    g.moveTo(d, 0);
    g.lineTo(d + H, H);
    g.stroke();
  }
  // pistes : routage orthogonal avec chanfreins à 45°, sous le vernis (plus claires, en relief)
  const trace = (pts: Array<[number, number]>, w: number) => {
    for (const ctx of [g, hh]) {
      ctx.beginPath();
      pts.forEach(([x, z], i) => (i === 0 ? ctx.moveTo(X(x), Y(z)) : ctx.lineTo(X(x), Y(z))));
      ctx.lineWidth = w * mm;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = ctx === g ? 'rgba(52,150,86,0.95)' : 'rgba(255,255,255,0.55)';
      ctx.stroke();
    }
  };
  const via = (x: number, z: number) => {
    g.fillStyle = '#2c8c55';
    g.beginPath();
    g.arc(X(x), Y(z), 0.45 * mm, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#0a3a20';
    g.beginPath();
    g.arc(X(x), Y(z), 0.18 * mm, 0, Math.PI * 2);
    g.fill();
    hh.fillStyle = 'rgba(255,255,255,0.7)';
    hh.beginPath();
    hh.arc(X(x), Y(z), 0.45 * mm, 0, Math.PI * 2);
    hh.fill();
  };
  // Routes plausibles : du MCU vers chaque composant
  const mcu = COMPONENTS[0];
  for (const c of COMPONENTS.slice(1)) {
    const n = c.kind === 'SO20' || c.kind === 'JST6' ? 4 : c.kind.startsWith('R') || c.kind.startsWith('C') ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const off = (i - (n - 1) / 2) * 0.03;
      const sx = mcu.x + Math.sign(c.x - mcu.x || 1) * 0.15 + off;
      const sz = mcu.z + off;
      const midZ = c.z + (rnd() - 0.5) * 0.05;
      const dz = Math.abs(midZ - sz);
      const dirx = Math.sign(c.x - sx) || 1;
      const pts: Array<[number, number]> = [[sx, sz]];
      const bend = Math.min(dz, Math.abs(c.x - sx) * 0.5);
      pts.push([sx + dirx * bend, sz + Math.sign(midZ - sz) * bend]);
      pts.push([sx + dirx * bend, midZ]);
      pts.push([c.x - dirx * 0.05, midZ]);
      pts.push([c.x, c.z + off]);
      trace(pts, c.kind === 'JST2' || c.kind === 'SOT223' ? 0.8 : 0.25);
      if (rnd() < 0.5) via(sx + dirx * bend, (sz + midZ) / 2);
    }
  }
  // Alimentation : bus 7V4 et 3V3
  trace([[0.72, -0.62], [0.56, -0.62], [0.56, -0.3]], 1.0);
  trace([[0.56, -0.3], [0.3, -0.3], [0.3, 0.1], [0.12, 0.2]], 0.7);
  trace([[0.56, -0.3], [0.56, -0.1], [0.2, -0.1]], 0.9);
  for (let i = 0; i < 26; i++) via((rnd() - 0.5) * 1.5, (rnd() - 0.5) * 1.8);

  // Pastilles (ENIG doré : métal, peu rugueux) et sérigraphie
  const pad = (x: number, z: number, w: number, l: number, rot: number) => {
    for (const [ctx, style] of [[g, '#d8b25c'], [r, 'rgb(0,60,255)'], [hh, 'rgba(255,255,255,0.8)']] as const) {
      ctx.save();
      ctx.translate(X(x), Y(z));
      ctx.rotate(-rot * deg);
      ctx.fillStyle = style;
      ctx.fillRect((-w / 2) * mm, (-l / 2) * mm, w * mm, l * mm);
      ctx.restore();
    }
  };
  const silk = (fn: (ctx: CanvasRenderingContext2D) => void) => {
    for (const [ctx, style, rough] of [[g, '#f2f2ea', false], [r, 'rgb(0,185,0)', true], [hh, 'rgba(255,255,255,0.35)', false]] as const) {
      ctx.save();
      ctx.strokeStyle = style;
      ctx.fillStyle = style;
      void rough;
      fn(ctx);
      ctx.restore();
    }
  };
  // Occlusion ambiante « cuite » : ombre douce autour de chaque composant, de la batterie et des ergots IR.
  const ao = (x: number, z: number, l: number, w: number, rot: number, alpha: number, blurMm: number) => {
    g.save();
    g.filter = `blur(${Math.max(1, blurMm * mm).toFixed(1)}px)`;
    g.translate(X(x), Y(z));
    g.rotate(-rot * deg);
    g.fillStyle = `rgba(0,10,4,${alpha})`;
    g.fillRect((-l / 2) * k, (-w / 2) * k, l * k, w * k);
    g.restore();
  };
  for (const c of COMPONENTS) {
    const [L, Wd, Hh] = BODY[c.kind];
    const grow = 0.6 + Hh * 0.25;
    ao(c.x, c.z, (L + grow) * MM, (Wd + grow) * MM, c.rot, Math.min(0.55, 0.25 + Hh * 0.05), 0.5 + Hh * 0.35);
  }
  ao(0, -0.68, 1.08, 0.62, 0, 0.6, 2.5);
  for (const s2 of IR_SENSORS) ao(s2.x - s2.dx * 0.06, s2.z - s2.dz * 0.06, 0.4, 0.2, Math.atan2(s2.dx, s2.dz) / deg, 0.5, 1.8);
  for (const c of COMPONENTS) {
    const [L, Wd] = BODY[c.kind];
    const rot = c.rot;
    const place = (lx: number, lz: number): [number, number] => {
      const a = rot * deg;
      return [c.x + (lx * Math.cos(a) - lz * Math.sin(a)) * MM, c.z + (lx * Math.sin(a) + lz * Math.cos(a)) * MM];
    };
    switch (c.kind) {
      case 'R0805': case 'C0805': case 'LED': {
        for (const sx of [-1, 1]) { const [px, pz] = place(sx * 0.95, 0); pad(px, pz, 1.0, 1.3, rot); }
        break;
      }
      case 'R1206': case 'C1206': {
        for (const sx of [-1, 1]) { const [px, pz] = place(sx * 1.5, 0); pad(px, pz, 1.2, 1.7, rot); }
        break;
      }
      case 'LQFP64': {
        for (let i = 0; i < 16; i++) {
          const o = (i - 7.5) * 0.5;
          for (const [lx, lz, pr] of [[-5.75, o, 0], [5.75, o, 0], [o, -5.75, 90], [o, 5.75, 90]] as const) {
            const [px, pz] = place(lx, lz);
            pad(px, pz, 1.4, 0.28, rot + pr);
          }
        }
        break;
      }
      case 'SO20': {
        for (let i = 0; i < 10; i++) {
          const o = (i - 4.5) * 1.27;
          for (const lz of [-4.7, 4.7]) { const [px, pz] = place(o, lz); pad(px, pz, 0.6, 1.9, rot); }
        }
        break;
      }
      case 'SOT223': {
        for (let i = 0; i < 3; i++) { const [px, pz] = place((i - 1) * 2.3, 3.1); pad(px, pz, 1.2, 2.0, rot); }
        { const [px, pz] = place(0, -3.1); pad(px, pz, 3.4, 2.0, rot); }
        break;
      }
      case 'SOT23': {
        for (const [lx, lz] of [[-0.95, 1.1], [0.95, 1.1], [0, -1.1]] as const) { const [px, pz] = place(lx, lz); pad(px, pz, 0.8, 0.9, rot); }
        break;
      }
      case 'QFN': {
        for (let i = 0; i < 4; i++) {
          const o = (i - 1.5) * 0.5;
          for (const [lx, lz, pr] of [[-1.55, o, 0], [1.55, o, 0], [o, -1.55, 90], [o, 1.55, 90]] as const) { const [px, pz] = place(lx, lz); pad(px, pz, 0.6, 0.25, rot + pr); }
        }
        break;
      }
      case 'XTAL': {
        for (const sx of [-1, 1]) { const [px, pz] = place(sx * 4.75, 0); pad(px, pz, 5.5, 2.0, rot); }
        break;
      }
      case 'JST2': case 'JST6': case 'HDR4': {
        const n = c.kind === 'JST2' ? 2 : c.kind === 'JST6' ? 6 : 4;
        const pitch = c.kind === 'HDR4' ? 2.54 : 2.0;
        for (let i = 0; i < n; i++) {
          const [px, pz] = place((i - (n - 1) / 2) * pitch, 0);
          for (const [ctx, style] of [[g, '#d8b25c'], [r, 'rgb(0,60,255)'], [hh, 'rgba(255,255,255,0.8)']] as const) {
            ctx.fillStyle = style;
            ctx.beginPath();
            ctx.arc(X(px), Y(pz), 0.75 * mm, 0, Math.PI * 2);
            ctx.fill();
          }
          g.fillStyle = '#20160a';
          g.beginPath();
          g.arc(X(px), Y(pz), 0.35 * mm, 0, Math.PI * 2);
          g.fill();
        }
        break;
      }
      default: {
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const [px, pz] = place(sx * (L / 2 - 0.6), sz * (Wd / 2 + 0.3)); pad(px, pz, 1.0, 0.8, rot); }
      }
    }
    // contour et repère de sérigraphie
    silk((ctx) => {
      ctx.translate(X(c.x), Y(c.z));
      ctx.rotate(-rot * deg);
      ctx.lineWidth = 0.15 * mm;
      const big = !['R0805', 'C0805', 'LED', 'R1206', 'C1206', 'SOT23'].includes(c.kind);
      if (big) {
        const m = c.kind === 'LQFP64' ? 6.6 : c.kind === 'SO20' ? 0 : 0.5;
        ctx.strokeRect(-(L / 2 + m) * mm, -(Wd / 2 + (c.kind === 'SO20' ? 3.0 : m)) * mm, (L + 2 * m) * mm, (Wd + 2 * (c.kind === 'SO20' ? 3.0 : m)) * mm);
        if (c.kind === 'LQFP64' || c.kind === 'SO20' || c.kind === 'QFN' || c.kind === 'JST2') {
          ctx.beginPath();
          ctx.arc(-(L / 2 + (c.kind === 'LQFP64' ? 7.4 : 1.2)) * mm, -(Wd / 2 + (c.kind === 'SO20' ? 3.6 : 1.0)) * mm, 0.45 * mm, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.strokeRect(-(L / 2 + 0.9) * mm, -(Wd / 2 + 0.35) * mm, (L + 1.8) * mm, (Wd + 0.7) * mm);
        if (c.kind === 'LED') {
          ctx.beginPath();
          ctx.moveTo(-(L / 2 + 1.3) * mm, -(Wd / 2) * mm);
          ctx.lineTo(-(L / 2 + 1.3) * mm, (Wd / 2) * mm);
          ctx.stroke();
        }
      }
    });
    silk((ctx) => {
      const lift = (BODY[c.kind][1] / 2 + (c.kind === 'SO20' ? 4.5 : c.kind === 'LQFP64' ? 7.5 : 1.6)) * MM;
      ctx.font = `600 ${Math.round((c.kind.startsWith('R') || c.kind.startsWith('C') ? 1.0 : 1.3) * mm)}px "DejaVu Sans Mono", Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.ref, X(c.x), Y(c.z + (c.rot === 90 ? 0 : lift)) + (c.rot === 90 ? -(BODY[c.kind][0] / 2 + 1.4) * mm : 0));
      if (c.label) {
        ctx.font = `600 ${Math.round(1.1 * mm)}px "DejaVu Sans Mono", Consolas, monospace`;
        ctx.fillText(c.label, X(c.x), Y(c.z - lift));
      }
    });
  }
  // Grandes inscriptions et logo (original : souris stylisée dans un labyrinthe)
  silk((ctx) => {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.round(3.2 * mm)}px "DejaVu Sans", Arial, sans-serif`;
    ctx.fillText('MICROMOUSE', X(0), Y(0.66));
    ctx.font = `600 ${Math.round(1.3 * mm)}px "DejaVu Sans Mono", Consolas, monospace`;
    ctx.fillText('mmSlides rev 2.1 · 2026', X(0), Y(0.6));
    ctx.fillText('2S LiPo 7V4 — 3V3 LDO', X(-0.22), Y(-0.98));
    // logo
    ctx.lineWidth = 0.35 * mm;
    const lx = X(0);
    const ly = Y(0.9);
    const s = 2.4 * mm;
    ctx.strokeRect(lx - s, ly - s * 0.8, s * 2, s * 1.6);
    ctx.beginPath();
    ctx.moveTo(lx - s, ly);
    ctx.lineTo(lx - s * 0.3, ly);
    ctx.moveTo(lx + s * 0.3, ly - s * 0.8);
    ctx.lineTo(lx + s * 0.3, ly + s * 0.2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(lx + s * 0.62, ly + s * 0.38, s * 0.22, s * 0.14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(lx + s * 0.78, ly + s * 0.24, s * 0.07, 0, Math.PI * 2);
    ctx.fill();
    // repères divers
    ctx.font = `700 ${Math.round(1.6 * mm)}px "DejaVu Sans", Arial, sans-serif`;
    ctx.fillText('+', X(0.82), Y(-0.55));
    ctx.fillText('−', X(0.82), Y(-0.69));
    for (const s2 of IR_SENSORS) {
      ctx.font = `600 ${Math.round(1.1 * mm)}px "DejaVu Sans Mono", Consolas, monospace`;
      ctx.fillText(s2.name.replace('ir', 'IR_'), X(s2.x), Y(s2.z - 0.2));
    }
    ctx.lineWidth = 0.2 * mm;
    // zone de la batterie (double-face)
    ctx.setLineDash([1.2 * mm, 0.8 * mm]);
    ctx.strokeRect(X(0.55), Y(-0.38), 1.1 * k, 0.6 * k);
    ctx.setLineDash([]);
  });
  // trous de fixation M2 (cuivre nu)
  for (const [x, z] of [[0.62, -0.06], [-0.62, -0.06], [0, -1.0], [0.45, 0.95], [-0.45, 0.95]] as const) {
    for (const [ctx, style] of [[g, '#cfa75a'], [r, 'rgb(0,70,255)']] as const) {
      ctx.fillStyle = style;
      ctx.beginPath();
      ctx.arc(X(x), Y(z), 2.2 * mm, 0, Math.PI * 2);
      ctx.fill();
    }
    g.fillStyle = '#111';
    g.beginPath();
    g.arc(X(x), Y(z), 1.1 * mm, 0, Math.PI * 2);
    g.fill();
  }
  return { color: col.c, rm: rm.c, height: ht.c };
}

interface Marking {
  text: string[];
  /** taille de la face (mm) */
  l: number;
  w: number;
  dark: boolean;
}

/** Codes CMS des résistances (3 chiffres). */
const R_CODES = ['103', '472', '221', '101', '1001', '332', '471', '102', '222', '104', '330', '4R7', '220', '473', '681', '151', '103', '472', '102', '561'];

function markingFor(c: Comp, index: number): Marking | null {
  switch (c.kind) {
    case 'LQFP64': return { text: ['STM32F405', 'RGT6', 'GH264 VG', '◉ 2614'], l: 10, w: 10, dark: false };
    case 'SO20': return { text: ['L293DD', 'GH4T1 MLT', 'e3'], l: 12.8, w: 7.5, dark: false };
    case 'QFN': return { text: ['IMU', '6A2'], l: 3, w: 3, dark: false };
    case 'SOT223': return { text: ['AZ1117', '-3.3'], l: 6.5, w: 3.5, dark: false };
    case 'SOT23': return { text: ['702'], l: 2.9, w: 1.3, dark: false };
    case 'XTAL': return { text: ['8.000', 'MHz  26'], l: 11.4, w: 4.7, dark: true };
    case 'R0805': case 'R1206': return { text: [R_CODES[index % R_CODES.length]], l: c.kind === 'R0805' ? 1.3 : 2.5, w: c.kind === 'R0805' ? 1.25 : 1.6, dark: false };
    default: return null;
  }
}

/** Atlas des marquages (fond transparent) ; retourne les rectangles UV de chaque entrée. */
function markingAtlas(marks: Marking[]): { canvas: HTMLCanvasElement; uv: Array<[number, number, number, number]> } {
  const pxPerMm = 44;
  const W = 1024;
  const rects: Array<[number, number, number, number]> = [];
  let x = 0;
  let y = 0;
  let rowH = 0;
  for (const m of marks) {
    const w = Math.ceil(m.l * pxPerMm);
    const h = Math.ceil(m.w * pxPerMm);
    if (x + w > W) {
      x = 0;
      y += rowH + 4;
      rowH = 0;
    }
    rects.push([x, y, w, h]);
    x += w + 4;
    rowH = Math.max(rowH, h);
  }
  const H = Math.max(64, Math.pow(2, Math.ceil(Math.log2(y + rowH + 4))));
  const { c, g } = makeCanvas(W, H);
  g.clearRect(0, 0, W, H);
  marks.forEach((m, i) => {
    const [rx, ry, rw, rh] = rects[i];
    g.save();
    g.beginPath();
    g.rect(rx, ry, rw, rh);
    g.clip();
    g.fillStyle = m.dark ? 'rgba(40,42,46,0.85)' : 'rgba(205,208,212,0.78)';
    const lines = m.text.length;
    const fs = Math.min(rh / (lines + 0.8), (rw / Math.max(...m.text.map((t) => t.length))) * 1.55);
    g.font = `600 ${fs.toFixed(1)}px "DejaVu Sans Mono", Consolas, monospace`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    m.text.forEach((t, k) => g.fillText(t, rx + rw / 2, ry + rh / 2 + (k - (lines - 1) / 2) * fs * 1.05));
    g.restore();
  });
  const uv = rects.map(([rx, ry, rw, rh]) => [rx / W, 1 - (ry + rh) / H, rw / W, rh / H] as [number, number, number, number]);
  return { canvas: c, uv };
}

/** Plis de la gaine thermorétractable (hauteur → normal map). */
function shrinkWrinkles(): HTMLCanvasElement {
  const { c, g } = makeCanvas(512, 256);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, 512, 256);
  let a = 77;
  const rnd = () => {
    a = (a * 1103515245 + 12345) & 0x7fffffff;
    return a / 0x7fffffff;
  };
  for (let i = 0; i < 70; i++) {
    const y0 = rnd() * 256;
    g.strokeStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,0'},${0.08 + rnd() * 0.18})`;
    g.lineWidth = 1 + rnd() * 5;
    g.beginPath();
    for (let x = 0; x <= 512; x += 16) {
      const y = y0 + Math.sin(x * 0.02 + i) * (3 + rnd() * 6);
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  return c;
}

function tireTread(): HTMLCanvasElement {
  const { c, g } = makeCanvas(1024, 128);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 1024, 128);
  g.fillStyle = '#000';
  for (let i = 0; i < 48; i++) {
    const x = (i / 48) * 1024;
    g.save();
    g.translate(x, 64);
    g.beginPath();
    g.moveTo(-3, -60);
    g.lineTo(8, -4);
    g.lineTo(-3, 60);
    g.lineTo(-10, 60);
    g.lineTo(1, -4);
    g.lineTo(-10, -60);
    g.closePath();
    g.fill();
    g.restore();
  }
  g.fillRect(0, 60, 1024, 5);
  return c;
}

function printLines(): HTMLCanvasElement {
  const { c, g } = makeCanvas(512, 512);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, 512, 512);
  for (let d = -512; d < 1024; d += 6) {
    g.strokeStyle = 'rgba(255,255,255,0.6)';
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(d, 0);
    g.lineTo(d + 512, 512);
    g.stroke();
  }
  return c;
}

function batteryLabel(): HTMLCanvasElement {
  const { c, g } = makeCanvas(1024, 512);
  const grd = g.createLinearGradient(0, 0, 0, 512);
  grd.addColorStop(0, '#1d4f9c');
  grd.addColorStop(1, '#173d7a');
  g.fillStyle = grd;
  g.fillRect(0, 0, 1024, 512);
  g.fillStyle = '#f5c518';
  g.fillRect(0, 300, 1024, 70);
  g.fillStyle = '#ffffff';
  g.font = '800 96px "DejaVu Sans", Arial, sans-serif';
  g.fillText('LiPo 2S', 50, 150);
  g.font = '600 56px "DejaVu Sans", Arial, sans-serif';
  g.fillText('7.4V · 1200mAh · 25C', 50, 240);
  g.fillStyle = '#10223f';
  g.font = '700 40px "DejaVu Sans", Arial, sans-serif';
  g.fillText('NE PAS PERCER · CHARGEUR LiPo UNIQUEMENT', 40, 348);
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 40; i++) g.fillRect(620 + i * 9, 400, i % 3 === 0 ? 5 : 2, 80);
  g.font = '500 30px "DejaVu Sans Mono", monospace';
  g.fillText('2S1P-1200-25C', 50, 450);
  return c;
}

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------

const EMIT_VERT_PARS = 'attribute vec3 aEmit;\nvarying vec3 vEmit;\n';
function emissiveInstanced(mat: THREE.MeshStandardMaterial, key: string, u: AssemblyUniforms): void {
  mat.onBeforeCompile = (shader) => {
    assemblyPatch(shader, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${EMIT_VERT_PARS}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEmit = aEmit;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEmit;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vEmit;');
  };
  mat.customProgramCacheKey = () => key;
}

// ---------------------------------------------------------------------------
// Assemblage (séquence des coûts) : chaque sommet connaît sa pièce (attribut aPart) ; la progression de
// chaque pièce (uniforme) la fait arriver de l'extérieur, se matérialiser (tramage) puis briller à l'impact.
// Progression 1 partout = robot complet : le surcoût est de quelques instructions par sommet.
// ---------------------------------------------------------------------------

export const ASSY_N = 24;
let curPart = 0;
/** Somme des positions locales par pièce (centre pour la caméra et la ligne de rappel). */
const partSum = new Float64Array(ASSY_N * 4);
function setPart(k: PartKey): void {
  curPart = partIndex(k);
}
function notePart(part: number, x: number, y: number, z: number, w = 1): void {
  const o = part * 4;
  partSum[o] += x * w;
  partSum[o + 1] += y * w;
  partSum[o + 2] += z * w;
  partSum[o + 3] += w;
}
/** Attribut aPart constant (maillage d'une seule pièce). */
function tagGeometry(g: THREE.BufferGeometry, k: PartKey): void {
  g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(partIndex(k)), 1));
}

/** Direction d'arrivée de chaque pièce : x = poussée radiale (depuis le centre du robot), y = hauteur. */
const ASSY_DIRS: Partial<Record<PartKey, [number, number]>> = {
  chassis: [0, 2.6], mcu: [0, 1.7], crystal: [0, 1.5], driver: [0, 1.7], imu: [0, 1.5], regulator: [0, 1.5],
  resistors: [0.9, 1.3], capacitors: [0.9, 1.3], transistors: [0.7, 1.3], connectors: [0.5, 1.3], switches: [0.5, 1.1],
  leds: [0.4, 1.1], buzzer: [0, 1.3], motors: [1.7, 0.45], wheels: [1.9, 0.05], irEmitters: [1.5, 0.55],
  irReceivers: [1.5, 0.55], battery: [1.5, 1.5],
};

const ASSY_VERT_PARS = /* glsl */ `
attribute float aPart;
uniform vec2 uAssy[${ASSY_N}];
uniform vec3 uAssyDir[${ASSY_N}];
uniform vec3 uAssyCenter;
varying vec2 vAssy;
`;

const ASSY_PROJECT = /* glsl */ `
vec4 mvPosition = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
vec4 asWp = modelMatrix * mvPosition;
{
  int ai = int(aPart + 0.5);
  vec2 asv = uAssy[ai];
  float at = asv.x;
  vec3 ad = uAssyDir[ai];
  #ifdef USE_INSTANCING
    vec3 aCen = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
  #else
    vec3 aCen = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  #endif
  vec2 rad = aCen.xz - uAssyCenter.xz;
  float rl = length(rad);
  vec2 rdir = rl > 0.03 ? rad / rl : vec2(0.0);
  float u = clamp(at / 0.8, 0.0, 1.0);
  float off = pow(1.0 - u, 3.0);
  asWp.xz += rdir * ad.x * off;
  asWp.y += ad.y * off;
  vAssy = vec2(smoothstep(0.0, 0.45, at), (1.0 - smoothstep(0.55, 1.0, at)) * step(0.001, at) + asv.y);
  if (at <= 0.0) asWp = vec4(uAssyCenter.x, -60.0, uAssyCenter.z, 1.0);
}
mvPosition = viewMatrix * asWp;
gl_Position = projectionMatrix * mvPosition;
`;

const ASSY_FRAG_PARS = /* glsl */ `
varying vec2 vAssy;
float assyDither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

export interface AssemblyUniforms {
  uAssy: { value: THREE.Vector2[] };
  uAssyDir: { value: THREE.Vector3[] };
  uAssyCenter: { value: THREE.Vector3 };
}

function assemblyPatch(shader: THREE.WebGLProgramParametersWithUniforms, u: AssemblyUniforms): void {
  shader.uniforms.uAssy = u.uAssy;
  shader.uniforms.uAssyDir = u.uAssyDir;
  shader.uniforms.uAssyCenter = u.uAssyCenter;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${ASSY_VERT_PARS}`)
    .replace('#include <project_vertex>', ASSY_PROJECT);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${ASSY_FRAG_PARS}`)
    .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vAssy.x < 0.999 && assyDither(gl_FragCoord.xy) > vAssy.x) discard;')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.22, 0.72, 1.0) * vAssy.y * (0.35 + 1.4 * pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.0));');
}

class InstBuilder {
  mats: THREE.Matrix4[] = [];
  cols: THREE.Color[] = [];
  parts: number[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, ry: number, color: THREE.ColorRepresentation, rx = 0, rz = 0): void {
    this.e.set(rx, ry, rz, 'YXZ');
    this.q.setFromEuler(this.e);
    this.p.set(x, y, z);
    this.s.set(sx, sy, sz);
    this.mats.push(this.m.compose(this.p, this.q, this.s).clone());
    this.cols.push(new THREE.Color(color));
    this.parts.push(curPart);
    notePart(curPart, x, y, z);
  }
  build(geo: THREE.BufferGeometry, mat: THREE.Material, name: string): THREE.InstancedMesh {
    const pa = new Float32Array(Math.max(1, this.parts.length));
    pa.set(this.parts);
    geo.setAttribute('aPart', new THREE.InstancedBufferAttribute(pa, 1));
    const im = new THREE.InstancedMesh(geo, mat, Math.max(1, this.mats.length));
    this.mats.forEach((m, i) => {
      im.setMatrixAt(i, m);
      im.setColorAt(i, this.cols[i]);
    });
    im.count = this.mats.length;
    im.name = name;
    im.castShadow = true;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    return im;
  }
}

export interface RobotDriveState {
  /** vitesse linéaire signée (u/s) et vitesse de lacet (rad/s) */
  v: number;
  yawRate: number;
  accel: number;
  led: LedMode;
  /** LED : 0 = éteintes, 1 = allumées */
  power: number;
  /** émetteurs et faisceaux IR : 0 = éteints, 1 = allumés (cinématique) */
  beamPower: number;
  time: number;
  /** distances des faisceaux IR (u) */
  beam: Float32Array;
  scan: number;
  celebrate: number;
  /** LED d'alimentation (verte) : -1 = suit `power`, sinon 0..1 (assemblage : s'allume avec la batterie). */
  pwrLed?: number;
}

export class Robot {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly wheelL = new THREE.Group();
  readonly wheelR = new THREE.Group();
  readonly ledLight: THREE.PointLight;
  readonly ledColor = new THREE.Color();
  triangles = 0;
  drawCalls = 0;
  private emitters!: THREE.InstancedMesh;
  private leds!: THREE.InstancedMesh;
  private beams!: THREE.InstancedMesh;
  private spots!: THREE.InstancedMesh;
  private emitAttr!: THREE.InstancedBufferAttribute;
  private ledAttr!: THREE.InstancedBufferAttribute;
  private beamAttr!: THREE.InstancedBufferAttribute;
  private spotAttr!: THREE.InstancedBufferAttribute;
  private wheelAngleL = 0;
  private wheelAngleR = 0;
  private pitch = 0;
  private pitchVel = 0;
  private disposables: Array<{ dispose(): void }> = [];
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpP = new THREE.Vector3();
  private tmpS = new THREE.Vector3();
  private tmpC = new THREE.Color();
  private zAxis = new THREE.Vector3(0, 0, 1);
  private beamDir = new THREE.Vector3();
  readonly irGroups: Record<IrSensor['name'], THREE.Group>;
  readonly ledGroups: THREE.Group[] = [];

  /** Uniformes d'assemblage partagés par tous les matériaux du robot. */
  readonly assy: AssemblyUniforms = {
    uAssy: { value: Array.from({ length: ASSY_N }, () => new THREE.Vector2(1, 0)) },
    uAssyDir: { value: Array.from({ length: ASSY_N }, () => new THREE.Vector3()) },
    uAssyCenter: { value: new THREE.Vector3() },
  };
  private partCenters: THREE.Vector3[] = [];
  private contact!: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

  constructor(kit: TextureKit) {
    partSum.fill(0);
    curPart = 0;
    for (const k of PART_KEYS) {
      const d = ASSY_DIRS[k];
      if (d) this.assy.uAssyDir.value[partIndex(k)].set(d[0], d[1], 0);
    }
    this.root.name = 'robot';
    this.body.name = 'body';
    this.wheelL.name = 'wheelL';
    this.wheelR.name = 'wheelR';
    this.root.add(this.body, this.wheelL, this.wheelR);
    this.irGroups = { irFL: new THREE.Group(), irFR: new THREE.Group(), irL: new THREE.Group(), irR: new THREE.Group() };
    for (const s of IR_SENSORS) {
      const gr = this.irGroups[s.name];
      gr.name = s.name;
      gr.position.set(s.x, s.y, s.z);
      gr.rotation.y = Math.atan2(s.dx, s.dz);
      this.body.add(gr);
    }

    const dielectric = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0 });
    const metal = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 1 });
    this.disposables.push(dielectric, metal);
    const assy = (m: THREE.Material, key: string) => {
      m.onBeforeCompile = (shader) => assemblyPatch(shader, this.assy);
      m.customProgramCacheKey = () => `mms-assy-${key}`;
    };
    assy(dielectric, 'diel');
    assy(metal, 'metal');

    // --- PCB ---
    const maps = drawPcb();
    const pcbColor = kit.canvasTexture(maps.color, { srgb: true });
    const pcbRM = kit.canvasTexture(maps.rm);
    const pcbHeight = kit.canvasTexture(maps.height);
    const pcbNormal = kit.normalFromHeight(pcbHeight, 1024, [1, 0, 0, 0], 1.5);
    const pcbMat = new THREE.MeshPhysicalMaterial({
      map: pcbColor, roughnessMap: pcbRM, metalnessMap: pcbRM, roughness: 1, metalness: 1, normalMap: pcbNormal, normalScale: new THREE.Vector2(0.6, 0.6),
      clearcoat: 0.3, clearcoatRoughness: 0.38,
    });
    const pcbGeo = new THREE.ExtrudeGeometry(pcbOutline(), { depth: PCB_T, bevelEnabled: false, curveSegments: 6 });
    pcbGeo.rotateX(-Math.PI / 2);
    pcbGeo.translate(0, PCB_Y, 0);
    const pa = pcbGeo.getAttribute('position');
    const uv = pcbGeo.getAttribute('uv');
    for (let i = 0; i < pa.count; i++) uv.setXY(i, (1.0 - pa.getX(i)) / 2.0, 1 - (1.1 - pa.getZ(i)) / 2.2);
    uv.needsUpdate = true;
    pcbGeo.computeVertexNormals();
    tagGeometry(pcbGeo, 'chassis');
    notePart(partIndex('chassis'), 0, PCB_Y, 0, 50);
    assy(pcbMat, 'pcb');
    const pcb = new THREE.Mesh(pcbGeo, pcbMat);
    pcb.name = 'pcb';
    pcb.castShadow = true;
    pcb.receiveShadow = true;
    this.body.add(pcb);
    this.disposables.push(pcbGeo, pcbMat);

    // --- Composants CMS (instanciés) ---
    const boxes = new InstBuilder();
    const mboxes = new InstBuilder();
    const cyl = new InstBuilder();
    const mcyl = new InstBuilder();
    const ledB = new InstBuilder();
    const y0 = PCB_TOP;
    const TIN = 0xd4d6d8;
    const GOLD = 0xe2b35a;
    const BLACK = 0x161616;
    const ledColors: number[] = [];
    const solder = new InstBuilder();
    const marks: Marking[] = [];
    const markPlace: Array<[number, number, number, number, number, number, number]> = [];
    let rIndex = 0;
    const SOLDER = 0xc9cdd1;
    /** ménisque de soudure (demi-sphère aplatie) */
    const fillet = (x: number, z: number, sx: number, sz: number, h: number, ry2: number) => solder.add(x, y0, z, sx, h, sz, ry2, SOLDER);
    for (const c of COMPONENTS) {
      const [L, Wd, Hh] = BODY[c.kind];
      setPart(partOf(c));
      const mk = markingFor(c, c.kind.startsWith('R') ? rIndex++ : 0);
      if (mk) {
        marks.push(mk);
        const topY = PCB_TOP + Hh * MM + 0.004 * MM;
        const fl = c.kind.startsWith('R') ? (L - 0.7) : mk.l;
        markPlace.push([c.x, topY, c.z, fl * MM, mk.w * MM, -c.rot * deg, curPart]);
      }
      const ry = c.rot * deg;
      const local = (lx: number, lz: number): [number, number] => [c.x + (lx * Math.cos(ry) - lz * Math.sin(ry)) * MM, c.z + (lx * Math.sin(ry) + lz * Math.cos(ry)) * MM];
      const yc = (h: number) => y0 + (h * MM) / 2;
      switch (c.kind) {
        case 'R0805': case 'R1206': case 'C0805': case 'C1206': {
          const capColor = c.kind.startsWith('C') ? 0x9c7a4e : BLACK;
          boxes.add(c.x, yc(Hh), c.z, (L - 0.7) * MM, Hh * MM, Wd * MM, -ry, capColor);
          for (const sx of [-1, 1]) {
            const [px, pz] = local(sx * (L / 2 - 0.25), 0);
            mboxes.add(px, yc(Hh + 0.02), pz, 0.5 * MM, (Hh + 0.02) * MM, Wd * MM, -ry, TIN);
            const [fx, fz] = local(sx * (L / 2 + 0.1), 0);
            fillet(fx, fz, 0.42 * MM, Wd * 0.55 * MM, Hh * 0.75 * MM, -ry);
          }
          break;
        }
        case 'LED': {
          boxes.add(c.x, yc(0.3), c.z, L * MM, 0.3 * MM, Wd * MM, -ry, 0xf2f2f2);
          for (const sx of [-1, 1]) {
            const [fx, fz] = local(sx * (L / 2 + 0.1), 0);
            fillet(fx, fz, 0.4 * MM, Wd * 0.5 * MM, 0.5 * MM, -ry);
          }
          ledB.add(c.x, y0 + 0.3 * MM + 0.25 * MM, c.z, (L - 0.5) * MM, 0.5 * MM, (Wd - 0.15) * MM, -ry, 0xffffff);
          ledColors.push(c.color ?? 0xffffff);
          const gr = new THREE.Group();
          gr.name = c.ref === 'D5' ? 'ledPower' : `led${c.ref.slice(1)}`;
          gr.position.set(c.x, y0 + 0.6 * MM, c.z);
          this.body.add(gr);
          this.ledGroups.push(gr);
          break;
        }
        case 'LQFP64': case 'SO20': case 'QFN': case 'SOT23': case 'SOT223': {
          boxes.add(c.x, yc(Hh), c.z, L * MM, Hh * MM, Wd * MM, -ry, 0x1b1b1d);
          // broches en aile de mouette
          const pins: Array<[number, number, number, number]> = [];
          if (c.kind === 'LQFP64') {
            for (let i = 0; i < 16; i++) {
              const o = (i - 7.5) * 0.5;
              pins.push([-5.5, o, 1.0, 0.22], [5.5, o, 1.0, 0.22], [o, -5.5, 0.22, 1.0], [o, 5.5, 0.22, 1.0]);
            }
            const [dx, dz] = local(-3.6, -3.6);
            mcyl.add(dx, y0 + Hh * MM + 0.03 * MM, dz, 0.5 * MM, 0.06 * MM, 0.5 * MM, 0, 0x5a5a5e);
          } else if (c.kind === 'SO20') {
            for (let i = 0; i < 10; i++) {
              const o = (i - 4.5) * 1.27;
              pins.push([o, -4.5, 0.42, 1.6], [o, 4.5, 0.42, 1.6]);
            }
            const [dx, dz] = local(-5.4, -2.6);
            mcyl.add(dx, y0 + Hh * MM + 0.03 * MM, dz, 0.6 * MM, 0.06 * MM, 0.6 * MM, 0, 0x5a5a5e);
          } else if (c.kind === 'SOT23') {
            pins.push([-0.95, 1.0, 0.4, 0.7], [0.95, 1.0, 0.4, 0.7], [0, -1.0, 0.4, 0.7]);
          } else if (c.kind === 'SOT223') {
            pins.push([-2.3, 2.6, 0.7, 1.6], [0, 2.6, 0.7, 1.6], [2.3, 2.6, 0.7, 1.6], [0, -2.6, 3.0, 1.6]);
          } else {
            for (let i = 0; i < 4; i++) {
              const o = (i - 1.5) * 0.5;
              pins.push([-1.5, o, 0.25, 0.2], [1.5, o, 0.25, 0.2], [o, -1.5, 0.2, 0.25], [o, 1.5, 0.2, 0.25]);
            }
          }
          for (const [lx, lz, sx, sz] of pins) {
            const [px, pz] = local(lx, lz);
            mboxes.add(px, y0 + 0.12 * MM, pz, sx * MM, 0.24 * MM, sz * MM, -ry, TIN);
            if (c.kind !== 'QFN') fillet(px, pz, (sx * 0.45 + 0.08) * MM, (sz * 0.45 + 0.08) * MM, 0.3 * MM, -ry);
          }
          break;
        }
        case 'XTAL': {
          mboxes.add(c.x, yc(Hh), c.z, L * MM, Hh * MM, Wd * MM, -ry, 0xc9ccd0);
          break;
        }
        case 'JST2': case 'JST6': {
          boxes.add(c.x, yc(Hh), c.z, L * MM, Hh * MM, Wd * MM, -ry, 0xeee6cf);
          const n = c.kind === 'JST2' ? 2 : 6;
          for (let i = 0; i < n; i++) {
            const [px, pz] = local((i - (n - 1) / 2) * 2.0, 0.4);
            mboxes.add(px, y0 + (Hh - 1.5) * MM, pz, 0.64 * MM, 3.0 * MM, 0.64 * MM, -ry, TIN);
            const [hx, hz] = local((i - (n - 1) / 2) * 2.0, 0.4);
            boxes.add(hx, y0 + (Hh + 0.01) * MM, hz, 1.6 * MM, 0.05 * MM, 1.6 * MM, -ry, 0x2a2620);
          }
          break;
        }
        case 'HDR4': {
          boxes.add(c.x, yc(Hh), c.z, L * MM, Hh * MM, Wd * MM, -ry, BLACK);
          for (let i = 0; i < 4; i++) {
            const [px, pz] = local((i - 1.5) * 2.54, 0);
            mboxes.add(px, y0 + 4.2 * MM, pz, 0.64 * MM, 8.4 * MM, 0.64 * MM, -ry, GOLD);
          }
          break;
        }
        case 'SW': {
          boxes.add(c.x, yc(Hh), c.z, L * MM, Hh * MM, Wd * MM, -ry, 0x23252a);
          mboxes.add(c.x + 1.2 * MM, y0 + (Hh + 1.5) * MM, c.z, 1.5 * MM, 3.0 * MM, 1.5 * MM, -ry, 0xb9bdc2);
          break;
        }
        case 'BTN': {
          mboxes.add(c.x, yc(1.6), c.z, L * MM, 1.6 * MM, Wd * MM, -ry, 0xb9bdc2);
          boxes.add(c.x, y0 + 2.0 * MM, c.z, 2.2 * MM, 1.0 * MM, 1.6 * MM, -ry, 0x101010);
          break;
        }
        case 'BZ': {
          cyl.add(c.x, yc(Hh), c.z, 4.5 * MM, Hh * MM, 4.5 * MM, 0, 0x141414);
          cyl.add(c.x, y0 + Hh * MM + 0.02 * MM, c.z, 1.0 * MM, 0.05 * MM, 1.0 * MM, 0, 0x050505);
          break;
        }
      }
    }

    // --- Moteurs à réducteur (30:1) + encodeurs magnétiques + supports ---
    setPart('motors');
    for (const side of [1, -1]) {
      const gx = side * 0.73;
      // réducteur 30:1 : deux flasques, entretoises et engrenages visibles (laiton / acier)
      mboxes.add(gx - side * 0.088, AXLE_Y, 0, 0.014, 10.4 * MM, 12.4 * MM, 0, 0x9aa0a6);
      mboxes.add(gx + side * 0.088, AXLE_Y, 0, 0.014, 10.4 * MM, 12.4 * MM, 0, 0x9aa0a6);
      for (const [oy, oz] of [[-4.4, -5.3], [-4.4, 5.3], [4.4, -5.3], [4.4, 5.3]] as const) {
        mcyl.add(gx, AXLE_Y + oy * MM, oz * MM, 0.55 * MM, 0.17, 0.55 * MM, 0, 0xb9bdc2, 0, Math.PI / 2);
      }
      mcyl.add(gx - side * 0.045, AXLE_Y, 0, 4.4 * MM, 0.03, 4.4 * MM, 0, 0xc9a45c, 0, Math.PI / 2);
      mcyl.add(gx + side * 0.02, AXLE_Y + 1.4 * MM, 1.8 * MM, 3.2 * MM, 0.028, 3.2 * MM, 0, 0xc2c6cb, 0, Math.PI / 2);
      mcyl.add(gx + side * 0.055, AXLE_Y - 1.2 * MM, -1.5 * MM, 3.8 * MM, 0.026, 3.8 * MM, 0, 0xc9a45c, 0, Math.PI / 2);
      mcyl.add(gx - side * 0.01, AXLE_Y - 1.6 * MM, 2.2 * MM, 1.2 * MM, 0.06, 1.2 * MM, 0, 0xd0d4d8, 0, Math.PI / 2);
      // cosses du moteur + soudure
      for (const sz of [-1, 1]) {
        mboxes.add(side * 0.262, AXLE_Y + 2.6 * MM, sz * 2.6 * MM, 0.02, 1.6 * MM, 0.5 * MM, 0, TIN);
        solder.add(side * 0.252, AXLE_Y + 2.6 * MM, sz * 2.6 * MM, 0.012, 0.9 * MM, 0.9 * MM, 0, SOLDER, 0, side * Math.PI / 2);
      }
      mcyl.add(side * 0.46, AXLE_Y, 0, 5 * MM, 0.34, 5 * MM, 0, 0xc8ccd0, 0, Math.PI / 2); // corps moteur
      cyl.add(side * 0.28, AXLE_Y, 0, 4.6 * MM, 0.03, 4.6 * MM, 0, 0x1a1a1a, 0, Math.PI / 2); // flasque arrière
      cyl.add(side * 0.245, AXLE_Y, 0, 6.2 * MM, 0.024, 6.2 * MM, 0, 0x1d6b3e, 0, Math.PI / 2); // PCB encodeur
      cyl.add(side * 0.215, AXLE_Y, 0, 3.0 * MM, 0.03, 3.0 * MM, 0, 0x3a3a40, 0, Math.PI / 2); // aimant 6 pôles
      boxes.add(side * 0.245, AXLE_Y + 3.8 * MM, 0.04, 0.03, 1.2 * MM, 1.5 * MM, 0, 0x111111); // capteurs Hall
      boxes.add(side * 0.245, AXLE_Y + 3.8 * MM, -0.04, 0.03, 1.2 * MM, 1.5 * MM, 0, 0x111111);
      mcyl.add(side * 0.875, AXLE_Y, 0, 1.5 * MM, 0.12, 1.5 * MM, 0, 0xd9dcdf, 0, Math.PI / 2); // axe (D)
      boxes.add(gx, PCB_Y - 0.035, 0, 0.26, 0.07, 0.34, 0, 0x151515); // support (bride)
      for (const sz of [-1, 1]) mcyl.add(gx, PCB_TOP + 0.012, sz * 0.13, 2.0 * MM, 0.024, 2.0 * MM, 0, 0x9ea3a8); // vis M2
      // fils moteur
    }
    // Patin arrière (PTFE) sur entretoise, entretoises avant, vis M2
    setPart('chassis');
    mcyl.add(0, PCB_Y - 0.13, -0.98, 2.4 * MM, 0.26, 2.4 * MM, 0, 0xc0b49a); // entretoise hexagonale laiton
    for (const sx of [-1, 1]) {
      mcyl.add(sx * 0.45, PCB_Y - 0.06, 0.95, 2.4 * MM, 0.12, 2.4 * MM, 0, 0xc0b49a);
      mcyl.add(sx * 0.45, PCB_TOP + 0.012, 0.95, 2.0 * MM, 0.024, 2.0 * MM, 0, 0x9ea3a8);
    }
    mcyl.add(0, PCB_TOP + 0.012, -1.0, 2.0 * MM, 0.024, 2.0 * MM, 0, 0x9ea3a8);

    // --- Capteurs IR sur ergots : émetteurs (bleutés) et phototransistors (noirs) ---
    const emitB = new InstBuilder();
    const bracketB = new InstBuilder();
    const recvB = new InstBuilder();
    for (const s of IR_SENSORS) {
      const a = Math.atan2(s.dx, s.dz);
      const px = -Math.cos(a);
      const pz = Math.sin(a);
      setPart('irEmitters');
      // ergot imprimé 3D (PLA gris anthracite) + vis M2 de fixation
      bracketB.add(s.x - s.dx * 0.06, (PCB_TOP + s.y) / 2 - 0.01, s.z - s.dz * 0.06, 0.36, s.y - PCB_TOP + 0.05, 0.15, a, 0x2b2e33);
      mcyl.add(s.x - s.dx * 0.13 + px * 0.07, s.y + 0.03, s.z - s.dz * 0.13 + pz * 0.07, 1.9 * MM, 0.02, 1.9 * MM, a, 0x9ea3a8);
      emitB.add(s.x, s.y, s.z, 1, 1, 1, a, 0xffffff);
      setPart('irReceivers');
      recvB.add(s.x + px * 0.14, s.y, s.z + pz * 0.14, 1, 1, 1, a, 0xffffff); // phototransistor à filtre jour
      setPart('irEmitters');
      // pattes
      for (const o of [-0.02, 0.02]) mboxes.add(s.x - s.dx * 0.16 + px * o, s.y - 0.05, s.z - s.dz * 0.16 + pz * o, 0.012, 0.11, 0.012, a, TIN);
    }

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 20, 1);
    this.disposables.push(boxGeo, cylGeo);
    // une géométrie par maillage instancié (l'attribut aPart est propre à chacun)
    const boxGeo2 = boxGeo.clone();
    const cylGeo2 = cylGeo.clone();
    this.disposables.push(boxGeo2, cylGeo2);
    this.body.add(boxes.build(boxGeo, dielectric, 'smdBodies'));
    this.body.add(mboxes.build(boxGeo2, metal, 'smdMetal'));
    this.body.add(cyl.build(cylGeo, dielectric, 'cylinders'));
    this.body.add(mcyl.build(cylGeo2, metal, 'metalCylinders'));

    // Soudures (ménisques brillants)
    const filletGeo = new THREE.SphereGeometry(1, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2);
    const solderMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.16, metalness: 1 });
    assy(solderMat, 'solder');
    const solderMesh = solder.build(filletGeo, solderMat, 'solder');
    solderMesh.castShadow = false;
    this.body.add(solderMesh);
    this.disposables.push(filletGeo, solderMat);

    // Marquages laser des circuits et codes des résistances
    const atlas = markingAtlas(marks);
    const markTex = kit.canvasTexture(atlas.canvas, { srgb: true });
    const markGeo = new THREE.PlaneGeometry(1, 1);
    markGeo.rotateX(-Math.PI / 2);
    markGeo.rotateY(Math.PI);
    const aUv = new Float32Array(marks.length * 4);
    atlas.uv.forEach((u, i) => aUv.set(u, i * 4));
    markGeo.setAttribute('aUv', new THREE.InstancedBufferAttribute(aUv, 4));
    const markMat = new THREE.MeshStandardMaterial({ map: markTex, transparent: true, depthWrite: false, roughness: 0.6, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    markMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aUv;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = uv * aUv.zw + aUv.xy;');
      assemblyPatch(shader, this.assy);
    };
    markMat.customProgramCacheKey = () => 'mms-marks';
    const markB = new InstBuilder();
    for (const [x, y, z, l, w, r, part] of markPlace) {
      curPart = part;
      markB.add(x, y, z, l, 1, w, r, 0xffffff);
    }
    const markMesh = markB.build(markGeo, markMat, 'markings');
    markMesh.castShadow = false;
    this.body.add(markMesh);
    this.disposables.push(markGeo, markMat);

    // Ergots imprimés 3D (lignes d'impression en relief)
    const printTex = kit.canvasTexture(printLines(), { repeat: true });
    const printNormal = kit.normalFromHeight(printTex, 512, [1, 0, 0, 0], 2.5);
    const bracketGeo = new RoundedBoxGeometry(1, 1, 1, 2, 0.08);
    const bracketMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0, normalMap: printNormal, normalScale: new THREE.Vector2(0.45, 0.45) });
    assy(bracketMat, 'bracket');
    this.body.add(bracketB.build(bracketGeo, bracketMat, 'irBrackets'));
    this.disposables.push(bracketGeo, bracketMat);

    // Phototransistors (époxy noir à lentille)
    const rA = new THREE.CylinderGeometry(2.5 * MM, 2.5 * MM, 0.13, 18, 1);
    rA.rotateX(Math.PI / 2);
    const rB = new THREE.SphereGeometry(2.5 * MM, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    rB.rotateX(Math.PI / 2);
    rB.translate(0, 0, 0.065);
    const rC = new THREE.CylinderGeometry(2.9 * MM, 2.9 * MM, 0.018, 18, 1);
    rC.rotateX(Math.PI / 2);
    rC.translate(0, 0, -0.06);
    const recvGeo = mergeGeometries([ni(rA), ni(rB), ni(rC)]) as THREE.BufferGeometry;
    [rA, rB, rC].forEach((gg) => gg.dispose());
    const recvMat = new THREE.MeshPhysicalMaterial({ color: 0x0b0b0e, roughness: 0.1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05 });
    assy(recvMat, 'recv');
    this.body.add(recvB.build(recvGeo, recvMat, 'irReceivers'));
    this.disposables.push(recvGeo, recvMat);

    // Émetteurs IR (dôme 5 mm) — émission par instance
    const domeA = new THREE.CylinderGeometry(2.5 * MM, 2.5 * MM, 0.15, 20, 1);
    domeA.rotateX(Math.PI / 2);
    const domeB = new THREE.SphereGeometry(2.5 * MM, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    domeB.rotateX(Math.PI / 2);
    domeB.translate(0, 0, 0.075);
    const rim = new THREE.CylinderGeometry(2.9 * MM, 2.9 * MM, 0.02, 20, 1);
    rim.rotateX(Math.PI / 2);
    rim.translate(0, 0, -0.07);
    const emitGeo = mergeGeometries([ni(domeA), ni(domeB), ni(rim)]) as THREE.BufferGeometry;
    [domeA, domeB, rim].forEach((gg) => gg.dispose());
    this.emitAttr = new THREE.InstancedBufferAttribute(new Float32Array(IR_SENSORS.length * 3), 3);
    this.emitAttr.setUsage(THREE.DynamicDrawUsage);
    emitGeo.setAttribute('aEmit', this.emitAttr);
    const emitMat = new THREE.MeshStandardMaterial({ color: 0xa9bfdc, roughness: 0.08, metalness: 0, transparent: false });
    emissiveInstanced(emitMat, 'mms-emit', this.assy);
    this.emitters = emitB.build(emitGeo, emitMat, 'irEmitters');
    this.body.add(this.emitters);
    this.disposables.push(emitGeo, emitMat);

    // LED de statut
    const ledGeo = new THREE.BoxGeometry(1, 1, 1);
    this.ledAttr = new THREE.InstancedBufferAttribute(new Float32Array(ledColors.length * 3), 3);
    this.ledAttr.setUsage(THREE.DynamicDrawUsage);
    ledGeo.setAttribute('aEmit', this.ledAttr);
    const ledMat = new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.2, metalness: 0 });
    emissiveInstanced(ledMat, 'mms-led', this.assy);
    this.leds = ledB.build(ledGeo, ledMat, 'leds');
    this.leds.castShadow = false;
    this.body.add(this.leds);
    this.disposables.push(ledGeo, ledMat);
    this.ledBase = ledColors.map((c) => new THREE.Color(c));

    // Faisceaux IR (cônes additifs, impulsions) + taches d'impact
    const beamGeo = new THREE.CylinderGeometry(0.035, 0.2, 1, 16, 1, true);
    beamGeo.rotateX(Math.PI / 2);
    beamGeo.translate(0, 0, 0.5);
    this.beamAttr = new THREE.InstancedBufferAttribute(new Float32Array(IR_SENSORS.length), 1);
    this.beamAttr.setUsage(THREE.DynamicDrawUsage);
    beamGeo.setAttribute('aI', this.beamAttr);
    const beamMat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        attribute float aI; varying float vI; varying float vZ; varying vec2 vUv;
        void main() { vI = aI; vZ = position.z; vUv = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying float vI; varying float vZ; varying vec2 vUv;
        void main() {
          float along = smoothstep(0.0, 0.08, vZ) * (1.0 - smoothstep(0.7, 1.0, vZ));
          float core = pow(1.0 - abs(vUv.x * 2.0 - 1.0), 2.0);
          gl_FragColor = vec4(vec3(1.0, 0.22, 0.42) * vI * (0.25 + core * 0.75) * along * 1.6, 1.0);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.beams = new THREE.InstancedMesh(beamGeo, beamMat, IR_SENSORS.length);
    this.beams.name = 'irBeams';
    this.beams.frustumCulled = false;
    this.beams.renderOrder = 3;
    this.disposables.push(beamGeo, beamMat);

    const spotGeo = new THREE.PlaneGeometry(1, 1);
    this.spotAttr = new THREE.InstancedBufferAttribute(new Float32Array(IR_SENSORS.length), 1);
    this.spotAttr.setUsage(THREE.DynamicDrawUsage);
    spotGeo.setAttribute('aI', this.spotAttr);
    const spotMat = new THREE.ShaderMaterial({
      uniforms: { tSprite: { value: kit.sprite } },
      vertexShader: /* glsl */ `
        attribute float aI; varying float vI; varying vec2 vUv;
        void main() { vI = aI; vUv = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tSprite; varying float vI; varying vec2 vUv;
        void main() { float a = texture2D(tSprite, vUv).a; gl_FragColor = vec4(vec3(1.0, 0.25, 0.45) * a * vI * 2.5, 1.0); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.spots = new THREE.InstancedMesh(spotGeo, spotMat, IR_SENSORS.length);
    this.spots.name = 'irSpots';
    this.spots.frustumCulled = false;
    this.spots.renderOrder = 3;
    this.disposables.push(spotGeo, spotMat);

    // --- Batterie LiPo 2S sous gaine + fils rouge / noir ---
    const batGeo = new RoundedBoxGeometry(1.0, 0.24, 0.56, 3, 0.05);
    const batTex = kit.canvasTexture(batteryLabel(), { srgb: true });
    const wrinkles = kit.canvasTexture(shrinkWrinkles(), { repeat: true });
    const wrinkleNormal = kit.normalFromHeight(wrinkles, 512, [1, 0, 0, 0], 3);
    const batMat = new THREE.MeshPhysicalMaterial({ map: batTex, roughness: 0.3, metalness: 0, normalMap: wrinkleNormal, normalScale: new THREE.Vector2(0.35, 0.35), clearcoat: 0.18, clearcoatRoughness: 0.45 });
    tagGeometry(batGeo, 'battery');
    assy(batMat, 'battery');
    notePart(partIndex('battery'), 0, PCB_TOP + 0.13, -0.68, 50);
    const battery = new THREE.Mesh(batGeo, batMat);
    battery.position.set(0, PCB_TOP + 0.012 + 0.12, -0.68);
    battery.name = 'battery';
    battery.castShadow = true;
    battery.receiveShadow = true;
    this.body.add(battery);
    this.disposables.push(batGeo, batMat);

    const misc: THREE.BufferGeometry[] = [];
    const wire = (pts: number[][], radius: number, color: number) => {
      const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
      const tg = new THREE.TubeGeometry(curve, 28, radius, 7, false);
      const n = tg.getAttribute('position').count;
      const cArr = new Float32Array(n * 3);
      const cc = new THREE.Color(color).convertSRGBToLinear();
      for (let i = 0; i < n; i++) cArr.set([cc.r, cc.g, cc.b], i * 3);
      tg.setAttribute('color', new THREE.BufferAttribute(cArr, 3));
      tg.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(curPart), 1));
      misc.push(ni(tg));
      tg.dispose();
    };
    const by = PCB_TOP + 0.15;
    setPart('battery');
    wire([[0.5, by, -0.55], [0.62, by + 0.05, -0.5], [0.72, PCB_TOP + 0.2, -0.58], [0.7, PCB_TOP + 0.12, -0.6]], 0.022, 0xd42020);
    wire([[0.5, by - 0.04, -0.6], [0.66, by, -0.66], [0.75, PCB_TOP + 0.2, -0.66], [0.74, PCB_TOP + 0.12, -0.64]], 0.022, 0x161616);
    setPart('motors');
    for (const side of [1, -1]) {
      const cols = [0xd42020, 0x161616, 0x2b6fd6, 0x2fa84f, 0xe8c21e, 0xf2f2f2];
      cols.forEach((cc, i) => {
        const o = (i - 2.5) * 0.018;
        wire([[side * 0.245, AXLE_Y + 0.12, o], [side * 0.3, PCB_Y - 0.03, o + 0.02], [side * 0.5, PCB_Y + 0.08, 0.1 + o], [side * 0.6, PCB_TOP + 0.13, 0.1 + o]], 0.006, cc);
      });
    }
    const skid = new THREE.SphereGeometry(0.075, 18, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    skid.translate(0, 0.075, -0.98);
    const skidCol = new Float32Array(skid.getAttribute('position').count * 3).fill(0.85);
    skid.setAttribute('color', new THREE.BufferAttribute(skidCol, 3));
    tagGeometry(skid, 'chassis');
    misc.push(ni(skid));
    skid.dispose();
    const miscGeo = mergeGeometries(misc) as THREE.BufferGeometry;
    misc.forEach((m) => m.dispose());
    const miscMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0 });
    assy(miscMat, 'misc');
    const miscMesh = new THREE.Mesh(miscGeo, miscMat);
    miscMesh.name = 'wires';
    miscMesh.castShadow = true;
    this.body.add(miscMesh);
    this.disposables.push(miscGeo, miscMat);

    // --- Roues : jante imprimée 3D (rayons, lignes d'impression) + pneu silicone à bande de roulement ---
    const rimShape = new THREE.Shape();
    rimShape.absarc(0, 0, 0.205, 0, Math.PI * 2, false);
    for (let i = 0; i < 5; i++) {
      const a0 = (i / 5) * Math.PI * 2 + 0.22;
      const a1 = a0 + (Math.PI * 2) / 5 - 0.44;
      const hole = new THREE.Path();
      hole.absarc(0, 0, 0.17, a0, a1, false);
      hole.absarc(0, 0, 0.075, a1, a0, true);
      hole.closePath();
      rimShape.holes.push(hole);
    }
    const hub = new THREE.Path();
    hub.absarc(0, 0, 1.6 * MM, 0, Math.PI * 2, true);
    rimShape.holes.push(hub);
    const rimFace = new THREE.ExtrudeGeometry(rimShape, { depth: WHEEL_W * 0.9, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 32 });
    rimFace.translate(0, 0, -WHEEL_W * 0.45);
    // moyeu saillant (côté moteur) avec vis de blocage
    const boss = new THREE.CylinderGeometry(3.4 * MM, 3.8 * MM, WHEEL_W * 0.75, 24, 1, true);
    boss.rotateX(Math.PI / 2);
    boss.translate(0, 0, -WHEEL_W * 0.75);
    const bossCap = new THREE.RingGeometry(1.6 * MM, 3.8 * MM, 24);
    bossCap.translate(0, 0, -WHEEL_W * 1.12);
    bossCap.rotateY(Math.PI);
    const rimGeo = mergeGeometries([ni(rimFace), ni(boss), ni(bossCap)]) as THREE.BufferGeometry;
    [rimFace, boss, bossCap].forEach((gg) => gg.dispose());
    rimGeo.rotateY(Math.PI / 2);
    const rimUv = rimGeo.getAttribute('uv');
    for (let i = 0; i < rimUv.count; i++) rimUv.setXY(i, rimUv.getX(i) * 4, rimUv.getY(i) * 4);
    tagGeometry(rimGeo, 'wheels');
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xe8742a, roughness: 0.55, metalness: 0, normalMap: printNormal, normalScale: new THREE.Vector2(0.5, 0.5) });
    assy(rimMat, 'rim');
    // pneu : profil arrondi tourné autour de l'axe
    const prof: THREE.Vector2[] = [];
    const tw = WHEEL_W;
    const r0 = 0.198;
    const r1 = WHEEL_R;
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const y = -tw / 2 + t * tw;
      const bulge = Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.5) * 2, 6)));
      prof.push(new THREE.Vector2(r0 + (r1 - r0) * bulge, y));
    }
    prof.unshift(new THREE.Vector2(r0, -tw / 2));
    prof.push(new THREE.Vector2(r0, tw / 2));
    const tireGeo = new THREE.LatheGeometry(prof, 72);
    tireGeo.rotateZ(Math.PI / 2);
    const tread = kit.canvasTexture(tireTread(), { repeat: true });
    const treadNormal = kit.normalFromHeight(tread, 1024, [1, 0, 0, 0], 4);
    tagGeometry(tireGeo, 'wheels');
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x1b1b1c, roughness: 0.82, metalness: 0, normalMap: treadNormal, normalScale: new THREE.Vector2(0.9, 0.9) });
    assy(tireMat, 'tire');
    for (const sd of [1, -1]) notePart(partIndex('wheels'), sd * WHEEL_X, AXLE_Y, 0, 10);
    this.disposables.push(rimGeo, rimMat, tireGeo, tireMat);
    for (const [w, side] of [[this.wheelL, 1], [this.wheelR, -1]] as const) {
      w.position.set(side * WHEEL_X, AXLE_Y, 0);
      const r = new THREE.Mesh(rimGeo, rimMat);
      // le moyeu est toujours côté moteur : roue droite = jante en miroir
      r.scale.x = -side;
      const t = new THREE.Mesh(tireGeo, tireMat);
      r.castShadow = t.castShadow = true;
      r.receiveShadow = t.receiveShadow = true;
      w.add(r, t);
    }

    // Ombre de contact (ancre le robot au sol, même en qualité basse)
    const contactGeo = new THREE.PlaneGeometry(2.7, 2.9);
    contactGeo.rotateX(-Math.PI / 2);
    const contactMat = new THREE.MeshBasicMaterial({ color: 0x000000, map: kit.sprite, transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const contact = new THREE.Mesh(contactGeo, contactMat);
    this.contact = contact;
    contact.position.y = 0.006;
    contact.renderOrder = 1;
    contact.name = 'contactShadow';
    this.root.add(contact);
    this.disposables.push(contactGeo, contactMat);

    // Lumière des LED (éclaire les murs proches) — pas d'ombre
    this.ledLight = new THREE.PointLight(0x3fd0ff, 0, 4.5, 2);
    this.ledLight.position.set(0, PCB_TOP + 0.35, -0.2);
    this.body.add(this.ledLight);

    this.root.updateMatrixWorld(true);
    // statistiques
    let tris = 0;
    let calls = 0;
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const gg = m.geometry;
      const n = gg.index ? gg.index.count / 3 : gg.getAttribute('position').count / 3;
      const inst = (m as unknown as THREE.InstancedMesh).isInstancedMesh ? (m as unknown as THREE.InstancedMesh).count : 1;
      tris += n * inst;
      calls++;
    });
    this.triangles = Math.round(tris + (this.beams.geometry.index?.count ?? 0) / 3 * 4 + 8);
    this.drawCalls = calls + 2;
    for (let i = 0; i < ASSY_N; i++) {
      const w = partSum[i * 4 + 3];
      this.partCenters.push(w > 0 ? new THREE.Vector3(partSum[i * 4] / w, partSum[i * 4 + 1] / w, partSum[i * 4 + 2] / w) : new THREE.Vector3(0, PCB_TOP, 0));
    }
  }

  /**
   * Assemblage : progression (0 = absente … 1 = posée) et mise en avant (0..1) de chaque pièce (indices PART_KEYS).
   * null = robot complet.
   */
  setAssembly(progress: Float32Array | null, highlight: Float32Array | null): void {
    const u = this.assy.uAssy.value;
    for (let i = 0; i < ASSY_N; i++) u[i].set(progress && i < progress.length ? progress[i] : 1, highlight && i < highlight.length ? highlight[i] : 0);
    const chassis = progress ? progress[partIndex('chassis')] : 1;
    this.contact.material.opacity = 0.62 * Math.min(1, Math.max(0, chassis));
  }

  /** Centre local (repère du robot) d'une pièce. */
  partCenter(i: number, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.partCenters[i] ?? this.partCenters[0]);
  }

  /** Ombres portées du robot (coupées pendant l'assemblage : le tampon d'ombre ne connaît pas l'animation). */
  setShadows(on: boolean): void {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.name !== 'contactShadow') m.castShadow = on && m.name !== 'solder' && m.name !== 'markings' && m.name !== 'leds';
    });
  }

  private ledBase: THREE.Color[] = [];

  /** Les faisceaux et taches IR vivent dans le repère monde (ajoutés à la scène). */
  attachFx(scene: THREE.Object3D): void {
    scene.add(this.beams, this.spots);
  }

  /** Mise à jour (aucune allocation). */
  update(dt: number, s: RobotDriveState, worldX: number, worldZ: number, heading: number): void {
    // Roues : cinématique différentielle (pivots = roues en sens opposés)
    const vL = s.v - s.yawRate * TRACK;
    const vR = s.v + s.yawRate * TRACK;
    this.wheelAngleL += (vL / WHEEL_R) * dt;
    this.wheelAngleR += (vR / WHEEL_R) * dt;
    this.wheelL.rotation.x = this.wheelAngleL;
    this.wheelR.rotation.x = this.wheelAngleR;
    // Cabrage / tangage : ressort amorti piloté par l'accélération
    const target = THREE.MathUtils.clamp(-s.accel * 0.0028, -0.06, 0.05);
    const k = 140;
    const c = 2 * Math.sqrt(k) * 0.55;
    this.pitchVel += (k * (target - this.pitch) - c * this.pitchVel) * dt;
    this.pitch += this.pitchVel * dt;
    // le pivot du tangage est l'axe des roues : p' = R(p − a) + a
    this.body.quaternion.setFromAxisAngle(this.tmpP.set(1, 0, 0), this.pitch);
    this.body.position.set(0, AXLE_Y, 0).sub(this.tmpS.set(0, AXLE_Y, 0).applyQuaternion(this.body.quaternion));

    // LED de statut
    const col = this.tmpC;
    const t = s.time;
    let lightI = 0.0;
    switch (s.led) {
      case 'off': col.setRGB(0, 0, 0); break;
      case 'idle': { const b = 0.15 + 0.85 * (0.5 + 0.5 * Math.sin(t * 2.4)); col.setRGB(0.15 * b, 0.75 * b, 1.0 * b); lightI = b; break; }
      case 'run': col.setRGB(0.2, 0.85, 1.0); lightI = 0.8; break;
      case 'boost': col.setRGB(0.1, 1.0, 1.0); lightI = 1.3; break;
      case 'slow': col.setRGB(1.0, 0.62, 0.08); lightI = 1.0; break;
      case 'hit': col.setRGB(1.0, 0.06, 0.04); lightI = 1.6; break;
      case 'reverse': col.setRGB(0.15, 0.3, 1.0); lightI = 1.0; break;
      case 'scan': col.setRGB(0.6, 0.95, 1.0); lightI = 1.1; break;
      case 'rainbow': col.setHSL((t * 0.9) % 1, 1, 0.55); lightI = 1.6; break;
    }
    const pw = s.power;
    const arr = this.ledAttr.array as Float32Array;
    const nLed = this.ledBase.length;
    for (let i = 0; i < nLed; i++) {
      if (i === nLed - 1) {
        // LED d'alimentation (verte, fixe)
        const pl = s.pwrLed !== undefined && s.pwrLed >= 0 ? s.pwrLed : pw;
        arr[i * 3] = 0.25 * 16 * pl;
        arr[i * 3 + 1] = 1.0 * 16 * pl;
        arr[i * 3 + 2] = 0.35 * 16 * pl;
        continue;
      }
      // chenillard léger sur les 4 LED de statut
      const phase = s.led === 'rainbow' ? 1 : 0.55 + 0.45 * Math.max(0, Math.sin(t * 6 - i * 0.9));
      let r = col.r;
      let g = col.g;
      let b = col.b;
      if (s.led === 'rainbow') {
        const h = (t * 0.9 + i * 0.18) % 1;
        const cc = this.tmpCol.setHSL(h, 1, 0.55);
        r = cc.r;
        g = cc.g;
        b = cc.b;
      }
      const intensity = 14 * pw * phase;
      arr[i * 3] = r * intensity;
      arr[i * 3 + 1] = g * intensity;
      arr[i * 3 + 2] = b * intensity;
    }
    this.ledAttr.needsUpdate = true;
    this.ledLight.color.copy(col);
    this.ledLight.intensity = lightI * pw * 0.8;

    // IR : émetteurs allumés un par un (comme le vrai robot), impulsions rapides jamais fixes.
    const em = this.emitAttr.array as Float32Array;
    const bi = this.beamAttr.array as Float32Array;
    const si = this.spotAttr.array as Float32Array;
    const n = IR_SENSORS.length;
    const slot = Math.floor(t * 38) % n;
    const ch = Math.sin(heading);
    const chc = Math.cos(heading);
    for (let i = 0; i < n; i++) {
      const sn = IR_SENSORS[i];
      const flick = 0.55 + 0.45 * Math.abs(Math.sin(t * 157 + i * 2.1)) * Math.abs(Math.sin(t * 61 + i));
      const on = (i === slot ? 1 : 0.18) * flick * s.beamPower * (1 + s.scan * 1.4);
      em[i * 3] = 2.2 * on;
      em[i * 3 + 1] = 0.25 * on;
      em[i * 3 + 2] = 0.9 * on;
      bi[i] = on * 0.3;
      // faisceau en repère monde
      const lx = sn.x;
      const lz = sn.z;
      const wx = worldX + lx * chc + lz * ch;
      const wz = worldZ - lx * ch + lz * chc;
      const ddx = sn.dx * chc + sn.dz * ch;
      const ddz = -sn.dx * ch + sn.dz * chc;
      const len = Math.max(0.05, s.beam[i]);
      this.beamDir.set(ddx, 0, ddz);
      this.tmpQ.setFromUnitVectors(this.zAxis, this.beamDir);
      this.tmpP.set(wx, sn.y, wz);
      const width = 0.6 + len * 0.25;
      this.tmpS.set(width, width, len);
      this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS);
      this.beams.setMatrixAt(i, this.tmpM);
      // tache sur le mur (si touché)
      const hit = len < 5.9 ? 1 : 0;
      si[i] = on * hit * 0.6;
      this.tmpP.set(wx + ddx * (len - 0.02), sn.y, wz + ddz * (len - 0.02));
      this.tmpQ.setFromUnitVectors(this.zAxis, this.beamDir.negate());
      const ss = 0.18 + len * 0.09;
      this.tmpS.set(ss, ss, 1);
      this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS);
      this.spots.setMatrixAt(i, this.tmpM);
    }
    this.emitAttr.needsUpdate = true;
    this.beamAttr.needsUpdate = true;
    this.spotAttr.needsUpdate = true;
    this.beams.instanceMatrix.needsUpdate = true;
    this.spots.instanceMatrix.needsUpdate = true;
    this.beams.visible = s.beamPower > 0.01;
    this.spots.visible = s.beamPower > 0.01;
  }

  private tmpCol = new THREE.Color();

  /** Position monde de l'émetteur i et sa direction (pour le calcul des distances). */
  sensorWorld(i: number, worldX: number, worldZ: number, heading: number, out: Float32Array): void {
    const sn = IR_SENSORS[i];
    const ch = Math.sin(heading);
    const chc = Math.cos(heading);
    out[0] = worldX + sn.x * chc + sn.z * ch;
    out[1] = worldZ - sn.x * ch + sn.z * chc;
    out[2] = sn.dx * chc + sn.dz * ch;
    out[3] = -sn.dx * ch + sn.dz * chc;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.beams.removeFromParent();
    this.spots.removeFromParent();
    this.root.traverse((o) => {
      const m = o as THREE.InstancedMesh;
      if (m.isInstancedMesh) m.dispose();
    });
    this.beams.dispose();
    this.spots.dispose();
    for (const d of this.disposables) d.dispose();
  }
}
