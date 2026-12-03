// Textures 100 % procédurales : bruits périodiques générés sur GPU (rendu dans des render targets),
// rayures / atlas de décals / textures « macro » dessinés au canvas. Aucun fichier externe.

import * as THREE from 'three';
import { hash32, mulberry32 } from '../core/maze.ts';

const FS_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

export const NOISE_GLSL = /* glsl */ `
uniform float uSeed;
vec2 hash22(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))) + uSeed * vec2(0.731, 1.379);
  return fract(sin(p) * 43758.5453) * 2.0 - 1.0;
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031 + uSeed * 0.0137);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
// Bruit de gradient périodique (période entière par axe) : textures raccordables.
float gnoise(vec2 p, vec2 per) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 a = mod(i, per);
  vec2 b = mod(i + vec2(1.0, 0.0), per);
  vec2 c = mod(i + vec2(0.0, 1.0), per);
  vec2 d = mod(i + vec2(1.0, 1.0), per);
  float va = dot(hash22(a), f);
  float vb = dot(hash22(b), f - vec2(1.0, 0.0));
  float vc = dot(hash22(c), f - vec2(0.0, 1.0));
  float vd = dot(hash22(d), f - vec2(1.0, 1.0));
  return mix(mix(va, vb, u.x), mix(vc, vd, u.x), u.y) * 1.4;
}
float fbm(vec2 p, vec2 per, int oct) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 8; i++) {
    if (i >= oct) break;
    s += a * gnoise(p, per);
    p *= 2.0;
    per *= 2.0;
    a *= 0.5;
  }
  return s;
}
// Cellulaire périodique (taches, mouchetures)
float worley(vec2 p, vec2 per) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float d = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 cell = mod(i + o, per);
      vec2 r = o + 0.5 + 0.45 * hash22(cell) - f;
      d = min(d, dot(r, r));
    }
  }
  return sqrt(d);
}
`;

const WALL_DETAIL_FRAG = /* glsl */ `
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec2 uv = vUv;
  float peel = fbm(uv * 40.0, vec2(40.0), 3) * 0.5 + 0.5;
  float warp = fbm(uv * vec2(3.0, 5.0), vec2(3.0, 5.0), 4);
  float grain = sin((uv.y * 26.0 + warp * 2.6) * 6.2831853) * 0.5 + 0.5;
  grain = pow(grain, 2.5);
  float fiber = fbm(uv * vec2(6.0, 140.0), vec2(6.0, 140.0), 2) * 0.5 + 0.5;
  float rv = fbm(uv * 5.0, vec2(5.0), 5) * 0.5 + 0.5;
  float speck = smoothstep(0.035, 0.0, worley(uv * 96.0, vec2(96.0))) * step(0.7, hash12(floor(uv * 96.0)));
  gl_FragColor = vec4(peel, clamp(grain * 0.65 + fiber * 0.35, 0.0, 1.0), rv, speck);
}
`;

const NOISE_FRAG = /* glsl */ `
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec2 uv = vUv;
  float a = fbm(uv * 4.0, vec2(4.0), 6) * 0.5 + 0.5;
  float b = fbm((uv + 0.37) * 8.0, vec2(8.0), 5) * 0.5 + 0.5;
  float c = 1.0 - smoothstep(0.05, 0.55, worley(uv * 12.0, vec2(12.0)));
  float d = fbm((uv + 0.71) * 16.0, vec2(16.0), 4) * 0.5 + 0.5;
  gl_FragColor = vec4(a, b, c, d);
}
`;

