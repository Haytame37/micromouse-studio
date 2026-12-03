// Effets : poussière (≤ 200), étincelles (≤ 30), confettis (≤ 300), tremblement caméra (≤ 80 ms).
// Pools préalloués, aucune allocation par frame, aléa déterministe (seed).

import * as THREE from 'three';
import { hash32, mulberry32 } from '../core/maze.ts';

const DUST = 200;
const SPARKS = 30;
const CONFETTI = 300;

const POINTS_VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
varying float vAlpha;
varying vec3 vColor;
uniform float uScale;
void main() {
  vAlpha = aAlpha;
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
}
`;
const POINTS_FRAG = /* glsl */ `
uniform sampler2D tSprite;
varying float vAlpha;
varying vec3 vColor;
void main() {
  float a = texture2D(tSprite, gl_PointCoord).a * vAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor, a);
}
`;

class PointPool {
  readonly points: THREE.Points;
  readonly pos: Float32Array;
  readonly vel: Float32Array;
  readonly life: Float32Array;
  readonly maxLife: Float32Array;
  readonly size: Float32Array;
  readonly alpha: Float32Array;
  readonly color: Float32Array;
  readonly mat: THREE.ShaderMaterial;
  private geo: THREE.BufferGeometry;
  private next = 0;
  active = 0;

  readonly n: number;

  constructor(n: number, sprite: THREE.Texture, additive: boolean) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.maxLife = new Float32Array(n);
    this.size = new Float32Array(n);
    this.alpha = new Float32Array(n);
    this.color = new Float32Array(n * 3);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tSprite: { value: sprite }, uScale: { value: 600 } },
      vertexShader: POINTS_VERT,
      fragmentShader: POINTS_FRAG,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
  }

  spawn(): number {
    const i = this.next;
    this.next = (this.next + 1) % this.n;
    return i;
  }

  flush(): void {
    for (const k of ['position', 'aSize', 'aAlpha', 'aColor']) (this.geo.getAttribute(k) as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

export class Fx {
  readonly group = new THREE.Group();
  private dust: PointPool;
  private sparks: PointPool;
  private confetti: THREE.InstancedMesh;
  private cPos = new Float32Array(CONFETTI * 3);
  private cVel = new Float32Array(CONFETTI * 3);
  private cRot = new Float32Array(CONFETTI * 3);
  private cSpin = new Float32Array(CONFETTI * 3);
  private cLife = new Float32Array(CONFETTI);
  private confettiActive = false;
  private rnd: () => number;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);
  private shakeT = 0;
  private shakeAmp = 0;
  readonly shake = new THREE.Vector3();
  private dustAcc = 0;

  constructor(seed: number, sprite: THREE.Texture) {
    this.rnd = mulberry32(hash32(seed, 0xf7));
    this.dust = new PointPool(DUST, sprite, false);
    this.sparks = new PointPool(SPARKS, sprite, true);
    const geo = new THREE.PlaneGeometry(0.16, 0.08);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide });
    this.confetti = new THREE.InstancedMesh(geo, mat, CONFETTI);
    this.confetti.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const c = new THREE.Color();
    for (let i = 0; i < CONFETTI; i++) {
      c.setHSL(this.rnd(), 0.85, 0.58);
      this.confetti.setColorAt(i, c);
      this.m.makeScale(0, 0, 0);
      this.confetti.setMatrixAt(i, this.m);
    }
    this.confetti.frustumCulled = false;
    this.confetti.visible = false;
    this.group.add(this.dust.points, this.sparks.points, this.confetti);
  }

  get counts(): { dust: number; sparks: number; confetti: number } {
    return { dust: DUST, sparks: SPARKS, confetti: CONFETTI };
  }

  setPointScale(px: number): void {
    this.dust.mat.uniforms.uScale.value = px;
    this.sparks.mat.uniforms.uScale.value = px;
  }

  /** Traînée de poussière derrière les roues (taux en particules/s). */
  emitDust(dt: number, rate: number, x: number, z: number, h: number): void {
    this.dustAcc += rate * dt;
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    while (this.dustAcc >= 1) {
      this.dustAcc -= 1;
      const i = this.dust.spawn();
      const side = this.rnd() < 0.5 ? -0.9 : 0.9;
      this.dust.pos[i * 3] = x - fx * 0.3 + fz * side + (this.rnd() - 0.5) * 0.15;
      this.dust.pos[i * 3 + 1] = 0.05;
      this.dust.pos[i * 3 + 2] = z - fz * 0.3 - fx * side + (this.rnd() - 0.5) * 0.15;
      this.dust.vel[i * 3] = -fx * (0.6 + this.rnd()) + (this.rnd() - 0.5) * 0.5;
      this.dust.vel[i * 3 + 1] = 0.25 + this.rnd() * 0.5;
      this.dust.vel[i * 3 + 2] = -fz * (0.6 + this.rnd()) + (this.rnd() - 0.5) * 0.5;
      this.dust.life[i] = 0;
      this.dust.maxLife[i] = 0.7 + this.rnd() * 0.8;
      this.dust.size[i] = 0.1 + this.rnd() * 0.14;
      const l = 0.32 + this.rnd() * 0.15;
      this.dust.color[i * 3] = l;
      this.dust.color[i * 3 + 1] = l * 0.97;
      this.dust.color[i * 3 + 2] = l * 0.92;
    }
  }

  /** Étincelles au point de contact + tremblement court. */
  hit(x: number, y: number, z: number, nx: number, nz: number): void {
    for (let k = 0; k < 20; k++) {
      const i = this.sparks.spawn();
      this.sparks.pos[i * 3] = x;
      this.sparks.pos[i * 3 + 1] = y;
      this.sparks.pos[i * 3 + 2] = z;
      const sp = 2 + this.rnd() * 4;
      this.sparks.vel[i * 3] = nx * sp * 0.6 + (this.rnd() - 0.5) * 3;
      this.sparks.vel[i * 3 + 1] = 1 + this.rnd() * 3;
      this.sparks.vel[i * 3 + 2] = nz * sp * 0.6 + (this.rnd() - 0.5) * 3;
      this.sparks.life[i] = 0;
      this.sparks.maxLife[i] = 0.25 + this.rnd() * 0.4;
      this.sparks.size[i] = 0.08 + this.rnd() * 0.08;
      this.sparks.color[i * 3] = 8;
      this.sparks.color[i * 3 + 1] = 3.2 + this.rnd() * 2;
      this.sparks.color[i * 3 + 2] = 0.8;
    }
    this.shakeT = 0.08;
    this.shakeAmp = 0.05;
  }

  /** Célébration : confettis et gerbe d'étincelles au centre. */
  celebrate(x: number, z: number): void {
    for (let i = 0; i < CONFETTI; i++) {
      const a = this.rnd() * Math.PI * 2;
      const r = this.rnd() * 1.2;
      this.cPos[i * 3] = x + Math.cos(a) * r;
      this.cPos[i * 3 + 1] = 0.6 + this.rnd() * 0.4;
      this.cPos[i * 3 + 2] = z + Math.sin(a) * r;
      const sp = 2.5 + this.rnd() * 5;
      this.cVel[i * 3] = Math.cos(a) * sp * 0.45;
      this.cVel[i * 3 + 1] = 5 + this.rnd() * 6;
      this.cVel[i * 3 + 2] = Math.sin(a) * sp * 0.45;
      this.cRot[i * 3] = this.rnd() * 6;
      this.cRot[i * 3 + 1] = this.rnd() * 6;
      this.cRot[i * 3 + 2] = this.rnd() * 6;
      this.cSpin[i * 3] = (this.rnd() - 0.5) * 14;
      this.cSpin[i * 3 + 1] = (this.rnd() - 0.5) * 14;
      this.cSpin[i * 3 + 2] = (this.rnd() - 0.5) * 14;
      this.cLife[i] = 0;
    }
    this.confettiActive = true;
    this.confetti.visible = true;
    for (let k = 0; k < 2; k++) this.hit(x, 0.5, z, 0, 0);
    this.shakeT = 0;
  }

  clearConfetti(): void {
    this.confettiActive = false;
    this.confetti.visible = false;
  }

  update(dt: number): void {
    // poussière
    const d = this.dust;
    for (let i = 0; i < d.n; i++) {
      if (d.life[i] >= d.maxLife[i]) {
        d.alpha[i] = 0;
        continue;
      }
      d.life[i] += dt;
      const t = d.life[i] / d.maxLife[i];
      d.vel[i * 3] *= 1 - 2.2 * dt;
      d.vel[i * 3 + 1] = d.vel[i * 3 + 1] * (1 - 1.5 * dt) - 0.15 * dt;
      d.vel[i * 3 + 2] *= 1 - 2.2 * dt;
      d.pos[i * 3] += d.vel[i * 3] * dt;
      d.pos[i * 3 + 1] = Math.max(0.02, d.pos[i * 3 + 1] + d.vel[i * 3 + 1] * dt);
      d.pos[i * 3 + 2] += d.vel[i * 3 + 2] * dt;
      d.alpha[i] = 0.2 * Math.sin(Math.PI * Math.min(1, t));
      d.size[i] += dt * 0.18;
    }
    d.flush();
    // étincelles (rebond sur le sol)
    const s = this.sparks;
    for (let i = 0; i < s.n; i++) {
      if (s.life[i] >= s.maxLife[i]) {
        s.alpha[i] = 0;
        continue;
      }
      s.life[i] += dt;
      s.vel[i * 3 + 1] -= 9.5 * dt;
      s.pos[i * 3] += s.vel[i * 3] * dt;
      s.pos[i * 3 + 1] += s.vel[i * 3 + 1] * dt;
      s.pos[i * 3 + 2] += s.vel[i * 3 + 2] * dt;
      if (s.pos[i * 3 + 1] < 0.02) {
        s.pos[i * 3 + 1] = 0.02;
        s.vel[i * 3 + 1] *= -0.35;
        s.vel[i * 3] *= 0.6;
        s.vel[i * 3 + 2] *= 0.6;
      }
      s.alpha[i] = 1 - s.life[i] / s.maxLife[i];
    }
    s.flush();
    // confettis
    if (this.confettiActive) {
      let alive = 0;
      for (let i = 0; i < CONFETTI; i++) {
        this.cLife[i] += dt;
        if (this.cLife[i] > 4.5) {
          this.m.makeScale(0, 0, 0);
          this.confetti.setMatrixAt(i, this.m);
          continue;
        }
        alive++;
        const o = i * 3;
        this.cVel[o + 1] -= 9.8 * dt;
        // frein aérodynamique : les confettis flottent
        const drag = this.cVel[o + 1] < 0 ? 4.5 : 0.6;
        this.cVel[o] *= 1 - 1.2 * dt;
        this.cVel[o + 2] *= 1 - 1.2 * dt;
        this.cVel[o + 1] *= 1 - drag * dt;
        this.cPos[o] += this.cVel[o] * dt + Math.sin(this.cLife[i] * 5 + i) * 0.01;
        this.cPos[o + 1] = Math.max(0.01, this.cPos[o + 1] + this.cVel[o + 1] * dt);
        this.cPos[o + 2] += this.cVel[o + 2] * dt;
        const onFloor = this.cPos[o + 1] <= 0.011;
        if (!onFloor) {
          this.cRot[o] += this.cSpin[o] * dt;
          this.cRot[o + 1] += this.cSpin[o + 1] * dt;
          this.cRot[o + 2] += this.cSpin[o + 2] * dt;
        } else this.cRot[o] = -Math.PI / 2;
        this.e.set(this.cRot[o], this.cRot[o + 1], this.cRot[o + 2]);
        this.q.setFromEuler(this.e);
        this.p.set(this.cPos[o], this.cPos[o + 1], this.cPos[o + 2]);
        this.m.compose(this.p, this.q, this.s);
        this.confetti.setMatrixAt(i, this.m);
      }
      this.confetti.instanceMatrix.needsUpdate = true;
      if (alive === 0) this.clearConfetti();
    }
    // tremblement (≤ 80 ms, faible amplitude)
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const a = this.shakeAmp * Math.max(0, this.shakeT / 0.08);
      this.shake.set((this.rnd() - 0.5) * a, (this.rnd() - 0.5) * a, (this.rnd() - 0.5) * a);
    } else this.shake.set(0, 0, 0);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.dust.dispose();
    this.sparks.dispose();
    this.confetti.geometry.dispose();
    (this.confetti.material as THREE.Material).dispose();
    this.confetti.dispose();
  }
}
