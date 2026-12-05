// Séquence d'assemblage (coûts) : à chaque composant de la nomenclature, ses pièces 3D arrivent sur le robot
// ou dans le labyrinthe (sol qui se déploie, poteaux et murs qui poussent en vague depuis le départ, peinture),
// pendant que le HUD additionne les prix. Caméra « studio » : gros plan sur la pièce, puis vue d'ensemble.
// Vitrine (couverture) : le robot fini sur son podium, labyrinthe pas encore construit ; en passant à
// l'assemblage, ses composants se retirent et il ne reste que le circuit imprimé.

import * as THREE from 'three';
import { PART_KEYS, PART_INFO, partIndex, partTargets, type BuildPlan, type PartKey } from '../core/bom.ts';
import type { Pose } from '../core/nav.ts';
import type { Robot } from './robot.ts';
import type { Timing } from './timing.ts';
import type { World } from './world.ts';

const N = PART_KEYS.length;
const I_FLOOR = partIndex('floor');
const I_POSTS = partIndex('posts');
const I_WALLS = partIndex('walls');
const I_PAINT = partIndex('paint');
const I_START = partIndex('startGate');
const I_FINISH = partIndex('finishGate');
const I_CHRONO = partIndex('chrono');

/** Durée d'apparition (s) d'une pièce. */
function durationOf(i: number): number {
  if (i === I_FLOOR) return 2.2;
  if (i === I_POSTS) return 2.4;
  if (i === I_WALLS) return 3.6;
  if (i === I_PAINT) return 3.0;
  if (i === I_START || i === I_FINISH || i === I_CHRONO) return 1.6;
  return 1.3;
}

/** Point de vue par pièce du robot : azimut (° depuis l'avant), élévation (°), distance. */
const VIEWS: Partial<Record<PartKey, [number, number, number]>> = {
  chassis: [35, 50, 4.8], mcu: [18, 64, 3.2], crystal: [32, 60, 3.1], driver: [-20, 64, 3.2], imu: [-34, 60, 3.0],
  regulator: [42, 58, 3.2], resistors: [10, 60, 3.6], capacitors: [-12, 60, 3.6], transistors: [0, 52, 3.4],
  connectors: [62, 50, 3.6], switches: [140, 52, 3.6], leds: [172, 58, 3.4], buzzer: [72, 55, 3.4],
  motors: [96, 22, 3.6], wheels: [80, 15, 3.8], irEmitters: [22, 26, 3.4], irReceivers: [-26, 26, 3.4], battery: [160, 42, 3.8],
};

export class Assembly {
  readonly plan: BuildPlan;
  readonly progress = new Float32Array(N);
  private target = new Float32Array(N);
  private highlight = new Float32Array(N);
  private hiTarget = new Float32Array(N);
  private robot: Robot;
  private world: World;
  private timing: Timing | null;
  readonly podium = new THREE.Group();
  private ringMat: THREE.MeshBasicMaterial;
  private disposables: Array<{ dispose(): void }> = [];
  /** Étape courante (-1 = hors assemblage : tout est posé). */
  step = -1;
  private stepT = 0;
  /** true tant qu'une pièce bouge (ombres et rendu à rafraîchir). */
  animating = false;
  private v = new THREE.Vector3();