const FLOOR_DETAIL_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tScratch;
${NOISE_GLSL}
void main() {
  vec2 uv = vUv;
  float grain = fbm(uv * 64.0, vec2(64.0), 3) * 0.5 + 0.5;
  float fib = fbm(uv * vec2(24.0, 4.0), vec2(24.0, 4.0), 3) * 0.5 + 0.5;
  float scratch = texture2D(tScratch, uv).r;
  float dust = smoothstep(0.06, 0.0, worley(uv * 160.0, vec2(160.0))) * step(0.55, hash12(floor(uv * 160.0)));
  float rough = fbm(uv * 6.0, vec2(6.0), 5) * 0.5 + 0.5;
  gl_FragColor = vec4(mix(grain, fib, 0.35), scratch, dust, rough);
}
`;

const NORMAL_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tHeight;
uniform vec4 uWeights;
uniform float uStrength;
uniform vec2 uTexel;
float H(vec2 uv) { return dot(texture2D(tHeight, uv), uWeights); }
void main() {
  float hl = H(vUv - vec2(uTexel.x, 0.0));
  float hr = H(vUv + vec2(uTexel.x, 0.0));
  float hd = H(vUv - vec2(0.0, uTexel.y));
  float hu = H(vUv + vec2(0.0, uTexel.y));
  vec3 n = normalize(vec3((hl - hr) * uStrength, (hd - hu) * uStrength, 1.0));
  gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
}
`;

interface GpuJob {
  rt: THREE.WebGLRenderTarget;
  run: () => void;
}

/** Fabrique de textures GPU (rendu plein écran dans des render targets) ; régénérable après perte de contexte. */
export class TextureKit {
  readonly renderer: THREE.WebGLRenderer;
  private quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private scene = new THREE.Scene();
  private cam = new THREE.Camera();
  private jobs: GpuJob[] = [];
  private canvasTextures: THREE.Texture[] = [];
  readonly anisotropy: number;

  wallDetail!: THREE.Texture;
  wallNormal!: THREE.Texture;
  noise!: THREE.Texture;
  floorDetail!: THREE.Texture;
  floorNormal!: THREE.Texture;
  decalAtlas!: THREE.CanvasTexture;
  sprite!: THREE.CanvasTexture;
  generationMs = 0;
  bytes = 0;

  readonly seed: number;

  constructor(renderer: THREE.WebGLRenderer, seed: number) {
    this.seed = seed;
    this.renderer = renderer;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: 'void main(){gl_FragColor=vec4(1.0);}' }));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  }

  private makeRT(size: number, mip = true): THREE.WebGLRenderTarget {
    const rt = new THREE.WebGLRenderTarget(size, size, {
      depthBuffer: false,
      generateMipmaps: mip,
      minFilter: mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      type: THREE.UnsignedByteType,
    });
    rt.texture.anisotropy = this.anisotropy;
    this.bytes += size * size * 4 * (mip ? 1.34 : 1);
    return rt;
  }

  private gpu(size: number, frag: string, uniforms: Record<string, THREE.IUniform>): THREE.Texture {
    const rt = this.makeRT(size);
    const mat = new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: frag, uniforms: { uSeed: { value: (this.seed % 9973) * 0.173 }, ...uniforms }, depthTest: false, depthWrite: false });
    const run = () => {
      this.quad.material = mat;
      const prev = this.renderer.getRenderTarget();
      this.renderer.setRenderTarget(rt);
      this.renderer.render(this.scene, this.cam);
      this.renderer.setRenderTarget(prev);
    };
    run();
    this.jobs.push({ rt, run });
    return rt.texture;
  }

  /** Normal map (espace tangent) à partir d'une hauteur pondérée par canaux. */
  normalFromHeight(src: THREE.Texture, size: number, weights: [number, number, number, number], strength: number): THREE.Texture {
    return this.gpu(size, NORMAL_FRAG, {
      tHeight: { value: src },
      uWeights: { value: new THREE.Vector4(...weights) },
      uStrength: { value: strength },
      uTexel: { value: new THREE.Vector2(1 / size, 1 / size) },
    });
  }

  canvasTexture(c: HTMLCanvasElement, opts: { repeat?: boolean; srgb?: boolean; mip?: boolean } = {}): THREE.CanvasTexture {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = opts.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.colorSpace = opts.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = this.anisotropy;
    t.generateMipmaps = opts.mip !== false;
    t.minFilter = opts.mip === false ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
    this.canvasTextures.push(t);
    this.bytes += c.width * c.height * 4 * (opts.mip === false ? 1 : 1.34);
    return t;
  }

  generate(): void {
    const t0 = performance.now();
    this.wallDetail = this.gpu(1024, WALL_DETAIL_FRAG, {});
    this.wallNormal = this.normalFromHeight(this.wallDetail, 1024, [0.3, 0.16, 0, 0.45], 1.3);
    this.noise = this.gpu(512, NOISE_FRAG, {});
    const scratch = this.canvasTexture(scratchCanvas(this.seed, 1024), { repeat: true });
    this.floorDetail = this.gpu(1024, FLOOR_DETAIL_FRAG, { tScratch: { value: scratch } });
    this.floorNormal = this.normalFromHeight(this.floorDetail, 1024, [0.35, -0.9, 0.5, 0], 3.0);
    this.decalAtlas = this.canvasTexture(decalAtlasCanvas(this.seed), { srgb: false });
    this.decalAtlas.wrapS = this.decalAtlas.wrapT = THREE.ClampToEdgeWrapping;
    this.sprite = this.canvasTexture(spriteCanvas(), { srgb: false, mip: true });
    // force l'upload des textures canvas pour mesurer le coût réel
    this.renderer.initTexture(this.decalAtlas);
    this.renderer.initTexture(this.sprite);
    this.generationMs = performance.now() - t0;
  }

  /** Après une perte de contexte WebGL : les render targets ont perdu leur contenu. */
  regenerate(): void {
    for (const j of this.jobs) j.run();
    for (const t of this.canvasTextures) t.needsUpdate = true;
  }

  dispose(): void {
    for (const j of this.jobs) j.rt.dispose();
    for (const t of this.canvasTextures) t.dispose();
    this.jobs = [];
    this.canvasTextures = [];
    this.quad.geometry.dispose();
    this.quad.material.dispose();
  }
}

