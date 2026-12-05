// Chronométrage dans le labyrinthe : deux barrières infrarouges (émetteur + récepteur sur les poteaux d'une
// ouverture) à la sortie de la case de départ et à l'entrée de la zone centrale, faisceau stylisé (rouge, il
// s'intensifie quand le robot le coupe), et chronomètre à afficheur 7 segments posé au bord du plateau, près du
// départ. Les pièces arrivent pendant la séquence d'assemblage ; l'afficheur montre le temps de course calculé
// par src/core/timing.ts (segments en géométrie : net à toute distance, aucune texture à renvoyer au GPU).

import * as THREE from 'three';
import { WALL_T } from '../core/nav.ts';
import { SEG_BITS, chronoDigits, type Gate, type RunTiming } from '../core/timing.ts';
import { HALF_MAZE } from './world.ts';

/** Hauteur du faisceau (milieu du robot). */
const BEAM_Y = 0.55;
/** Côté du boîtier d'un capteur. */
const HEAD = 0.3;
const HI_COLOR = new THREE.Color(0.25, 0.85, 1.0);

function easeOutCubic(t: number): number {
  const u = 1 - Math.min(1, Math.max(0, t));
  return 1 - u * u * u;
}
function smooth01(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

interface GateRig {
  gate: Gate;
  root: THREE.Group;
  heads: THREE.Group;
  housing: THREE.MeshStandardMaterial;
  beamCore: THREE.MeshBasicMaterial;
  beamHalo: THREE.MeshBasicMaterial;
  status: THREE.MeshBasicMaterial;
  beam: THREE.Group;
}

export class Timing {
  readonly group = new THREE.Group();
  readonly run: RunTiming;
  private gates: GateRig[] = [];
  private stand = new THREE.Group();
  private standBody = new THREE.Group();
  private standMat: THREE.MeshStandardMaterial;
  private segLit: THREE.MeshBasicMaterial;
  private segOff: THREE.MeshBasicMaterial;
  private segs: THREE.Mesh[][] = [];
  private dot: THREE.Mesh;
  private colon: THREE.Mesh[] = [];
  private shown = '';
  private disposables: Array<{ dispose(): void }> = [];
  /** Position et orientation de l'afficheur (cadrage de la caméra). */
  readonly displayCenter = new THREE.Vector3();
  readonly displayNormal = new THREE.Vector3();
  private progress = { start: 1, finish: 1, chrono: 1 };
  private highlight = { start: 0, finish: 0, chrono: 0 };
  private flash = { start: 0, finish: 0 };
  private seconds = 0;

  constructor(run: RunTiming) {
    this.run = run;
    this.group.name = 'timing';
    const headGeo = new THREE.BoxGeometry(HEAD, HEAD, HEAD);
    const lensGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.04, 20);
    lensGeo.rotateZ(Math.PI / 2);
    const ledGeo = new THREE.SphereGeometry(0.035, 12, 8);
    const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true);
    beamGeo.rotateZ(Math.PI / 2); // axe x
    const lensMat = new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.15, metalness: 0.2 });
    this.disposables.push(headGeo, lensGeo, ledGeo, beamGeo, lensMat);

    for (const gate of [run.start, run.finish]) {
      const root = new THREE.Group();
      // repère local : x de l'émetteur (poteau a) vers le récepteur (poteau b), z = sens de marche
      root.position.set(gate.x, 0, gate.z);
      root.rotation.y = Math.atan2(-(gate.bz - gate.az), gate.bx - gate.ax); // x local → de a vers b
      const span = Math.hypot(gate.bx - gate.ax, gate.bz - gate.az);
      const housing = new THREE.MeshStandardMaterial({ color: 0x1b2027, roughness: 0.45, metalness: 0.35 });
      const heads = new THREE.Group();
      const inner = span / 2 - (WALL_T / 2 + 0.006) - HEAD / 2;
      const status = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.6, 0.45) });
      const emitLed = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.35, 0.2) });
      for (const side of [-1, 1]) {
        const head = new THREE.Mesh(headGeo, housing);
        head.position.set(side * inner, 0, 0);
        head.castShadow = true;
        const lens = new THREE.Mesh(lensGeo, lensMat);
        lens.position.set(side * (inner - HEAD / 2 - 0.015), 0, 0);
        const led = new THREE.Mesh(ledGeo, side < 0 ? emitLed : status);
        led.position.set(side * inner, HEAD / 2 + 0.02, HEAD * 0.22);
        heads.add(head, lens, led);
      }
      heads.position.y = BEAM_Y;
      const beam = new THREE.Group();
      const beamCore = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.25, 0.15), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
      const beamHalo = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.12, 0.06), transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false });
      const len = 2 * (inner - HEAD / 2 - 0.03);
      const core = new THREE.Mesh(beamGeo, beamCore);
      core.scale.set(len, 0.012, 0.012);
      const halo = new THREE.Mesh(beamGeo, beamHalo);
      halo.scale.set(len, 0.05, 0.05);
      beam.add(core, halo);
      beam.position.y = BEAM_Y;
      root.add(heads, beam);
      this.group.add(root);
      this.disposables.push(housing, status, emitLed, beamCore, beamHalo);
      this.gates.push({ gate, root, heads, housing, beamCore, beamHalo, status, beam });
    }

    // --- Chronomètre : boîtier incliné sur deux pieds, au bord du plateau, face au labyrinthe ---
    this.standMat = new THREE.MeshStandardMaterial({ color: 0x20252c, roughness: 0.4, metalness: 0.45 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.35, metalness: 0.7 });
    const winMat = new THREE.MeshStandardMaterial({ color: 0x030405, roughness: 0.08, metalness: 0.1 });
    this.segLit = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.35, 0.07, 0.035) });
    this.segOff = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.055, 0.009, 0.006) });
    this.disposables.push(this.standMat, legMat, winMat, this.segLit, this.segOff);
    const BW = 6.0;
    const BH = 2.3;
    const BD = 0.5;
    const legH = 1.15;
    const legGeo = new THREE.BoxGeometry(0.16, legH, 0.16);
    const footGeo = new THREE.BoxGeometry(0.5, 0.06, 1.1);
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, legMat);
      leg.position.set(sx * BW * 0.36, legH / 2, 0);
      const foot = new THREE.Mesh(footGeo, legMat);
      foot.position.set(sx * BW * 0.36, 0.03, 0.1);
      this.stand.add(leg, foot);
    }
    const tilt = 0.55;
    this.standBody.position.set(0, legH, 0);
    this.standBody.rotation.x = -tilt;
    const boxGeo = new THREE.BoxGeometry(BW, BH, BD);
    const box = new THREE.Mesh(boxGeo, this.standMat);
    box.position.set(0, BH / 2, 0);
    const winGeo = new THREE.PlaneGeometry(BW - 0.5, BH * 0.68);
    const win = new THREE.Mesh(winGeo, winMat);
    win.position.set(0, BH * 0.58, BD / 2 + 0.004);
    // étiquette (texture fixe, dessinée une fois)
    const labelTex = labelTexture();
    const labelMat = new THREE.MeshBasicMaterial({ map: labelTex, transparent: true });
    const labelGeo = new THREE.PlaneGeometry(BW - 0.5, 0.42);
    const label = new THREE.Mesh(labelGeo, labelMat);
    label.position.set(0, BH * 0.12, BD / 2 + 0.004);
    // bip et LED d'état sur le dessus
    const bipGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.12, 24);
    const bip = new THREE.Mesh(bipGeo, winMat);
    bip.position.set(BW * 0.38, BH + 0.06, 0);
    this.standBody.add(box, win, label, bip);
    this.disposables.push(legGeo, footGeo, boxGeo, winGeo, labelTex, labelMat, labelGeo, bipGeo);

    // 4 chiffres 7 segments (légèrement italiques), point décimal et deux-points
    const DH = BH * 0.5;
    const DW = DH * 0.52;
    const T = DH * 0.12;
    const hGeo = segGeometry(DW - T * 0.35, T);
    const vGeo = segGeometry(DH / 2 - T * 0.35, T);
    const dotGeo = new THREE.CircleGeometry(T * 0.62, 16);
    this.disposables.push(hGeo, vGeo, dotGeo);
    const slant = 0.1;
    const pitch = DW * 1.55;
    const y0 = BH * 0.58;
    const z0 = BD / 2 + 0.012;
    const xs = [-1.5, -0.5, 0.5, 1.5].map((k) => k * pitch + (k > 0 ? 0.16 : -0.16));
    // a b c d e f g
    const place: Array<[number, number, boolean]> = [
      [0, DH / 2, false], [DW / 2, DH / 4, true], [DW / 2, -DH / 4, true], [0, -DH / 2, false],
      [-DW / 2, -DH / 4, true], [-DW / 2, DH / 4, true], [0, 0, false],
    ];
    for (const x of xs) {
      const digit: THREE.Mesh[] = [];
      for (const [sx, sy, vert] of place) {
        const m = new THREE.Mesh(vert ? vGeo : hGeo, this.segOff);
        m.position.set(x + sx + sy * slant, y0 + sy, z0);
        m.rotation.z = vert ? Math.PI / 2 - slant : 0;
        this.standBody.add(m);
        digit.push(m);
      }
      this.segs.push(digit);
    }
    this.dot = new THREE.Mesh(dotGeo, this.segOff);
    this.dot.position.set((xs[1] + xs[2]) / 2 - DH / 2 * slant, y0 - DH / 2, z0);
    for (const sy of [DH * 0.22, -DH * 0.22]) {
      const c = new THREE.Mesh(dotGeo, this.segOff);
      c.position.set((xs[1] + xs[2]) / 2 + sy * slant, y0 + sy, z0);
      this.colon.push(c);
    }
    this.standBody.add(this.dot, ...this.colon);
    this.stand.add(this.standBody);

    // au bord du plateau, côté ouest, à hauteur de la case de départ ; face au labyrinthe (vers +x)
    const sz = Math.min(HALF_MAZE - 6, Math.max(-HALF_MAZE + 6, run.start.z - 8));
    this.stand.position.set(-HALF_MAZE - 3.2, 0, sz);
    this.stand.rotation.y = Math.PI / 2;
    this.group.add(this.stand);
    this.group.updateMatrixWorld(true);
    win.getWorldPosition(this.displayCenter);
    this.displayNormal.set(0, 0, 1).applyQuaternion(win.getWorldQuaternion(new THREE.Quaternion()));
    this.setDigits(0);
  }

  /** Point de vue de la caméra pour une pièce du chronométrage (assemblage) ; retourne le champ (°). */
  viewOf(part: 'startGate' | 'finishGate' | 'chrono', time: number, outPos: THREE.Vector3, outLook: THREE.Vector3): number {
    const sway = Math.sin(time * 0.25) * 0.9;
    if (part === 'chrono') {
      const n = this.displayNormal;
      outLook.copy(this.displayCenter);
      outLook.y -= 0.2;
      // un peu de côté pour voir le boîtier en volume
      outPos.copy(this.displayCenter).addScaledVector(n, 8.5);
      outPos.z += 2.2 + sway;
      outPos.y += 1.6;
      return 40;
    }
    const g = part === 'startGate' ? this.run.start : this.run.finish;
    // trois-quarts arrière, au-dessus des murs : les deux capteurs et le faisceau dans le champ
    const px = -g.nz;
    const pz = g.nx;
    outLook.set(g.x, BEAM_Y + 0.3, g.z);
    outPos.set(g.x - g.nx * 4.2 + px * (1.6 + sway), 5.6, g.z - g.nz * 4.2 + pz * (1.6 + sway));
    return 44;
  }

  /** Progression d'assemblage (0..1) et mise en avant de chaque pièce ; supports = poteaux et sol posés. */
  setBuild(start: number, finish: number, chrono: number, hiStart: number, hiFinish: number, hiChrono: number, posts: number, floor: number): void {
    this.progress.start = Math.min(start, posts);
    this.progress.finish = Math.min(finish, posts);
    this.progress.chrono = Math.min(chrono, floor);
    this.highlight.start = hiStart;
    this.highlight.finish = hiFinish;
    this.highlight.chrono = hiChrono;
  }

  /** Temps affiché (s) et faisceaux coupés (0..1). */
  setRun(seconds: number, flashStart: number, flashFinish: number): void {
    this.seconds = seconds;
    this.flash.start = flashStart;
    this.flash.finish = flashFinish;
  }

  update(time: number): void {
    const ps = [this.progress.start, this.progress.finish];
    const hs = [this.highlight.start, this.highlight.finish];
    const fl = [this.flash.start, this.flash.finish];
    this.gates.forEach((g, i) => {
      const p = ps[i];
      g.root.visible = p > 0.001;
      if (!g.root.visible) return;
      // les capteurs glissent le long des poteaux jusqu'à la hauteur du faisceau
      const e = easeOutCubic(p / 0.8);
      g.heads.position.y = BEAM_Y + (1 - e) * 2.4;
      g.heads.scale.setScalar(0.5 + 0.5 * e);
      g.housing.emissive.copy(HI_COLOR).multiplyScalar(hs[i] * 1.1);
      const on = smooth01(0.8, 1, p);
      g.beam.visible = on > 0.01;
      const f = fl[i];
      const hum = 0.88 + 0.12 * Math.sin(time * 9 + i * 2);
      g.beamCore.opacity = on * hum * (0.75 + 0.25 * f);
      g.beamCore.color.setRGB(2.2 + 2.2 * f, 0.25 + 1.4 * f, 0.15 + 0.6 * f);
      g.beamHalo.opacity = on * (0.16 + 0.3 * f);
      // LED d'état du récepteur : verte, ambre quand le faisceau est coupé
      g.status.color.setRGB(0.2 + 2.2 * f, 1.6 - 0.5 * f, 0.45 - 0.35 * f);
    });
    const pc = this.progress.chrono;
    this.stand.visible = pc > 0.001;
    if (!this.stand.visible) return;
    // le chronomètre sort du plateau (comme les murs qui poussent)
    const e = easeOutCubic(pc);
    this.stand.position.y = -(1 - e) * 3.6;
    this.standMat.emissive.copy(HI_COLOR).multiplyScalar(this.highlight.chrono * 0.6);
    this.setDigits(pc >= 1 ? this.seconds : 0);
  }

  private setDigits(sec: number): void {
    const d = chronoDigits(sec);
    const key = `${d.digits}${d.dot ? '.' : ''}${d.colon ? ':' : ''}`;
    if (key === this.shown) return;
    this.shown = key;
    for (let i = 0; i < 4; i++) {
      const bits = SEG_BITS[d.digits.charCodeAt(i) - 48] ?? 0;
      const digit = this.segs[i];
      for (let s = 0; s < 7; s++) digit[s].material = bits & (1 << s) ? this.segLit : this.segOff;
    }
    // un seul séparateur à la fois : point décimal (SS.cc) ou deux-points (MM:SS)
    this.dot.material = this.segLit;
    this.dot.visible = d.dot;
    for (const c of this.colon) {
      c.material = this.segLit;
      c.visible = d.colon;
    }
  }

  /** Texte affiché (tests visuels). */
  get displayText(): string {
    return this.shown;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
  }
}

/** Segment hexagonal (longueur l, épaisseur t), centré, le long de x. */
function segGeometry(l: number, t: number): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-l / 2, 0);
  s.lineTo(-l / 2 + t / 2, t / 2);
  s.lineTo(l / 2 - t / 2, t / 2);
  s.lineTo(l / 2, 0);
  s.lineTo(l / 2 - t / 2, -t / 2);
  s.lineTo(-l / 2 + t / 2, -t / 2);
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

function labelTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 80;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = 'rgba(214, 222, 232, 0.92)';
  g.font = '600 44px system-ui, sans-serif';
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillText('CHRONO', 24, 42);
  g.fillStyle = 'rgba(160, 172, 186, 0.85)';
  g.font = '500 34px system-ui, sans-serif';
  g.textAlign = 'right';
  g.fillText('temps de course · départ → arrivée', c.width - 24, 42);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
