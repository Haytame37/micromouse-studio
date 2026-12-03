// Panneaux de projection : un panneau mural (déplacé d'arrêt en arrêt) + le grand panneau de clôture.
// Les slides sont rendues dans une passe finale SANS tone mapping ni bloom (texte net, couleurs exactes),
// avec un test de profondeur manuel contre la profondeur de la scène 3D.

import * as THREE from 'three';
import type { PresentationPlan, SlideAnim, WallLayout } from '../core/project.ts';
import type { RevealBlock } from '../core/reveal.ts';
import { WALL_FACE, cellX, cellZ, dirX, dirZ, type NavPlan, type PanelView } from '../core/nav.ts';
import { dirBetween } from '../core/maze.ts';
import { library, decodeBitmap, placeholderCanvas } from '../storage/assets.ts';
import { GOAL_PANEL_W, PANEL_BOTTOM, PANEL_W } from './world.ts';
import { makeCanvas } from './textures.ts';

const SLIDE_VERT = /* glsl */ `
varying vec2 vUv;
varying float vViewZ;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewZ = mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

/** Codes shader des animations d'apparition / de transition. */
export const ANIM_CODE: Record<SlideAnim, number> = { projector: 0, tiles: 1, zoom: 2, fade: 3, none: 4 };
export const MAX_BLOCKS = 8;

const SLIDE_FRAG = /* glsl */ `
#include <packing>
uniform sampler2D tA;
uniform sampler2D tB;
uniform vec4 uvA;
uniform vec4 uvB;
uniform float uMix;
uniform float uReveal;
uniform float uAnim;
uniform float uMixAnim;
uniform vec2 uPanelSize;
uniform float uOpacity;
uniform vec3 uBg;
uniform float uTexAlpha;
uniform sampler2D tDepth;
uniform float uUseDepth;
uniform vec2 uDepthScale;
uniform float uNear;
uniform float uFar;
uniform float uDim;
uniform float uBorder;
uniform vec2 uTileSize;
uniform vec4 uBlocks[${MAX_BLOCKS}];
uniform float uBlockN;
uniform float uBlockStep;
varying vec2 vUv;
varying float vViewZ;
const vec3 GLOW = vec3(0.55, 0.85, 1.0);
float hash12(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 fitUv(vec4 tr, vec2 p) { return (p - 0.5) * tr.xy + 0.5 + tr.zw; }
vec4 sampleFit(sampler2D t, vec2 uv) {
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(uBg, 1.0);
  return texture(t, uv, -0.4);
}
// Motif d'apparition : x = visibilité (0..1), y = lueur du front.
vec2 pattern(float kind, float p, vec2 uv) {
  if (p >= 1.0) return vec2(1.0, 0.0);
  if (kind < 0.5) {
    // projection : balayage laser de gauche à droite
    float edge = p * 1.3 - 0.15;
    return vec2(smoothstep(edge + 0.001, edge - 0.12, uv.x), exp(-pow((uv.x - edge) * 16.0, 2.0)));
  } else if (kind < 1.5) {
    // tuiles : chaque carreau grandit depuis son centre, en vague diagonale
    float gy = max(3.0, floor(12.0 * uPanelSize.y / max(0.001, uPanelSize.x) + 0.5));
    vec2 grid = vec2(12.0, gy);
    vec2 cell = floor(uv * grid);
    vec2 lc = abs(fract(uv * grid) - 0.5);
    float delay = (cell.x / grid.x + 1.0 - (cell.y + 1.0) / grid.y) * 0.21 + hash12(cell) * 0.18;
    float k = clamp((p - delay) / 0.4, 0.0, 1.0);
    k = 1.0 - (1.0 - k) * (1.0 - k) * (1.0 - k);
    float inside = step(max(lc.x, lc.y), 0.5 * k);
    return vec2(inside, inside * (1.0 - k) * 0.3);
  } else if (kind < 2.5) {
    // zoom : ouverture circulaire depuis le centre
    vec2 asp = vec2(uPanelSize.x / max(0.001, uPanelSize.y), 1.0);
    float r = length((uv - 0.5) * asp) / (length(asp) * 0.5);
    float e = p * 1.15;
    return vec2(smoothstep(e + 0.001, e - 0.08, r), exp(-pow((r - e) * 22.0, 2.0)));
  } else if (kind < 3.5) {
    return vec2(p * p * (3.0 - 2.0 * p), 0.0);
  }
  return vec2(1.0, 0.0);
}
// Révélation bloc par bloc : les blocs non encore révélés sont recouverts de la couleur du fond.
vec3 maskBlocks(vec3 c, vec2 tuv) {
  vec2 ip = vec2(tuv.x, 1.0 - tuv.y);
  for (int i = 0; i < ${MAX_BLOCKS}; i++) {
    if (float(i) >= uBlockN) break;
    vec4 r = uBlocks[i];
    if (ip.x < r.x || ip.x > r.z || ip.y < r.y || ip.y > r.w) continue;
    float f = clamp(uBlockStep - float(i), 0.0, 1.0);
    if (f >= 1.0) return c;
    float lx = (ip.x - r.x) / max(1e-4, r.z - r.x);
    float e = f * 1.25 - 0.12;
    float vis = smoothstep(e + 0.001, e - 0.12, lx);
    float band = exp(-pow((lx - e) * 32.0, 2.0)) * step(0.001, f);
    // fond reconstruit ligne par ligne : interpolation entre les bords gauche et droit du bloc (sans encre)
    vec3 bl = textureLod(tB, vec2(r.x + 0.003, tuv.y), 2.5).rgb;
    vec3 br = textureLod(tB, vec2(r.z - 0.003, tuv.y), 2.5).rgb;
    vec3 bg = mix(bl, br, smoothstep(0.0, 1.0, lx));
    return mix(bg, c, vis) + GLOW * band * 0.45;
  }
  return c;
}
void main() {
  if (uUseDepth > 0.5) {
    float d = texelFetch(tDepth, ivec2(gl_FragCoord.xy * uDepthScale), 0).x;
    float sceneZ = perspectiveDepthToViewZ(d, uNear, uFar);
    if (sceneZ > vViewZ + 0.02 + abs(vViewZ) * 0.004) discard;
  }
  // zoom doux : la slide entrante se pose en se resserrant légèrement
  vec2 pB = vUv;
  if (uMixAnim > 1.5 && uMixAnim < 2.5 && uMix < 1.0) pB = 0.5 + (pB - 0.5) * (1.0 - 0.05 * (1.0 - uMix));
  if (uAnim > 1.5 && uAnim < 2.5 && uReveal < 1.0) pB = 0.5 + (pB - 0.5) * (1.0 - 0.07 * (1.0 - uReveal));
  vec4 a = sampleFit(tA, fitUv(uvA, vUv));
  vec2 tb = fitUv(uvB, pB);
  vec4 b = sampleFit(tB, tb);
  if (uBlockN > 0.5) b.rgb = maskBlocks(b.rgb, tb);
  vec2 mx = pattern(uMixAnim, uMix, vUv);
  vec4 col = mix(a, b, mx.x);
  col.rgb += GLOW * mx.y * 0.6;
  vec2 rv = pattern(uAnim, uReveal, vUv);
  col.rgb += GLOW * rv.y * 0.7;
  col.rgb *= uDim;
  if (uBorder > 0.001) {
    float ed = min(min(vUv.x, 1.0 - vUv.x) * uTileSize.x, min(vUv.y, 1.0 - vUv.y) * uTileSize.y);
    float bd = (1.0 - smoothstep(0.022, 0.04, ed)) * uBorder;
    col.rgb = mix(col.rgb, vec3(0.37, 0.9, 1.0), bd);
  }
  float alpha = rv.x * uOpacity * mix(1.0, col.a, uTexAlpha);
  if (alpha <= 0.002) discard;
  gl_FragColor = vec4(col.rgb, alpha);
  #include <colorspace_fragment>
}
`;

const NO_RECTS = Array.from({ length: MAX_BLOCKS }, () => new THREE.Vector4());

export function makeSlideMaterial(depth: THREE.Texture | null): THREE.ShaderMaterial {
  const blank = new THREE.Texture();
  return new THREE.ShaderMaterial({
    uniforms: {
      tA: { value: blank }, tB: { value: blank }, uvA: { value: new THREE.Vector4(1, 1, 0, 0) }, uvB: { value: new THREE.Vector4(1, 1, 0, 0) },
      uMix: { value: 1 }, uReveal: { value: 1 }, uOpacity: { value: 1 }, uBg: { value: new THREE.Color(0x0c0e11) }, uTexAlpha: { value: 0 },
      tDepth: { value: depth }, uUseDepth: { value: depth ? 1 : 0 }, uDepthScale: { value: new THREE.Vector2(1, 1) }, uNear: { value: 0.1 }, uFar: { value: 400 },
      uDim: { value: 1 }, uBorder: { value: 0 }, uTileSize: { value: new THREE.Vector2(1, 1) },
      uAnim: { value: 0 }, uMixAnim: { value: 3 }, uPanelSize: { value: new THREE.Vector2(16, 9) },
      uBlocks: { value: NO_RECTS }, uBlockN: { value: 0 }, uBlockStep: { value: 0 },
    },
    vertexShader: SLIDE_VERT,
    fragmentShader: SLIDE_FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}

// ---------------------------------------------------------------------------
// Cache de textures : fenêtre glissante (précédente, courante, suivante) ; miniature en attendant.
// ---------------------------------------------------------------------------

interface Entry {
  tex: THREE.Texture;
  aspect: number;
  hd: boolean;
  thumb: THREE.Texture | null;
  alive: boolean;
}

export class SlideTextures {
  private entries = new Map<number, Entry>();
  private maxSize: number;
  bytes = 0;
  private loading: THREE.Texture;
  onLoaded: (() => void) | null = null;

  private plan: PresentationPlan;
  private anisotropy: number;

  constructor(renderer: THREE.WebGLRenderer, plan: PresentationPlan, anisotropy: number) {
    this.plan = plan;
    this.anisotropy = anisotropy;
    this.maxSize = Math.min(4096, renderer.capabilities.maxTextureSize);
    const { c, g } = makeCanvas(64, 36);
    g.fillStyle = '#15191e';
    g.fillRect(0, 0, 64, 36);
    this.loading = new THREE.CanvasTexture(c);
    this.loading.colorSpace = THREE.SRGBColorSpace;
  }

  get(i: number): Entry | null {
    if (i < 0 || i >= this.plan.slides.length) return null;
    let e = this.entries.get(i);
    if (!e) {
      const ref = this.plan.slides[i].ref;
      const a = library.get(ref.assetId);
      e = { tex: this.loading, aspect: a ? a.width / a.height : 16 / 9, hd: false, thumb: null, alive: true };
      this.entries.set(i, e);
      void this.load(i, e);
    }
    return e;
  }

  private configure(t: THREE.Texture, mip: boolean): void {
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = false;
    t.generateMipmaps = mip;
    t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = this.anisotropy;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  }

  private async load(i: number, e: Entry): Promise<void> {
    const ref = this.plan.slides[i].ref;
    const meta = library.get(ref.assetId);
    try {
      if (!meta) throw new Error('missing');
      // miniature immédiate (jamais d'écran vide)
      const tb = await library.thumbBlob(ref.assetId);
      if (tb && e.alive && !e.hd) {
        const bmp = await decodeBitmap(tb, 0, true);
        if (e.alive && !e.hd) {
          const t = new THREE.Texture(bmp);
          this.configure(t, false);
          t.needsUpdate = true;
          t.onUpdate = () => bmp.close();
          e.thumb = t;
          e.tex = t;
          this.onLoaded?.();
        } else bmp.close();
      }
      const blob = await library.blob(ref.assetId);
      if (!blob) throw new Error('missing');
      if (!e.alive) return;
      const bmp = await decodeBitmap(blob, this.maxSize, true);
      if (!e.alive) {
        bmp.close();
        return;
      }
      const t = new THREE.Texture(bmp);
      this.configure(t, true);
      t.needsUpdate = true;
      const bytes = bmp.width * bmp.height * 4 * 1.34;
      t.onUpdate = () => bmp.close();
      this.bytes += bytes;
      t.userData.bytes = bytes;
      e.aspect = meta.width / meta.height;
      e.tex = t;
      e.hd = true;
      if (e.thumb) {
        const th = e.thumb;
        e.thumb = null;
        // libère la miniature après l'upload HD (frame suivante)
        setTimeout(() => th.dispose(), 200);
      }
      this.onLoaded?.();
    } catch {
      if (!e.alive) return;
      const c = placeholderCanvas(ref.label || meta?.name || ref.assetId, 1920, 1080, meta ? 'Slide illisible' : 'Slide introuvable');
      const t = new THREE.CanvasTexture(c);
      this.configure(t, true);
      t.flipY = true;
      e.tex = t;
      e.aspect = 16 / 9;
      e.hd = true;
      this.onLoaded?.();
    }
  }

  /** Garde uniquement les slides demandées (fenêtre glissante) et libère les autres du GPU. */
  keep(indices: ReadonlySet<number>): void {
    for (const [i, e] of this.entries) {
      if (indices.has(i)) continue;
      e.alive = false;
      if (e.tex !== this.loading) {
        this.bytes -= (e.tex.userData.bytes as number | undefined) ?? 0;
        e.tex.dispose();
      }
      e.thumb?.dispose();
      this.entries.delete(i);
    }
    for (const i of indices) this.get(i);
  }

  /** Après perte de contexte : tout recharger. */
  reset(): void {
    this.keep(new Set());
    this.bytes = 0;
  }

  dispose(): void {
    this.reset();
    this.loading.dispose();
  }
}

/** Transformation d'UV « contenir / remplir » pour une image de ratio img sur un panneau de ratio pan. */
export function fitTransform(img: number, pan: number, fit: 'contain' | 'cover', out: THREE.Vector4): THREE.Vector4 {
  let sx = 1;
  let sy = 1;
  if (fit === 'contain') {
    if (img > pan) sy = img / pan;
    else sx = pan / img;
  } else if (img > pan) sx = pan / img;
  else sy = img / pan;
  return out.set(sx, sy, 0, 0);
}

// ---------------------------------------------------------------------------
// Panneaux
// ---------------------------------------------------------------------------

interface PanelObj {
  group: THREE.Group;
  frame: THREE.Mesh;
  frameMat: THREE.MeshStandardMaterial;
  slide: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  pills: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> | null;
  w: number;
  h: number;
}

export class PanelRig {
  readonly slideScene = new THREE.Scene();
  readonly glow: THREE.PointLight;
  readonly ratio: number;
  readonly textures: SlideTextures;
  private wall: PanelObj;
  private goal: PanelObj;
  private pillsCanvas: HTMLCanvasElement;
  private pillsTex: THREE.CanvasTexture;
  private pillsKey = '';
  private placedStop = -2;
  private disposables: Array<{ dispose(): void }> = [];
  private wantSet = new Set<number>();
  private tmpCol = new THREE.Color();
  /** centre et normale (vers le robot) du panneau visible */
  readonly center = new THREE.Vector3();
  readonly normal = new THREE.Vector3();
  readonly size = new THREE.Vector2();
  /** Zone mise en avant (slide courante, ou sa tuile en mosaïque) : sert au zoom plein écran. */
  readonly focusCenter = new THREE.Vector3();
  readonly focusSize = new THREE.Vector2();
  /** Disposition de plusieurs slides sur un même mur. */
  layout: WallLayout = 'sequence';
  private tiles: Array<THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>> = [];
  private tileGeo = new THREE.PlaneGeometry(1, 1);
  private depthTex: THREE.Texture | null = null;
  private layoutStop = -1;
  private layoutCount = 0;
  private tileLocal: number[] = [];
  private tileW = 1;
  private tileH = 1;

  readonly plan: PresentationPlan;
  readonly nav: NavPlan;
  /** Animation d'apparition de chaque slide (fixée par le moteur d'après les réglages). */
  animOf: (slide: number) => SlideAnim = () => 'projector';
  // révélation bloc par bloc de la slide courante
  private blockSlide = -1;
  private blockN = 0;
  private blockStep = 0;
  private blockRects = Array.from({ length: MAX_BLOCKS }, () => new THREE.Vector4());

  constructor(renderer: THREE.WebGLRenderer, plan: PresentationPlan, nav: NavPlan, scene: THREE.Object3D, depth: THREE.Texture | null, anisotropy: number) {
    this.plan = plan;
    this.nav = nav;
    this.depthTex = depth;
    this.disposables.push(this.tileGeo);
    this.ratio = Math.min(2.4, Math.max(1.0, plan.panelRatio));
    this.textures = new SlideTextures(renderer, plan, anisotropy);
    const pc = makeCanvas(512, 128);
    this.pillsCanvas = pc.c;
    this.pillsTex = new THREE.CanvasTexture(pc.c);
    this.pillsTex.colorSpace = THREE.SRGBColorSpace;
    this.pillsTex.generateMipmaps = false;
    this.pillsTex.minFilter = THREE.LinearFilter;
    this.pillsTex.anisotropy = anisotropy;
    this.disposables.push(this.pillsTex);
    this.wall = this.makePanel(PANEL_W, PANEL_W / this.ratio, depth, true, false);
    this.goal = this.makePanel(GOAL_PANEL_W, GOAL_PANEL_W / this.ratio, depth, false, true);
    scene.add(this.wall.group, this.goal.group);
    this.slideScene.add(this.wall.slide, this.goal.slide);
    if (this.wall.pills) this.slideScene.add(this.wall.pills);
    this.glow = new THREE.PointLight(0xffffff, 0, 7, 2);
    scene.add(this.glow);
    this.placeGoal();
  }

  private makePanel(w: number, h: number, depth: THREE.Texture | null, pills: boolean, legs: boolean): PanelObj {
    const group = new THREE.Group();
    const backMat = new THREE.MeshStandardMaterial({ color: 0x0a0c0f, roughness: 0.6, metalness: 0.2 });
    const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.03), backMat);
    back.position.z = 0.015;
    back.castShadow = false;
    back.receiveShadow = true;
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x0c1014, emissive: new THREE.Color(0x5fe6ff), emissiveIntensity: 1, roughness: 0.4 });
    const t = 0.045;
    const bars: THREE.BufferGeometry[] = [];
    for (const [bw, bh, bx, by] of [[w + 0.16 + t, t, 0, h / 2 + 0.08], [w + 0.16 + t, t, 0, -h / 2 - 0.08], [t, h + 0.16 + t, w / 2 + 0.08, 0], [t, h + 0.16 + t, -w / 2 - 0.08, 0]] as const) {
      const b = new THREE.BoxGeometry(bw, bh, 0.05);
      b.translate(bx, by, 0.03);
      bars.push(b);
    }
    const frameGeo = mergeBoxes(bars);
    const frame = new THREE.Mesh(frameGeo, frameMat);
    group.add(back, frame);
    if (legs) {
      const legMat = new THREE.MeshStandardMaterial({ color: 0x1b1f24, roughness: 0.45, metalness: 0.7 });
      const lh = PANEL_BOTTOM + h / 2;
      for (const sx of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, lh + 0.1, 0.14), legMat);
        leg.position.set(sx * (w / 2 + 0.05), -lh / 2 + 0.02, -0.05);
        leg.castShadow = true;
        group.add(leg);
        this.disposables.push(leg.geometry);
      }
      this.disposables.push(legMat);
    }
    const slide = new THREE.Mesh(new THREE.PlaneGeometry(w, h), makeSlideMaterial(depth));
    slide.frustumCulled = false;
    let pillsMesh: PanelObj['pills'] = null;
    if (pills) {
      const pm = makeSlideMaterial(depth);
      pm.uniforms.uTexAlpha.value = 1;
      pm.uniforms.tA.value = this.pillsTex;
      pm.uniforms.tB.value = this.pillsTex;
      pillsMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.18), pm);
      pillsMesh.frustumCulled = false;
      this.disposables.push(pillsMesh.geometry, pm);
    }
    this.disposables.push(back.geometry, backMat, frameGeo, frameMat, slide.geometry, slide.material);
    group.visible = false;
    return { group, frame, frameMat, slide, pills: pillsMesh, w, h };
  }

  /** Oriente un panneau : centre c, normale n (vers l'observateur). */
  private orient(p: PanelObj, cx: number, cy: number, cz: number, nx: number, nz: number): void {
    const yaw = Math.atan2(nx, nz);
    p.group.position.set(cx, cy, cz);
    p.group.rotation.set(0, yaw, 0);
    p.group.updateMatrixWorld(true);
    p.slide.position.set(cx + nx * 0.06, cy, cz + nz * 0.06);
    p.slide.rotation.set(0, yaw, 0);
    p.slide.updateMatrixWorld(true);
    if (p.pills) {
      p.pills.position.set(cx + nx * 0.075, cy - p.h / 2 - 0.08, cz + nz * 0.075);
      p.pills.rotation.set(0, yaw, 0);
      p.pills.updateMatrixWorld(true);
    }
  }

  private placeWall(stop: number): void {
    if (stop === this.placedStop) return;
    this.placedStop = stop;
    const st = this.plan.stops[stop];
    if (!st) return;
    const path = this.plan.search.path;
    const din = dirBetween(path[st.pathIndex - 1], st.cell);
    const x = cellX(st.cell) + dirX(din) * (WALL_FACE - 0.02);
    const z = cellZ(st.cell) + dirZ(din) * (WALL_FACE - 0.02);
    this.orient(this.wall, x, PANEL_BOTTOM + this.wall.h / 2, z, -dirX(din), -dirZ(din));
  }

  private placeGoal(): void {
    const d = this.nav.traj.goalDir;
    // mur du fond de la zone centrale (2 × 2 cellules) : à une cellule du centre de la zone
    const far = WALL_FACE + 2 - 0.02;
    this.orient(this.goal, dirX(d) * far, PANEL_BOTTOM + this.goal.h / 2, dirZ(d) * far, -dirX(d), -dirZ(d));
  }

  goalCenter(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.goal.group.position);
  }

  /** Centre / normale / taille d'un panneau sans l'afficher (pour la caméra). */
  panelPose(where: 'stop' | 'goal', stop: number, c: THREE.Vector3, n: THREE.Vector3, size: THREE.Vector2): void {
    if (where === 'stop') this.placeWall(stop);
    const p = where === 'stop' ? this.wall : this.goal;
    c.copy(p.group.position);
    n.set(Math.sin(p.group.rotation.y), 0, Math.cos(p.group.rotation.y));
    size.set(p.w + 0.16, p.h + 0.16);
  }

  private drawPills(sub: number, count: number): void {
    const key = `${sub}/${count}`;
    if (key === this.pillsKey) return;
    this.pillsKey = key;
    const g = this.pillsCanvas.getContext('2d') as CanvasRenderingContext2D;
    g.clearRect(0, 0, 512, 128);
    if (count <= 1) {
      this.pillsTex.needsUpdate = true;
      return;
    }
    g.fillStyle = 'rgba(8,12,16,0.85)';
    g.beginPath();
    g.roundRect(14, 18, 484, 92, 46);
    g.fill();
    g.strokeStyle = 'rgba(95,230,255,0.9)';
    g.lineWidth = 4;
    g.stroke();
    const n = Math.min(count, 12);
    const span = Math.min(260, n * 36);
    for (let i = 0; i < n; i++) {
      const x = 60 + (n === 1 ? 0 : (i * span) / (n - 1));
      g.beginPath();
      g.arc(x, 64, i === sub ? 15 : 10, 0, Math.PI * 2);
      g.fillStyle = i === sub ? '#5fe6ff' : 'rgba(255,255,255,0.35)';
      g.fill();
    }
    g.fillStyle = '#ffffff';
    g.font = '700 62px system-ui, "Segoe UI", sans-serif';
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    g.fillText(`${sub + 1}/${count}`, 486, 68);
    this.pillsTex.needsUpdate = true;
  }

  /** Blocs de la slide `slide` (null = aucun) et nombre de blocs révélés (flottant, animé). */
  setBlocks(slide: number, blocks: readonly RevealBlock[] | null, step: number): void {
    const n = blocks ? Math.min(MAX_BLOCKS, blocks.length) : 0;
    if (slide !== this.blockSlide || n !== this.blockN) {
      this.blockSlide = slide;
      this.blockN = n;
      for (let i = 0; i < n; i++) {
        const b = (blocks as readonly RevealBlock[])[i];
        this.blockRects[i].set(b.x0, b.y0, b.x1, b.y1);
      }
    }
    this.blockStep = step;
  }

  private applyBlocks(m: THREE.ShaderMaterial, slide: number): void {
    const on = slide === this.blockSlide && this.blockN > 0 && this.blockStep < this.blockN;
    m.uniforms.uBlockN.value = on ? this.blockN : 0;
    if (!on) return;
    m.uniforms.uBlocks.value = this.blockRects;
    m.uniforms.uBlockStep.value = this.blockStep;
  }

  /** Mise à jour depuis la vue du directeur (aucune allocation hors chargement de texture). */
  update(view: PanelView, time: number, depthScaleX: number, depthScaleY: number, near: number, far: number): void {
    const visible = view.visible && view.slide >= 0;
    const isWall = visible && view.where === 'stop';
    const isGoal = visible && view.where === 'goal';
    const stopInfo = isWall ? this.plan.stops[view.stop] : undefined;
    const mosaic = this.layout === 'mosaic' && stopInfo !== undefined && stopInfo.slides.length > 1;
    this.wall.group.visible = isWall;
    this.wall.slide.visible = isWall && !mosaic;
    if (!mosaic) for (const t of this.tiles) t.visible = false;
    this.goal.group.visible = isGoal || this.goalAlwaysVisible;
    this.goal.slide.visible = isGoal;
    if (this.wall.pills) this.wall.pills.visible = isWall;
    // fenêtre glissante de textures (recalculée seulement si la slide courante change)
    const cur = view.slide;
    const fromKey = view.from >= 0 && view.mix < 1 ? view.from : -1;
    if (cur !== this.lastCur || fromKey !== this.lastFrom) {
      this.lastCur = cur;
      this.lastFrom = fromKey;
      this.refreshWindow(cur, fromKey);
    }
    if (!visible) {
      this.glow.intensity = 0;
      return;
    }
    const p = isWall ? this.wall : this.goal;
    if (isWall) this.placeWall(view.stop);
    const mat = p.slide.material;
    const eB = this.textures.get(cur);
    const eA = view.from >= 0 && view.mix < 1 ? this.textures.get(view.from) : eB;
    const panRatio = p.w / p.h;
    const fitB = this.plan.slides[cur].ref.fit;
    if (eB) {
      mat.uniforms.tB.value = eB.tex;
      fitTransform(eB.aspect, panRatio, fitB, mat.uniforms.uvB.value as THREE.Vector4);
    }
    if (eA) {
      mat.uniforms.tA.value = eA.tex;
      const fitA = this.plan.slides[view.from >= 0 && view.mix < 1 ? view.from : cur].ref.fit;
      fitTransform(eA.aspect, panRatio, fitA, mat.uniforms.uvA.value as THREE.Vector4);
    }
    mat.uniforms.uMix.value = view.from >= 0 ? easeInOut(view.mix) : 1;
    mat.uniforms.uReveal.value = view.reveal;
    const anim = ANIM_CODE[this.animOf(cur)];
    mat.uniforms.uAnim.value = anim;
    mat.uniforms.uMixAnim.value = anim;
    (mat.uniforms.uPanelSize.value as THREE.Vector2).set(p.w, p.h);
    this.applyBlocks(mat, cur);
    mat.uniforms.uOpacity.value = Math.max(0, Math.min(1, view.opacity));
    this.setDepthParams(mat, depthScaleX, depthScaleY, near, far);
    if (this.wall.pills) this.setDepthParams(this.wall.pills.material, depthScaleX, depthScaleY, near, far);
    // zone de focus par défaut : la slide entière
    this.focusCenter.copy(p.slide.position);
    this.focusSize.set(p.w, p.h);
    if (mosaic && stopInfo) this.updateMosaic(view.stop, stopInfo.slides, view, depthScaleX, depthScaleY, near, far);
    if (isWall && this.wall.pills) {
      const s = this.plan.slides[cur];
      this.drawPills(s.sub, s.subCount);
      const pm = this.wall.pills.material;
      pm.uniforms.uOpacity.value = mat.uniforms.uOpacity.value * Math.min(1, view.reveal * 1.5);
      pm.uniforms.uReveal.value = 1;
    }
    // cadre lumineux : éclat pendant l'apparition, puis lueur douce
    const flash = view.reveal < 1 ? 1 + 6 * Math.sin(view.reveal * Math.PI) : 1;
    p.frameMat.emissiveIntensity = (0.9 + 0.25 * Math.sin(time * 2.2)) * flash * view.opacity;
    // lueur de la slide (couleur moyenne, intensité plafonnée)
    const meta = library.get(this.plan.slides[cur].ref.assetId);
    if (meta) this.tmpCol.setRGB(meta.avg[0] / 255, meta.avg[1] / 255, meta.avg[2] / 255, THREE.SRGBColorSpace);
    else this.tmpCol.setRGB(0.8, 0.8, 0.8);
    this.glow.color.copy(this.tmpCol);
    const nx = Math.sin(p.group.rotation.y);
    const nz = Math.cos(p.group.rotation.y);
    this.glow.position.set(p.group.position.x + nx * 1.1, p.group.position.y, p.group.position.z + nz * 1.1);
    this.glow.intensity = Math.min(3.2, 3.2 * view.reveal * view.opacity);
    this.center.copy(p.group.position);
    this.normal.set(nx, 0, nz);
    this.size.set(p.w, p.h);
  }

  /** Grille des tuiles : maximise la taille des slides (format du panneau conservé). */
  private computeLayout(stop: number, count: number): void {
    if (stop === this.layoutStop && count === this.layoutCount) return;
    this.layoutStop = stop;
    this.layoutCount = count;
    const w = this.wall.w;
    const h = this.wall.h;
    const a = w / h;
    const gap = 0.07;
    let best = { cols: 1, rows: count, tw: 0 };
    for (let cols = 1; cols <= count; cols++) {
      const rows = Math.ceil(count / cols);
      const tw = Math.min((w - gap * (cols - 1)) / cols, ((h - gap * (rows - 1)) / rows) * a);
      if (tw > best.tw) best = { cols, rows, tw };
    }
    const tw = best.tw;
    const th = tw / a;
    this.tileW = tw;
    this.tileH = th;
    this.tileLocal.length = 0;
    const totalH = best.rows * th + (best.rows - 1) * gap;
    for (let i = 0; i < count; i++) {
      const r = Math.floor(i / best.cols);
      const inRow = Math.min(best.cols, count - r * best.cols);
      const c = i - r * best.cols;
      const rowW = inRow * tw + (inRow - 1) * gap;
      const lx = -rowW / 2 + tw / 2 + c * (tw + gap);
      const ly = totalH / 2 - th / 2 - r * (th + gap);
      this.tileLocal.push(lx, ly);
    }
  }

  private updateMosaic(stop: number, slides: number[], view: PanelView, sx: number, sy: number, near: number, far: number): void {
    this.computeLayout(stop, slides.length);
    while (this.tiles.length < slides.length) {
      const m = new THREE.Mesh(this.tileGeo, makeSlideMaterial(this.depthTex));
      m.frustumCulled = false;
      this.slideScene.add(m);
      this.disposables.push(m.material);
      this.tiles.push(m);
    }
    const p = this.wall;
    const yaw = p.group.rotation.y;
    const nx = Math.sin(yaw);
    const nz = Math.cos(yaw);
    // vecteur « droite » du panneau (vu depuis la caméra) : rotation de la normale
    const rx = nz;
    const rz = -nx;
    const mixE = view.from >= 0 ? easeInOut(view.mix) : 1;
    const tileRatio = this.tileW / this.tileH;
    for (let i = 0; i < this.tiles.length; i++) {
      const t = this.tiles[i];
      if (i >= slides.length) {
        t.visible = false;
        continue;
      }
      const si = slides[i];
      const lx = this.tileLocal[i * 2];
      const ly = this.tileLocal[i * 2 + 1];
      const current = si === view.slide;
      const leaving = si === view.from && view.mix < 1;
      const lift = current ? 0.075 + 0.02 * mixE : 0.065;
      t.position.set(p.group.position.x + rx * lx + nx * lift, p.group.position.y + ly, p.group.position.z + rz * lx + nz * lift);
      t.rotation.set(0, yaw, 0);
      const grow = current ? 1 + 0.03 * mixE : leaving ? 1 + 0.03 * (1 - mixE) : 1;
      t.scale.set(this.tileW * grow, this.tileH * grow, 1);
      t.updateMatrixWorld();
      t.visible = true;
      const m = t.material;
      const e = this.textures.get(si);
      if (e) {
        m.uniforms.tA.value = e.tex;
        m.uniforms.tB.value = e.tex;
        fitTransform(e.aspect, tileRatio, this.plan.slides[si].ref.fit, m.uniforms.uvA.value as THREE.Vector4);
        (m.uniforms.uvB.value as THREE.Vector4).copy(m.uniforms.uvA.value as THREE.Vector4);
      }
      m.uniforms.uMix.value = 1;
      m.uniforms.uReveal.value = view.reveal;
      m.uniforms.uAnim.value = ANIM_CODE[this.animOf(view.slide)];
      (m.uniforms.uPanelSize.value as THREE.Vector2).set(this.tileW, this.tileH);
      if (current) this.applyBlocks(m, si);
      else m.uniforms.uBlockN.value = 0;
      m.uniforms.uOpacity.value = Math.max(0, Math.min(1, view.opacity));
      const hi = current ? mixE : leaving ? 1 - mixE : 0;
      m.uniforms.uDim.value = 0.4 + 0.6 * hi;
      m.uniforms.uBorder.value = hi;
      (m.uniforms.uTileSize.value as THREE.Vector2).set(this.tileW, this.tileH);
      this.setDepthParams(m, sx, sy, near, far);
      if (current) {
        this.focusCenter.copy(t.position);
        this.focusSize.set(this.tileW * grow, this.tileH * grow);
      }
    }
  }

  private setDepthParams(m: THREE.ShaderMaterial, sx: number, sy: number, near: number, far: number): void {
    (m.uniforms.uDepthScale.value as THREE.Vector2).set(sx, sy);
    m.uniforms.uNear.value = near;
    m.uniforms.uFar.value = far;
  }

  private lastCur = -2;
  private lastFrom = -2;

  private refreshWindow(cur: number, from: number): void {
    this.wantSet.clear();
    if (cur >= 0) {
      this.wantSet.add(cur);
      if (cur > 0) this.wantSet.add(cur - 1);
      if (cur + 1 < this.plan.slides.length) this.wantSet.add(cur + 1);
    }
    if (from >= 0) this.wantSet.add(from);
    if (this.layout === 'mosaic' && cur >= 0) {
      const st = this.plan.stops[this.plan.slides[cur].stop];
      if (st) for (const i of st.slides) this.wantSet.add(i);
    }
    for (const i of this.extraWanted) this.wantSet.add(i);
    this.textures.keep(this.wantSet);
  }

  /** Après une perte de contexte : force le rechargement de la fenêtre. */
  reloadTextures(): void {
    this.textures.reset();
    this.lastCur = -2;
  }

  setDepthTexture(t: THREE.Texture): void {
    this.depthTex = t;
    for (const m of [this.wall.slide.material, this.goal.slide.material, this.wall.pills?.material, ...this.tiles.map((x) => x.material)]) {
      if (m) m.uniforms.tDepth.value = t;
    }
  }

  /** Slides supplémentaires à précharger (ex. clôture pour la vue d'ensemble). */
  extraWanted: number[] = [];
  /** Le cadre du panneau de clôture reste visible (vue d'ensemble). */
  goalAlwaysVisible = true;

  dispose(): void {
    this.wall.group.removeFromParent();
    this.goal.group.removeFromParent();
    this.glow.removeFromParent();
    for (const d of this.disposables) d.dispose();
    this.textures.dispose();
  }
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function mergeBoxes(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const index: number[] = [];
  let off = 0;
  for (const g of geos) {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
    }
    const idx = g.getIndex();
    if (idx) for (let i = 0; i < idx.count; i++) index.push(idx.getX(i) + off);
    off += p.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setIndex(index);
  return out;
}