// ---------------------------------------------------------------------------
// Canvas procéduraux
// ---------------------------------------------------------------------------

export function makeCanvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  return { c, g };
}

/** Micro-rayures raccordables (blanc sur noir). */
function scratchCanvas(seed: number, size: number): HTMLCanvasElement {
  const { c, g } = makeCanvas(size, size);
  const rnd = mulberry32(hash32(seed, 0x5c7a));
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  g.lineCap = 'round';
  for (let i = 0; i < 1400; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const ang = rnd() < 0.55 ? (rnd() - 0.5) * 0.6 + (rnd() < 0.5 ? 0 : Math.PI / 2) : rnd() * Math.PI;
    const len = 6 + Math.pow(rnd(), 2.2) * 150;
    const a = 0.05 + Math.pow(rnd(), 2) * 0.55;
    g.strokeStyle = `rgba(255,255,255,${a})`;
    g.lineWidth = 0.4 + rnd() * 1.3;
    const bend = (rnd() - 0.5) * len * 0.15;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const bx = x + ox * size;
        const by = y + oy * size;
        if (bx + len < 0 || bx - len > size || by + len < 0 || by - len > size) continue;
        g.beginPath();
        g.moveTo(bx, by);
        g.quadraticCurveTo(bx + Math.cos(ang) * len * 0.5 - Math.sin(ang) * bend, by + Math.sin(ang) * len * 0.5 + Math.cos(ang) * bend, bx + Math.cos(ang) * len, by + Math.sin(ang) * len);
        g.stroke();
      }
    }
  }
  return c;
}

function spriteCanvas(): HTMLCanvasElement {
  const { c, g } = makeCanvas(128, 128);
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return c;
}

export const DECAL_VARIANTS = 16;
export const DECAL_GRID = 4;
/** Variantes : rugosité appliquée par le décal (0 = brillant, 1 = mat). */
export const DECAL_ROUGHNESS = [0.75, 0.85, 0.45, 0.5, 0.6, 0.95, 0.8, 0.35, 0.7, 0.9, 0.4, 0.75, 0.45, 0.8, 0.3, 0.6];
export const DECAL_NAMES = ['rayures', 'impact', 'trace de pneu courbe', 'frottement', 'tache annulaire', 'poussière', 'fissures de peinture', 'empreinte', 'crayon', 'éclat de peinture', 'résidu d\'adhésif', 'salissure', 'trace de pneu droite', 'éraflures', 'gouttes séchées', 'points de marqueur'];