  constructor(plan: BuildPlan, robot: Robot, world: World, timing: Timing | null, scene: THREE.Object3D) {
    this.plan = plan;
    this.robot = robot;
    this.world = world;
    this.timing = timing;
    this.progress.fill(1);
    this.target.fill(1);
    // podium du « studio » (le robot y est assemblé avant que le sol n'existe)
    const discGeo = new THREE.CylinderGeometry(2.45, 2.6, 0.06, 72);
    const discMat = new THREE.MeshStandardMaterial({ color: 0x0c1015, roughness: 0.32, metalness: 0.65 });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.y = -0.036;
    disc.receiveShadow = true;
    const ringGeo = new THREE.RingGeometry(2.42, 2.5, 96);
    ringGeo.rotateX(-Math.PI / 2);
    this.ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.85, 1.0).multiplyScalar(1.15), transparent: true, opacity: 0.6 });
    const ring = new THREE.Mesh(ringGeo, this.ringMat);
    ring.position.y = -0.004;
    this.podium.add(disc, ring);
    this.podium.visible = false;
    scene.add(this.podium);
    this.disposables.push(discGeo, discMat, ringGeo, this.ringMat);
  }

  /** Nombre d'étapes (composants) ; l'écran du total est l'étape n. */
  get n(): number {
    return this.plan.steps.length;
  }

  /**
   * step : -1 hors assemblage (tout posé) ; 0..n-1 composant courant ; n = écran du total.
   * snap : placement immédiat (téléportation) — les pièces de l'étape courante rejouent leur arrivée.
   * showcase : vitrine de la couverture — robot complet, labyrinthe (cité dans la liste) pas encore construit.
   */
  update(dt: number, step: number, snap: boolean, time: number, pose: Pose, showcase = false): void {
    if (step !== this.step) {
      this.step = step;
      this.stepT = 0;
    } else this.stepT += dt;
    if (showcase) {
      for (let i = 0; i < N; i++) this.target[i] = PART_INFO[PART_KEYS[i]].cat === 'robot' || this.plan.firstStep[i] < 0 ? 1 : 0;
    } else if (step < 0) this.target.fill(1);
    else partTargets(this.plan, step, this.target);
    if (snap) {
      if (showcase) this.progress.set(this.target);
      else if (step < 0) this.progress.fill(1);
      else partTargets(this.plan, step - 1, this.progress);
    }
    let moving = false;
    for (let i = 0; i < N; i++) {
      const tg = this.target[i];
      const p = this.progress[i];
      if (p === tg) continue;
      const rate = dt / durationOf(i) * (tg < p ? 2.2 : 1);
      this.progress[i] = tg > p ? Math.min(tg, p + rate) : Math.max(tg, p - rate);
      moving = true;
    }
    // mise en avant douce des pièces du composant courant (une fois posées)
    this.hiTarget.fill(0);
    if (!showcase && step >= 0 && step < this.n) {
      for (const k of this.plan.steps[step].line.parts) {
        const i = partIndex(k);
        if (this.progress[i] >= 1) this.hiTarget[i] = 0.16 + 0.1 * Math.sin(time * 3.2);
      }
    }
    for (let i = 0; i < N; i++) this.highlight[i] += (this.hiTarget[i] - this.highlight[i]) * Math.min(1, dt * 5);
    this.animating = moving;
    const building = step >= 0 || showcase;
    this.robot.setAssembly(building ? this.progress : null, building ? this.highlight : null);
    const fl = this.progress[I_FLOOR];
    const walls = this.progress[I_WALLS];
    const grid = building ? Math.min(1, fl * 2) * (1 - walls) : 0;
    this.world.setBuild(fl, this.progress[I_POSTS], walls, this.progress[I_PAINT], grid);
    const pg = this.progress;
    const hl = this.highlight;
    this.timing?.setBuild(pg[I_START], pg[I_FINISH], pg[I_CHRONO], hl[I_START], hl[I_FINISH], hl[I_CHRONO], pg[I_POSTS], fl);
    this.podium.visible = building && fl < 1;
    this.podium.position.set(pose.x, 0, pose.z);
    this.ringMat.opacity = 0.42 + 0.18 * Math.sin(time * 2.1);
  }

  /** Démonstration pendant l'étape du chronomètre : il compte dès qu'il est posé (s), 0 sinon. */
  chronoDemo(): number {
    if (!this.currentParts().includes('chrono')) return 0;
    return Math.max(0, this.stepT - durationOf(I_CHRONO) - 0.3);
  }

  /** Test d'une barrière pendant son étape : le faisceau est coupé brièvement une fois posé (0..1). */
  gateDemo(part: 'startGate' | 'finishGate'): number {
    if (!this.currentParts().includes(part)) return 0;
    const t = this.stepT - durationOf(partIndex(part)) - 0.4;
    return t > 0 && t < 0.9 ? Math.sin((t / 0.9) * Math.PI) : 0;
  }

  /** Vitrine de la couverture : orbite lente autour du robot fini ; retourne le champ (°). */
  showcasePose(t: number, pose: Pose, outPos: THREE.Vector3, outLook: THREE.Vector3): number {
    const az = THREE.MathUtils.degToRad(-35 + t * 9) + pose.h;
    const el = THREE.MathUtils.degToRad(25);
    const d = 5.1;
    outLook.set(pose.x, 0.36, pose.z);
    outPos.set(outLook.x + Math.sin(az) * Math.cos(el) * d, outLook.y + Math.sin(el) * d, outLook.z + Math.cos(az) * Math.cos(el) * d);
    return 34;
  }

  /** Pièces du composant courant (pour la ligne de rappel). */
  currentParts(): readonly PartKey[] {
    return this.step >= 0 && this.step < this.n ? this.plan.steps[this.step].line.parts : [];
  }

  isRobotPart(k: PartKey): boolean {
    return PART_INFO[k].cat === 'robot';
  }

  /** Le composant courant concerne-t-il le labyrinthe ? */
  currentIsMaze(): boolean {
    if (this.step < 0) return false;
    if (this.step >= this.n) return true;
    const l = this.plan.steps[this.step].line;
    return l.cat === 'maze';
  }

  /** Centre monde d'une pièce du robot (pose du robot donnée). */
  partWorld(k: PartKey, pose: Pose, out: THREE.Vector3): THREE.Vector3 {
    this.robot.partCenter(partIndex(k), out);
    const c = Math.cos(pose.h);
    const s = Math.sin(pose.h);
    const x = out.x * c + out.z * s;
    const z = -out.x * s + out.z * c;
    return out.set(pose.x + x, out.y, pose.z + z);
  }

  /** Pose caméra de l'étape courante ; retourne le champ (°). */
  cameraPose(time: number, pose: Pose, start: { x: number; z: number }, outPos: THREE.Vector3, outLook: THREE.Vector3): number {
    const step = this.step;
    if (step >= this.n) {
      // total : survol lent du projet complet
      const a = 0.9 + time * 0.045;
      outPos.set(Math.cos(a) * 34, 50, Math.sin(a) * 34);
      outLook.set(0, 0, 0);
      return 46;
    }
    const line = this.plan.steps[Math.max(0, step)]?.line;
    const part = line?.parts[0];
    const maze = line ? line.cat === 'maze' : false;
    if (this.timing && (part === 'startGate' || part === 'finishGate' || part === 'chrono')) {
      return this.timing.viewOf(part, time, outPos, outLook);
    }
    if (maze) {
      // vue depuis le coin de départ, vers le centre ; plus proche pour le sol
      const len = Math.hypot(start.x, start.z) || 1;
      const dx = -start.x / len;
      const dz = -start.z / len;
      const sway = Math.sin(time * 0.22) * 3;
      if (part === 'floor') {
        outPos.set(start.x - dx * 9 - dz * sway, 13, start.z - dz * 9 + dx * sway);
        outLook.set(start.x + dx * 7, 0, start.z + dz * 7);
        return 50;
      }
      outPos.set(start.x - dx * 17 - dz * sway, 34, start.z - dz * 17 + dx * sway);
      outLook.set(start.x + dx * 21, 0, start.z + dz * 21);
      return 52;
    }
    const view = VIEWS[part ?? 'chassis'] ?? VIEWS.chassis as [number, number, number];
    const drift = this.stepT * 3.5 + Math.sin(time * 0.3) * 4;
    const az = THREE.MathUtils.degToRad(view[0] + drift) + pose.h;
    const el = THREE.MathUtils.degToRad(view[1]);
    const look = part && PART_INFO[part].cat === 'robot' ? this.partWorld(part, pose, this.v) : this.v.set(pose.x, 0.45, pose.z);
    outLook.set(pose.x + (look.x - pose.x) * 0.55, 0.3 + look.y * 0.5, pose.z + (look.z - pose.z) * 0.55);
    const d = view[2];
    outPos.set(outLook.x + Math.sin(az) * Math.cos(el) * d, outLook.y + Math.sin(el) * d, outLook.z + Math.cos(az) * Math.cos(el) * d);
    return 38;
  }

  dispose(): void {
    this.podium.removeFromParent();
    for (const d of this.disposables) d.dispose();
    this.robot.setAssembly(null, null);
    this.world.setBuild(1, 1, 1, 1, 0);
    this.timing?.setBuild(1, 1, 1, 0, 0, 0, 1, 1);
  }
}
