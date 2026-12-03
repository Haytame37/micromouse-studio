// Caméra : couverture (vue du dessus en rotation), cinématique d'immersion, poursuite, lecture
// (la slide occupe 80–85 % de la fenêtre quel que soit le ratio, sans traverser de mur), grue de fin,
// vue d'ensemble. Lissage par ressorts critiques, coupes nettes lors des téléportations.

import * as THREE from 'three';
import { HALF_MAZE } from './world.ts';

export type CamMode = 'cover' | 'intro' | 'chase' | 'reading' | 'outro' | 'overview';

export const BASE_FOV = 46;
const FILL = 0.825;

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export interface ReadingTarget {
  center: THREE.Vector3;
  normal: THREE.Vector3;
  /** taille (l, h) du panneau cadre compris */
  size: THREE.Vector2;
  /** recul maximal sans traverser de mur */
  maxDist: number;
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  // pose lissée
  private pos = new THREE.Vector3(0, 60, 40);
  private look = new THREE.Vector3();
  private fov = BASE_FOV;
  private velPos = new THREE.Vector3();
  private velLook = new THREE.Vector3();
  // cible courante
  private tPos = new THREE.Vector3();
  private tLook = new THREE.Vector3();
  // pose figée (début de cinématique / début de grue)
  private fromPos = new THREE.Vector3();
  private fromLook = new THREE.Vector3();
  private fromFov = BASE_FOV;
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private v3 = new THREE.Vector3();
  private shake = new THREE.Vector3();
  aspect = 16 / 9;
  /** boost de FOV (accélérations) */
  fovKick = 0;
  private snapNext = true;

  constructor() {
    this.camera = new THREE.PerspectiveCamera(BASE_FOV, 16 / 9, 0.1, 400);
  }

  cut(): void {
    this.snapNext = true;
  }

  /** Mémorise la pose actuelle comme point de départ d'une transition scriptée. */
  freeze(): void {
    this.fromPos.copy(this.pos);
    this.fromLook.copy(this.look);
    this.fromFov = this.fov;
  }

  coverPose(t: number, outPos: THREE.Vector3, outLook: THREE.Vector3): void {
    const a = t * 0.12 + 0.6;
    const R = 26;
    outPos.set(Math.cos(a) * R, 78, Math.sin(a) * R);
    outLook.set(0, 0, 0);
  }

  overviewPose(outPos: THREE.Vector3, outLook: THREE.Vector3): number {
    // labyrinthe entier dans le champ, légère inclinaison
    const halfV = THREE.MathUtils.degToRad(BASE_FOV / 2);
    const need = (HALF_MAZE + 4) / Math.tan(halfV) / Math.min(1, this.aspect);
    outPos.set(0, need * 0.96, need * 0.3);
    outLook.set(0, 0, 1.5);
    return BASE_FOV;
  }

  chasePose(x: number, z: number, h: number, wallH: number, outPos: THREE.Vector3, outLook: THREE.Vector3): void {
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    outPos.set(x - fx * 3.6, wallH + 4.2, z - fz * 3.6);
    outLook.set(x + fx * 2.4, 0.2, z + fz * 2.4);
  }

  /** Pose de lecture : panneau centré, occupant ~82 % de la fenêtre, recul borné (fov ajusté si besoin). */
  readingPose(r: ReadingTarget, outPos: THREE.Vector3, outLook: THREE.Vector3): number {
    const fovRad = THREE.MathUtils.degToRad(BASE_FOV);
    const tanH = Math.tan(fovRad / 2);
    const dH = r.size.y / (2 * FILL * tanH);
    const dW = r.size.x / (2 * FILL * tanH * this.aspect);
    let d = Math.max(dH, dW);
    let fov = BASE_FOV;
    if (d > r.maxDist) {
      d = r.maxDist;
      const needTan = Math.max(r.size.y / (2 * FILL * d), r.size.x / (2 * FILL * d * this.aspect));
      fov = THREE.MathUtils.radToDeg(2 * Math.atan(needTan));
    }
    outPos.copy(r.center).addScaledVector(r.normal, d);
    outLook.copy(r.center);
    return fov;
  }

  /**
   * Avance la caméra vers la cible du mode. `stiff` = raideur du ressort (plus grand = plus rapide).
   * Pour 'intro' et 'outro', la pose est interpolée de manière scriptée (u = 0..1).
   */
  update(dt: number, mode: CamMode, u: number, targetPos: THREE.Vector3, targetLook: THREE.Vector3, targetFov: number, stiff: number): void {
    if (mode === 'intro' || mode === 'outro') {
      // trajectoire courbe (Bézier cubique), ease in-out
      const e = easeInOutCubic(u);
      const p0 = this.fromPos;
      const p3 = targetPos;
      const p1 = this.v1.copy(p0).lerp(p3, 0.25);
      p1.y = Math.max(p0.y, p3.y) * (mode === 'intro' ? 0.9 : 1.15) + 6;
      const p2 = this.v2.copy(p3).lerp(p0, 0.2);
      p2.y = p3.y + (mode === 'intro' ? 9 : 14);
      const a = 1 - e;
      this.pos.set(
        a * a * a * p0.x + 3 * a * a * e * p1.x + 3 * a * e * e * p2.x + e * e * e * p3.x,
        a * a * a * p0.y + 3 * a * a * e * p1.y + 3 * a * e * e * p2.y + e * e * e * p3.y,
        a * a * a * p0.z + 3 * a * a * e * p1.z + 3 * a * e * e * p2.z + e * e * e * p3.z,
      );
      const el = smoothstep(0.05, 0.95, u);
      this.look.copy(this.fromLook).lerp(targetLook, el);
      this.fov = this.fromFov + (targetFov - this.fromFov) * el;
      this.velPos.set(0, 0, 0);
      this.velLook.set(0, 0, 0);
    } else if (this.snapNext) {
      this.pos.copy(targetPos);
      this.look.copy(targetLook);
      this.fov = targetFov;
      this.velPos.set(0, 0, 0);
      this.velLook.set(0, 0, 0);
      this.snapNext = false;
    } else {
      // ressort critique (indépendant du pas de temps tant que dt est petit)
      const k = stiff * stiff;
      const c = 2 * stiff;
      const step = Math.min(dt, 1 / 30);
      this.v3.copy(targetPos).sub(this.pos).multiplyScalar(k).addScaledVector(this.velPos, -c);
      this.velPos.addScaledVector(this.v3, step);
      this.pos.addScaledVector(this.velPos, step);
      this.v3.copy(targetLook).sub(this.look).multiplyScalar(k).addScaledVector(this.velLook, -c);
      this.velLook.addScaledVector(this.v3, step);
      this.look.addScaledVector(this.velLook, step);
      this.fov += (targetFov - this.fov) * (1 - Math.exp(-stiff * 0.8 * step));
    }
    this.tPos.copy(targetPos);
    this.tLook.copy(targetLook);
    const cam = this.camera;
    cam.position.copy(this.pos).add(this.shake);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.look);
    const fov = this.fov + this.fovKick;
    if (Math.abs(cam.fov - fov) > 1e-4 || cam.aspect !== this.aspect) {
      cam.fov = fov;
      cam.aspect = this.aspect;
      cam.updateProjectionMatrix();
    }
  }

  setShake(x: number, y: number, z: number): void {
    this.shake.set(x, y, z);
  }

  get position(): THREE.Vector3 {
    return this.pos;
  }
}