/** Atlas 4×4 de 16 décals (luminance blanche + alpha) ; la couleur vient de l'instance. */
function decalAtlasCanvas(seed: number): HTMLCanvasElement {
  const S = 512;
  const { c, g } = makeCanvas(S * DECAL_GRID, S * DECAL_GRID);
  g.clearRect(0, 0, c.width, c.height);
  for (let v = 0; v < DECAL_VARIANTS; v++) {
    const rnd = mulberry32(hash32(seed, 0xdeca1, v));
    const ox = (v % DECAL_GRID) * S;
    const oy = Math.floor(v / DECAL_GRID) * S;
    g.save();
    g.beginPath();
    g.rect(ox + 4, oy + 4, S - 8, S - 8);
    g.clip();
    g.translate(ox + S / 2, oy + S / 2);
    drawDecal(g, v, S, rnd);
    g.restore();
  }
  return c;
}

function rgba(a: number, l = 255): string {
  return `rgba(${l},${l},${l},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

function blob(g: CanvasRenderingContext2D, rnd: () => number, r: number, n = 18, jag = 0.35): void {
  g.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (1 - jag / 2 + rnd() * jag);
    const x = Math.cos(a) * rr;
    const y = Math.sin(a) * rr;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
}

function drawDecal(g: CanvasRenderingContext2D, v: number, S: number, rnd: () => number): void {
  const R = S * 0.42;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  switch (v) {
    case 0: { // rayures fines
      for (let i = 0; i < 26; i++) {
        const y = (rnd() - 0.5) * R * 1.5;
        const x0 = -R + rnd() * R * 0.6;
        const x1 = R - rnd() * R * 0.6;
        g.strokeStyle = rgba(0.25 + rnd() * 0.6);
        g.lineWidth = 0.6 + rnd() * 2.2;
        g.beginPath();
        g.moveTo(x0, y);
        g.quadraticCurveTo(0, y + (rnd() - 0.5) * 30, x1, y + (rnd() - 0.5) * 40);
        g.stroke();
      }
      break;
    }
    case 1: { // impact
      const grd = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.35);
      grd.addColorStop(0, rgba(0.95));
      grd.addColorStop(1, rgba(0));
      g.fillStyle = grd;
      blob(g, rnd, R * 0.35, 22, 0.5);
      g.fill();
      for (let i = 0; i < 14; i++) {
        const a = rnd() * Math.PI * 2;
        let x = Math.cos(a) * R * 0.12;
        let y = Math.sin(a) * R * 0.12;
        g.strokeStyle = rgba(0.4 + rnd() * 0.4);
        g.lineWidth = 1 + rnd() * 2;
        g.beginPath();
        g.moveTo(x, y);
        const steps = 3 + Math.floor(rnd() * 4);
        for (let k = 0; k < steps; k++) {
          const aa = a + (rnd() - 0.5) * 0.7;
          x += Math.cos(aa) * R * 0.13;
          y += Math.sin(aa) * R * 0.13;
          g.lineTo(x, y);
        }
        g.stroke();
      }
      break;
    }
    case 2: { // trace de pneu courbe (deux bandes)
      for (const off of [-0.18, 0.18]) {
        for (let k = 0; k < 7; k++) {
          g.strokeStyle = rgba(0.1 + rnd() * 0.18);
          g.lineWidth = S * (0.05 + rnd() * 0.03);
          g.beginPath();
          g.arc(-R * 0.9, R * 0.9, R * (1.3 + off) + (rnd() - 0.5) * 10, -Math.PI / 2 + 0.05 + rnd() * 0.1, -0.05 - rnd() * 0.1);
          g.stroke();
        }
      }
      break;
    }
    case 3: { // frottement de caoutchouc
      for (let i = 0; i < 40; i++) {
        g.strokeStyle = rgba(0.08 + rnd() * 0.25);
        g.lineWidth = 2 + rnd() * 10;
        const y = (rnd() - 0.5) * R * 0.5;
        g.beginPath();
        g.moveTo(-R * (0.4 + rnd() * 0.5), y);
        g.lineTo(R * (0.4 + rnd() * 0.5), y + (rnd() - 0.5) * 18);
        g.stroke();
      }
      break;
    }
    case 4: { // tache annulaire
      for (let k = 0; k < 5; k++) {
        g.strokeStyle = rgba(0.15 + rnd() * 0.35);
        g.lineWidth = 3 + rnd() * 9;
        g.beginPath();
        g.ellipse((rnd() - 0.5) * 12, (rnd() - 0.5) * 12, R * (0.62 + rnd() * 0.08), R * (0.58 + rnd() * 0.08), rnd(), 0.2 + rnd(), Math.PI * 2 - rnd() * 0.6);
        g.stroke();
      }
      g.fillStyle = rgba(0.08);
      blob(g, rnd, R * 0.6, 30, 0.12);
      g.fill();
      break;
    }
    case 5: { // poussière
      for (let i = 0; i < 260; i++) {
        const a = rnd() * Math.PI * 2;
        const r = Math.pow(rnd(), 0.6) * R;
        const s = 1 + rnd() * 5;
        g.fillStyle = rgba(0.15 + rnd() * 0.45);
        g.beginPath();
        g.arc(Math.cos(a) * r, Math.sin(a) * r * 0.7, s, 0, Math.PI * 2);
        g.fill();
      }
      const grd = g.createRadialGradient(0, 0, 0, 0, 0, R);
      grd.addColorStop(0, rgba(0.35));
      grd.addColorStop(1, rgba(0));
      g.fillStyle = grd;
      g.fillRect(-R, -R, 2 * R, 2 * R);
      break;
    }
    case 6: { // fissures de peinture
      const walk = (x: number, y: number, a: number, depth: number) => {
        if (depth > 5) return;
        g.strokeStyle = rgba(0.55 - depth * 0.07);
        g.lineWidth = Math.max(0.6, 2.6 - depth * 0.4);
        g.beginPath();
        g.moveTo(x, y);
        let cx = x;
        let cy = y;
        const n = 3 + Math.floor(rnd() * 3);
        for (let k = 0; k < n; k++) {
          a += (rnd() - 0.5) * 0.9;
          cx += Math.cos(a) * 24;
          cy += Math.sin(a) * 24;
          g.lineTo(cx, cy);
        }
        g.stroke();
        if (rnd() < 0.75) walk(cx, cy, a + 0.7, depth + 1);
        if (rnd() < 0.6) walk(cx, cy, a - 0.7, depth + 1);
      };
      for (let i = 0; i < 3; i++) walk((rnd() - 0.5) * 60, (rnd() - 0.5) * 60, rnd() * Math.PI * 2, 0);
      break;
    }
    case 7: { // empreinte digitale
      g.save();
      g.scale(0.72, 1);
      for (let k = 0; k < 22; k++) {
        const r = 8 + k * 8.5;
        g.strokeStyle = rgba(0.12 + rnd() * 0.25 * (1 - k / 26));
        g.lineWidth = 2.2;
        g.beginPath();
        const start = rnd() * 0.6;
        g.ellipse((rnd() - 0.5) * 4, k * 1.5, r, r * 1.08, 0, Math.PI * (0.85 + start * 0.1), Math.PI * (2.15 - start * 0.2));
        g.stroke();
      }
      g.restore();
      break;
    }
    case 8: { // marques de crayon : repère de cellule, flèche, coches
      g.strokeStyle = rgba(0.6);
      g.fillStyle = rgba(0.6);
      g.lineWidth = 3;
      g.font = `italic 600 ${Math.round(S * 0.2)}px "Comic Sans MS", "Segoe Print", cursive`;
      const letters = 'ABCDEFGHIJKLMNOP';
      g.fillText(`${letters[Math.floor(rnd() * 16)]}${1 + Math.floor(rnd() * 16)}`, -R * 0.8, -R * 0.15);
      g.beginPath();
      g.moveTo(-R * 0.7, R * 0.25);
      g.lineTo(R * 0.6, R * 0.25 + (rnd() - 0.5) * 20);
      g.lineTo(R * 0.45, R * 0.12);
      g.moveTo(R * 0.6, R * 0.25);
      g.lineTo(R * 0.45, R * 0.38);
      g.stroke();
      for (let k = 0; k < 4; k++) {
        g.beginPath();
        g.moveTo(R * 0.2 + k * 18, -R * 0.6);
        g.lineTo(R * 0.24 + k * 18, -R * 0.35);
        g.stroke();
      }
      break;
    }
    case 9: { // éclat de peinture (bois apparent)
      g.fillStyle = rgba(0.95);
      blob(g, rnd, R * 0.55, 26, 0.7);
      g.fill();
      g.strokeStyle = rgba(0.5);
      g.lineWidth = 3;
      g.stroke();
      break;
    }
    case 10: { // résidu d'adhésif
      g.fillStyle = rgba(0.18);
      g.beginPath();
      const w = R * 1.4;
      const hh = R * 0.45;
      g.moveTo(-w / 2, -hh / 2);
      for (let x = -w / 2; x <= w / 2; x += 12) g.lineTo(x, -hh / 2 + (rnd() - 0.5) * 10);
      for (let y = -hh / 2; y <= hh / 2; y += 10) g.lineTo(w / 2 + (rnd() - 0.5) * 12, y);
      for (let x = w / 2; x >= -w / 2; x -= 12) g.lineTo(x, hh / 2 + (rnd() - 0.5) * 10);
      g.closePath();
      g.fill();
      for (let i = 0; i < 30; i++) {
        g.fillStyle = rgba(0.15 + rnd() * 0.3);
        g.fillRect((rnd() - 0.5) * w, (rnd() - 0.5) * hh, 3 + rnd() * 12, 2 + rnd() * 6);
      }
      break;
    }
    case 11: { // salissure (essuyage)
      for (let i = 0; i < 18; i++) {
        const grd = g.createLinearGradient(-R, 0, R, 0);
        grd.addColorStop(0, rgba(0));
        grd.addColorStop(0.3 + rnd() * 0.2, rgba(0.12 + rnd() * 0.15));
        grd.addColorStop(1, rgba(0));
        g.fillStyle = grd;
        g.fillRect(-R, (rnd() - 0.5) * R, 2 * R, 6 + rnd() * 28);
      }
      break;
    }
    case 12: { // trace de pneu droite
      for (const off of [-0.22, 0.22]) {
        for (let k = 0; k < 6; k++) {
          g.fillStyle = rgba(0.06 + rnd() * 0.14);
          g.fillRect(-R * (0.7 + rnd() * 0.3), off * R * 2 - 14 + (rnd() - 0.5) * 6, R * (1.4 + rnd() * 0.5), 26 + rnd() * 8);
        }
        for (let x = -R; x < R; x += 20) {
          g.fillStyle = rgba(0.1 + rnd() * 0.15);
          g.fillRect(x, off * R * 2 - 12, 8, 24);
        }
      }
      break;
    }
    case 13: { // éraflures éparses
      for (let i = 0; i < 40; i++) {
        g.strokeStyle = rgba(0.2 + rnd() * 0.5);
        g.lineWidth = 1 + rnd() * 3;
        const x = (rnd() - 0.5) * R * 1.8;
        const y = (rnd() - 0.5) * R * 1.8;
        const a = rnd() * Math.PI;
        const l = 4 + rnd() * 30;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
        g.stroke();
      }
      break;
    }
    case 14: { // gouttes séchées
      for (let i = 0; i < 16; i++) {
        const x = (rnd() - 0.5) * R * 1.6;
        const y = (rnd() - 0.5) * R * 1.6;
        const r = 6 + rnd() * 26;
        g.strokeStyle = rgba(0.25 + rnd() * 0.3);
        g.lineWidth = 1.5 + rnd() * 2.5;
        g.beginPath();
        g.ellipse(x, y, r, r * (0.8 + rnd() * 0.3), rnd() * 3, 0, Math.PI * 2);
        g.stroke();
        g.fillStyle = rgba(0.06);
        g.fill();
      }
      break;
    }
    default: { // points de marqueur
      for (let i = 0; i < 7; i++) {
        g.fillStyle = rgba(0.5 + rnd() * 0.4);
        g.beginPath();
        g.arc((rnd() - 0.5) * R * 1.4, (rnd() - 0.5) * R * 1.4, 4 + rnd() * 12, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }
  }
}
