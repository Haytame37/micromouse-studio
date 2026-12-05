// Moteur de présentation : pipeline de rendu, boucle à pas fixe (60 Hz) avec interpolation,
// entrées (clavier, clicker, souris), état dans l'URL, robustesse (perte de contexte, DPR, onglet masqué).
//
// Pipeline : scène 3D → render target HDR (MSAA + texture de profondeur, résolution dynamique)
//            → bloom (demi-résolution) → sortie ACES + vignettage (vers l'écran, dans l'incrustation si besoin)
//            → slides en pleine résolution SANS tone mapping, test de profondeur manuel.

import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  Director, buildNavPlan, poseAt, CELL, INTRO_DUR, CELEB_DUR, V0, SEG_ARC, ROBOT_L, BUILD_ZOOM_DUR, wrapAngle,
  EV_CUT, EV_HIT, EV_CELEBRATE, EV_INTRO, type NavPlan, type Pose,
} from '../core/nav.ts';
import { chronoAt, runTiming } from '../core/timing.ts';
import { partIndex } from '../core/bom.ts';
import { legColor, speedLabel, slideAnimOf, slideStepsOf, SPEED_STEPS, type PresentationPlan, type Project, type Quality, type Settings, type SlideAnim, type SlideView } from '../core/project.ts';
import type { RevealBlock } from '../core/reveal.ts';
import { blocksSync, fillsSync, precomputeBlocks } from '../storage/blocks.ts';
import { library } from '../storage/assets.ts';
import { TextureKit } from './textures.ts';
import { World, rayToWall, HALF_MAZE } from './world.ts';
import { Robot, IR_SENSORS, type LedMode, type RobotDriveState } from './robot.ts';
import { PanelRig } from './panels.ts';
import { CameraRig, BASE_FOV, easeInOutCubic, type CamMode, type ReadingTarget } from './camera.ts';
import { Fx } from './fx.ts';
import { Hud, SlideImages } from './hud.ts';
import { Timeline } from './timeline.ts';
import { FrameStats, QualityController } from './perf.ts';
import { Assembly } from './assembly.ts';
import { Timing } from './timing.ts';
import { BuildHud } from './buildHud.ts';
import { closeTeamApp, openTeamApp } from '../equipe/ouvrir.ts';

/** Position demandée dans l'URL : s = slide (0 départ, S+1 vue d'ensemble), b = étape d'assemblage. */
export interface UrlPos {
  kind: 's' | 'b';
  n: number;
}

/** Durées (s) d'apparition et de transition selon l'animation de la slide. */
const ANIM_DUR: Record<SlideAnim, { reveal: number; mix: number }> = {
  projector: { reveal: 0.7, mix: 0.5 },
  tiles: { reveal: 1.05, mix: 0.8 },
  zoom: { reveal: 0.85, mix: 0.6 },
  fade: { reveal: 0.6, mix: 0.4 },
  none: { reveal: 0.001, mix: 0.001 },
};

const I_BATTERY = partIndex('battery');
const I_WALLS = partIndex('walls');

const STEP = 1 / 60;
const FS_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const OUTPUT_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform float uExposure;
uniform float uVignette;
uniform vec4 uRect;
uniform float uRadius;
uniform float uBorder;
varying vec2 vUv;
const mat3 ACESInputMat = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
const mat3 ACESOutputMat = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
vec3 RRTAndODTFit(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 c) { c *= uExposure / 0.6; c = ACESInputMat * c; c = RRTAndODTFit(c); c = ACESOutputMat * c; return clamp(c, 0.0, 1.0); }
vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec3 c = aces(texture2D(tScene, vUv).rgb);
  vec2 q = vUv - 0.5;
  c *= 1.0 - uVignette * smoothstep(0.32, 0.86, length(q * vec2(1.0, 0.82)));
  c = toSRGB(c);
  vec2 p = gl_FragCoord.xy - uRect.xy;
  vec2 hs = uRect.zw * 0.5;
  vec2 d = abs(p - hs) - (hs - vec2(uRadius));
  float dist = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - uRadius;
  float a = 1.0 - smoothstep(-1.0, 0.5, dist);
  float border = uBorder * smoothstep(-3.5, -1.5, dist);
  c = mix(c, vec3(1.0), border * 0.55);
  gl_FragColor = vec4(c * a, a);
}
`;

export interface PlayerHooks {
  exit(): void;
  /** Position atteinte, sous forme de requête d'URL (« s=3 », « b=2 »). */
  position(query: string): void;
  quality(q: Quality): void;
  /** Réglages modifiés en direct (vitesse, affichage) : sauvegardés dans le projet. */
  settings(patch: Partial<Settings>): void;
}

function smooth01(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Mélange de deux poses caméra (e = 0..1) en coordonnées sphériques autour du point visé : la caméra tourne
 * autour du sujet au lieu de le traverser. Les sorties peuvent être les mêmes vecteurs que la pose 1.
 */
function orbitBlend(p0: THREE.Vector3, l0: THREE.Vector3, f0: number, p1: THREE.Vector3, l1: THREE.Vector3, f1: number, e: number, outP: THREE.Vector3, outL: THREE.Vector3): number {
  const sph = (p: THREE.Vector3, l: THREE.Vector3) => {
    const x = p.x - l.x;
    const y = p.y - l.y;
    const z = p.z - l.z;
    const r = Math.max(1e-4, Math.hypot(x, y, z));
    return { az: Math.atan2(x, z), el: Math.asin(Math.max(-1, Math.min(1, y / r))), r };
  };
  const a = sph(p0, l0);
  const b = sph(p1, l1);
  const az = a.az + wrapAngle(b.az - a.az) * e;
  const el = a.el + (b.el - a.el) * e;
  const r = a.r * Math.pow(b.r / a.r, e);
  const lx = l0.x + (l1.x - l0.x) * e;
  const ly = l0.y + (l1.y - l0.y) * e;
  const lz = l0.z + (l1.z - l0.z) * e;
  outL.set(lx, ly, lz);
  outP.set(lx + Math.sin(az) * Math.cos(el) * r, ly + Math.sin(el) * r, lz + Math.cos(az) * Math.cos(el) * r);
  return f0 + (f1 - f0) * e;
}

export function webgl2Available(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

export class Player {
  readonly root: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private kit: TextureKit | null = null;
  private kitSeed = -1;
  private world: World | null = null;
  private robot: Robot | null = null;
  private panels: PanelRig | null = null;
  private fx: Fx | null = null;
  private timeline: Timeline | null = null;
  readonly hud: Hud;
  private rig = new CameraRig();
  private director: Director | null = null;
  private nav: NavPlan | null = null;
  private plan: PresentationPlan | null = null;
  private project: Project | null = null;
  private planKey = '';
  // pipeline
  private rtScene: THREE.WebGLRenderTarget;
  private bloom: UnrealBloomPass;
  private outScene = new THREE.Scene();
  private outCam = new THREE.Camera();
  private outMat: THREE.ShaderMaterial;
  private maxSamples = 4;
  // affichage plein écran des slides
  private slideView: SlideView = 'fullscreen';
  private fsAmt = 0;
  private fsEase = 0;
  private fsSnap = false;
  private images: SlideImages | null = null;
  private fsWant = new Set<number>();
  private fsCur = -2;
  private fsFrom = -2;
  private corner = new THREE.Vector3();
  hitCount = 0;
  celebrateCount = 0;
  private pixelRatio = 1;
  private effRatio = 1;
  private cssW = 1;
  private cssH = 1;
  // boucle
  private raf = 0;
  private running = false;
  private lastT = 0;
  private acc = 0;
  private sPrev = 0;
  private sCurr = 0;
  private time = 0;
  private contextLost = false;
  // état visuel
  private pose: Pose = { x: 0, z: 0, h: 0 };
  private lastPose: Pose = { x: 0, z: 0, h: 0 };
  private chasePose: Pose = { x: 0, z: 0, h: 0 };
  private shadowPose: Pose = { x: 1e9, z: 0, h: 0 };
  private shadowDirty = true;
  private drive: RobotDriveState = { v: 0, yawRate: 0, accel: 0, led: 'idle', power: 0, beamPower: 0, time: 0, beam: new Float32Array(IR_SENSORS.length), scan: 0, celebrate: 0 };
  private sensorTmp = new Float32Array(4);
  private hitTimer = 0;
  private scanAmt = 0;
  private fovKick = 0;
  private exposure = 1;
  private readingAmt = 0;
  private topView = false;
  private clickAdvance = true;
  private digitBuf = '';
  private lastUrl = '';
  private introFrom = false;
  private outroFromSet = false;
  private ptrDown: { x: number; y: number; t: number } | null = null;
  private cursorTimer: ReturnType<typeof setTimeout> | null = null;
  private resizeObs: ResizeObserver;
  private dprQuery: MediaQueryList | null = null;
  readonly stats = new FrameStats();
  readonly quality = new QualityController();
  private evalT = 0;
  private perfT = 0;
  private perfOn = false;
  private refreshMs = 16.7;
  private jsMs = 0;
  // temporaires (aucune allocation par frame)
  private vA = new THREE.Vector3();
  private vB = new THREE.Vector3();
  private vC = new THREE.Vector3();
  private vD = new THREE.Vector3();
  private reading: ReadingTarget = { center: new THREE.Vector3(), normal: new THREE.Vector3(), size: new THREE.Vector2(), maxDist: 3 };
  private rect = new THREE.Vector4();
  private stopWorld: THREE.Vector3[] = [];
  private suspended = false;
  private closeup = false;
  private orbit: OrbitControls | null = null;

  // séquence d'assemblage (coûts)
  private assembly: Assembly | null = null;
  /** Couverture « vitrine » : le robot fini dans l'incrustation, puis zoom continu vers l'assemblage. */
  private coverRobot = false;
  /** Barrières de départ et d'arrivée, chronomètre à afficheur 7 segments. */
  private timing: Timing | null = null;
  private buildHud: BuildHud | null = null;
  private buildSnap = true;
  private buildHudSnap = true;
  private buildHudA = 0;
  private robotShadows = true;
  // révélation bloc par bloc de la slide affichée
  private stepSlide = -1;
  private stepBlocks: RevealBlock[] | null = null;
  private stepTarget = 0;
  private stepShown = 0;
  /** Sens de la dernière commande (+1 suivant / saut, −1 précédent) : une slide atteinte en reculant est montrée en entier. */
  private navDir = 1;

  private hooks: PlayerHooks;

  constructor(container: HTMLElement, hooks: PlayerHooks) {
    this.hooks = hooks;
    this.root = document.createElement('div');
    this.root.className = 'play hidden';
    container.append(this.root);
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'gl';
    this.root.append(this.canvas);
    this.hud = new Hud(this.root, {
      openMenu: () => this.setMenu(true),
      resume: () => this.setMenu(false),
      exit: () => this.exitToConfig(),
      fullscreen: () => this.toggleFullscreen(),
      cycleQuality: () => this.cycleQuality(),
      gotoStop: (k) => {
        const st = this.plan?.stops[k];
        if (st && st.slides.length) this.gotoSlide(st.slides[0], false);
      },
      gotoClosing: () => this.director && this.director.end(),
      simulation: () => {
        this.setMenu(false);
        void this.openSim();
      },
      teamApp: () => {
        this.setMenu(false);
        this.openTeamApp();
      },
    });
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // l'ombre n'est recalculée que si quelque chose bouge (robot, lumière)
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.autoClear = false;
    this.renderer.info.autoReset = false;
    this.maxSamples = Math.min(4, this.renderer.capabilities.maxSamples);
    this.rtScene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.maxSamples, depthBuffer: true });
    this.rtScene.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.5, 0.4, 1.6);
    this.outMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: this.rtScene.texture }, uExposure: { value: 1 }, uVignette: { value: 0.32 },
        uRect: { value: this.rect }, uRadius: { value: 0 }, uBorder: { value: 0 },
      },
      vertexShader: FS_VERT,
      fragmentShader: OUTPUT_FRAG,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    const quad = new THREE.Mesh(tri, this.outMat);
    quad.frustumCulled = false;
    this.outScene.add(quad);
    this.scene.add(this.rig.camera);

    this.quality.onChange = () => this.applyQuality();
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(this.root);
    this.watchDpr();
    this.canvas.addEventListener('webglcontextlost', this.onContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('keydown', this.onKey);
    this.root.addEventListener('pointerdown', this.onPointerDown);
    this.root.addEventListener('pointerup', this.onPointerUp);
    this.root.addEventListener('pointermove', this.onPointerMove);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    if (/[?&]debug\b/.test(location.search)) (window as unknown as { __mms: unknown }).__mms = this;
  }

  // -------------------------------------------------------------------------
  // Chargement d'un plan
  // -------------------------------------------------------------------------

  /** Clé de structure : si inchangée, on reprend la présentation là où elle était. */
  static keyOf(plan: PresentationPlan, project: Project): string {
    const b = plan.build;
    const build = b ? [b.currency, b.note, b.autoDur, b.steps.map((s) => [s.line.id, s.line.name, s.line.detail, s.line.cat, s.qty, s.line.unit, s.line.parts.join(',')])] : null;
    return JSON.stringify([plan.search.mazeSeed, plan.slides.map((s) => [s.ref.id, s.ref.assetId, s.ref.fit, s.stop]), plan.stops.map((s) => s.pathIndex), project.settings.reactions, plan.panelRatio.toFixed(3), build]);
  }

  async load(plan: PresentationPlan, project: Project, startUrl: UrlPos | null): Promise<void> {
    const key = Player.keyOf(plan, project);
    this.root.classList.remove('hidden');
    this.suspended = false;
    this.hud.setMenu(false, project.settings.quality, this.quality.label());
    if (key === this.planKey && this.director) {
      this.project = project;
      this.applyRuntimeSettings(project);
      if (startUrl !== null) this.applyUrl(startUrl, true);
      this.director.setMenu(false);
      this.start();
      return;
    }
    this.hud.setLoading(true, 'Préparation du labyrinthe…');
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    this.teardownPlan();
    this.plan = plan;
    this.project = project;
    this.planKey = key;
    this.resize();
    const t0 = performance.now();
    if (!this.kit || this.kitSeed !== project.seed) {
      this.kit?.dispose();
      this.kit = new TextureKit(this.renderer, project.seed);
      this.kit.generate();
      this.kitSeed = project.seed;
      this.robot?.dispose();
      this.robot = null;
    }
    const kit = this.kit;
    this.nav = buildNavPlan(plan, { seed: plan.search.mazeSeed, speedReactions: project.settings.reactions.speed, wallHits: project.settings.reactions.wallHit });
    this.world = new World(this.renderer, kit, this.nav, plan.search.maze, plan.panelRatio, plan.search.mazeSeed, this.scene);
    this.scene.add(this.world.group);
    if (!this.robot) this.robot = new Robot(kit);
    this.scene.add(this.robot.root);
    this.robot.attachFx(this.scene);
    this.panels = new PanelRig(this.renderer, plan, this.nav, this.scene, this.rtScene.depthTexture, kit.anisotropy);
    const closing = plan.slides.find((s) => s.role === 'closing');
    if (closing) this.panels.extraWanted = [closing.index];
    this.fx = new Fx(plan.search.mazeSeed, kit.sprite);
    this.scene.add(this.fx.group);
    this.timeline = new Timeline(this.root, plan, (i, animated) => this.gotoSlide(i, animated), () => this.gotoBuild());
    this.timing = new Timing(runTiming(plan.search.maze, plan.search.path, this.nav.traj));
    this.scene.add(this.timing.group);
    this.coverRobot = !!plan.build && plan.build.hasRobot && this.nav.coverPos >= 0;
    if (plan.build) {
      this.assembly = new Assembly(plan.build, this.robot, this.world, this.timing, this.scene);
      this.buildHud = new BuildHud(this.root, plan.build);
    }
    this.hud.buildMarkers(plan.stops.map((_, k) => legColor(k)));
    this.stopWorld = this.nav.traj.stopS.map((s) => {
      const p = poseAt((this.nav as NavPlan).traj, s, { x: 0, z: 0, h: 0 });
      return new THREE.Vector3(p.x, 0.6, p.z);
    });
    const cover = plan.slides.find((s) => s.role === 'cover');
    await this.hud.setCover(cover ? cover.ref.assetId : null);
    void this.hud.setVignette(closing ? closing.ref.assetId : null);
    this.director = new Director(this.nav, {
      cinematic: project.settings.cinematic, speed: project.settings.speed, buildAuto: plan.build?.autoDur ?? 0,
      coverZoom: this.coverRobot,
      panelDur: (slide, kind) => ANIM_DUR[this.animOf(slide)][kind],
    });
    this.panels.animOf = (i) => this.animOf(i);
    // blocs révélables : calculés en arrière-plan, dans l'ordre de passage
    void precomputeBlocks(plan.slides.filter((x) => x.role === 'content').map((x) => x.ref.assetId));
    this.images = new SlideImages(plan);
    this.applyRuntimeSettings(project);
    this.quality.setMode(project.settings.quality);
    this.applyQuality();
    // pré-compilation des shaders (évite les saccades à la première apparition)
    this.panels.update({ visible: true, where: 'stop', stop: 0, slide: plan.slides.length ? 0 : -1, from: -1, mix: 1, reveal: 1, opacity: 1 }, 0, 1, 1, 0.1, 400);
    this.renderer.compile(this.scene, this.rig.camera);
    this.renderer.compile(this.panels.slideScene, this.rig.camera);
    this.loadMs = performance.now() - t0;
    this.resetVisualState();
    if (startUrl !== null) this.applyUrl(startUrl, true);
    this.hud.setLoading(false);
    this.start();
  }

  loadMs = 0;

  /** Animation effective d'une slide (réglage de la slide, sinon réglage global). */
  private animOf(i: number): SlideAnim {
    const plan = this.plan;
    const project = this.project;
    if (!plan || !project || i < 0 || i >= plan.slides.length) return 'projector';
    return slideAnimOf(plan.slides[i].ref, project.settings, i);
  }

  /** Réglages applicables sans reconstruire le monde. */
  private applyRuntimeSettings(project: Project): void {
    const s = project.settings;
    if (this.director) {
      this.director.speedScale = s.speed;
      this.director.opts.cinematic = s.cinematic;
    }
    this.slideView = s.slideView;
    if (this.panels) this.panels.layout = s.wallLayout;
    if (this.quality.mode !== s.quality) this.quality.setMode(s.quality);
  }

  private resetVisualState(): void {
    const d = this.director as Director;
    this.sPrev = this.sCurr = d.s;
    d.robotPose(d.s, this.pose);
    this.lastPose.x = this.pose.x;
    this.lastPose.z = this.pose.z;
    this.lastPose.h = this.pose.h;
    this.rig.cut();
    this.shadowDirty = true;
    this.introFrom = false;
    this.outroFromSet = false;
    this.lastUrl = '';
    this.lastHudKey = -1;
    this.buildSnap = true;
    this.buildHudSnap = true;
    this.stepSlide = -1;
    this.topView = false;
    this.stats.reset();
  }

  private teardownPlan(): void {
    this.stop();
    this.assembly?.dispose();
    this.assembly = null;
    this.timing?.dispose();
    this.timing = null;
    this.coverRobot = false;
    this.buildHud?.dispose();
    this.buildHud = null;
    this.buildHudA = 0;
    if (!this.robotShadows) {
      this.robot?.setShadows(true);
      this.robotShadows = true;
    }
    this.world?.setPulse(0, 0);
    this.world?.dispose();
    this.world = null;
    this.panels?.dispose();
    this.panels = null;
    this.fx?.dispose();
    this.fx = null;
    this.timeline?.dispose();
    this.timeline = null;
    this.images?.dispose();
    this.images = null;
    this.hud.setFull(false);
    this.hud.setFullPills(0, 0, false);
    this.fsAmt = 0;
    this.director = null;
    this.planKey = '';
  }

  /** URL : s = numéro de slide (1..S), 0 = départ, S+1 = vue d'ensemble ; b = étape d'assemblage (0..n). */
  private applyUrl(u: UrlPos, instant: boolean): void {
    const d = this.director;
    const nav = this.nav;
    if (!d || !nav) return;
    let pos: number;
    const s = u.n;
    if (u.kind === 'b') pos = nav.buildPos >= 0 ? nav.buildPos + Math.max(0, Math.min(nav.buildCount - 1, s)) : nav.startPos;
    else if (s <= 0) pos = nav.startPos;
    else if (s > nav.S) pos = nav.overviewPos;
    else pos = nav.slideToPos[s - 1];
    if (pos === undefined || pos < 0) return;
    if (pos === d.pos && d.target === pos) return;
    d.gotoPos(pos, false);
    if (instant) {
      for (let i = 0; i < 30 && d.fadeActive; i++) d.step(STEP);
      this.resetVisualState();
    }
  }

  private urlOf(): string {
    const d = this.director;
    const nav = this.nav;
    if (!d || !nav) return 's=0';
    const p = nav.positions[d.pos];
    if (p.kind === 'build') return `b=${p.sub}`;
    if (p.kind === 'start') return 's=0';
    if (p.kind === 'overview') return `s=${nav.S + 1}`;
    return `s=${p.slide + 1}`;
  }

  /** Saut au début de la séquence d'assemblage. */
  private gotoBuild(): void {
    const d = this.director;
    const nav = this.nav;
    if (!d || !nav || nav.buildPos < 0) return;
    this.digitBuf = '';
    this.hud.setDigits('', 0);
    this.topView = false;
    d.buildPaused = false;
    d.gotoPos(nav.buildPos, false);
  }

  // -------------------------------------------------------------------------
  // Boucle
  // -------------------------------------------------------------------------

  private start(): void {
    if (this.running) return;
    this.running = true;
    this.lastT = performance.now();
    this.acc = 0;
    this.raf = requestAnimationFrame(this.frame);
  }

  private stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  /** Masque le lecteur sans perdre l'état (retour à la configuration). */
  suspend(): void {
    this.suspended = true;
    this.sim?.dispose();
    this.stop();
    this.root.classList.add('hidden');
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }

  private frame = (now: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    const interval = now - this.lastT;
    this.lastT = now;
    const dt = Math.min(0.1, Math.max(0, interval / 1000));
    if (this.contextLost || document.hidden) return;
    const js0 = performance.now();
    if (this.closeup) {
      this.renderCloseup(dt);
      return;
    }
    const d = this.director;
    if (!d || !this.world || !this.robot || !this.panels || !this.fx) return;
    this.time += dt;
    // simulation à pas fixe
    this.acc += dt;
    let steps = 0;
    while (this.acc >= STEP && steps < 6) {
      this.sPrev = d.s;
      d.step(STEP);
      this.sCurr = d.s;
      this.handleEvents();
      this.acc -= STEP;
      steps++;
    }
    if (steps >= 6) this.acc = 0;
    const alpha = this.acc / STEP;
    const sRender = this.sPrev + (this.sCurr - this.sPrev) * alpha;
    this.updateVisuals(dt, sRender);
    this.render();
    this.jsMs = performance.now() - js0;
    // mesures et qualité adaptative
    if (interval > 0 && interval < 250) {
      this.stats.push(interval, this.jsMs);
      if (interval < this.refreshMs * 0.9 && interval > 4) this.refreshMs = this.refreshMs * 0.98 + interval * 0.02;
    }
    this.evalT += dt;
    if (this.evalT >= 0.5) {
      this.quality.evaluate(this.evalT, this.stats.avg(60), this.refreshMs);
      this.evalT = 0;
    }
    this.perfT += dt;
    if (this.perfOn && this.perfT > 0.25) {
      this.perfT = 0;
      this.updatePerfOverlay();
    }
  };

  private handleEvents(): void {
    const d = this.director as Director;
    for (let e = d.pollEvent(); e; e = d.pollEvent()) {
      switch (e) {
        case EV_CUT:
          this.fsSnap = true;
          this.buildSnap = true;
          this.buildHudSnap = true;
          this.sPrev = this.sCurr = d.s;
          this.rig.cut();
          this.fx?.clearConfetti();
          this.outroFromSet = false;
          break;
        case EV_INTRO:
          this.introFrom = false;
          break;
        case EV_HIT: {
          this.hitCount++;
          this.hitTimer = 0.55;
          const h = d.plan.traj.hits[d.hitPoseLeg >= 0 ? d.hitPoseLeg : d.hitLeg];
          if (h && this.fx) {
            const p = this.pose;
            this.fx.hit(p.x + h.outX * 1.0, 0.35, p.z + h.outZ * 1.0, -h.outX, -h.outZ);
          }
          break;
        }
        case EV_CELEBRATE:
          this.celebrateCount++;
          this.fx?.celebrate(0, 0);
          break;
      }
    }
  }

  private updateVisuals(dt: number, sRender: number): void {
    const d = this.director as Director;
    const robot = this.robot as Robot;
    const world = this.world as World;
    const fx = this.fx as Fx;
    const panels = this.panels as PanelRig;
    const st = d.state.name === 'MENU' ? d.state.prev : d.state;
    const name = st.name;
    const reactions = this.project?.settings.reactions.speed ?? true;

    // --- Robot ---
    d.robotPose(sRender, this.pose);
    const seg = d.currentSeg();
    const moving = Math.abs(d.v) > 0.05;
    const scanTarget = moving && reactions && seg !== null && seg.scan ? 1 : 0;
    this.scanAmt += (scanTarget - this.scanAmt) * Math.min(1, dt * 8);
    const wob = 0.03 * Math.sin(this.time * 31) * this.scanAmt;
    const hx = this.pose.h + wob;
    if (dt > 0) {
      const fxh = Math.sin(this.pose.h);
      const fzh = Math.cos(this.pose.h);
      this.drive.v = ((this.pose.x - this.lastPose.x) * fxh + (this.pose.z - this.lastPose.z) * fzh) / dt;
      this.drive.yawRate = wrapAngle(this.pose.h - this.lastPose.h) / dt;
    }
    this.lastPose.x = this.pose.x;
    this.lastPose.z = this.pose.z;
    this.lastPose.h = this.pose.h;
    this.hitTimer = Math.max(0, this.hitTimer - dt);
    let led: LedMode = 'idle';
    if (name === 'CELEBRATING') led = 'rainbow';
    else if (this.hitTimer > 0) led = 'hit';
    else if (moving) {
      if (d.v < 0) led = 'reverse';
      else if (reactions && seg) {
        if (seg.boost && d.v > V0 * 1.15) led = 'boost';
        else if (seg.kind === SEG_ARC && seg.tight) led = 'slow';
        else if (seg.scan) led = 'scan';
        else led = 'run';
      } else led = 'run';
    }
    // assemblage : les pièces arrivent au fil des composants (robot à l'arrêt, hors tension)
    const asm = this.assembly;
    const bstep = d.buildStep();
    // couverture « vitrine » : robot fini, labyrinthe pas encore construit ; il le reste au début du zoom
    const zoomT = st.name === 'BUILD' && st.zoom !== undefined ? st.zoom : -1;
    const showcase = this.coverRobot && (name === 'COVER' || (zoomT >= 0 && zoomT < 0.7));
    if (asm) {
      asm.update(dt, bstep, this.buildSnap, this.time, this.pose, showcase);
      if (asm.animating) this.shadowDirty = true;
    }
    this.buildSnap = false;
    this.updateTiming(name, sRender);
    const introFromBuild = st.name === 'INTRO' && st.fromBuild === true;
    const wantShadows = name !== 'BUILD' && !showcase;
    if (wantShadows !== this.robotShadows) {
      robot.setShadows(wantShadows);
      this.robotShadows = wantShadows;
      this.shadowDirty = true;
    }
    // alimentation : LED qui respire sur la couverture, faisceaux allumés pendant l'immersion
    let power = 1;
    let beams = 1;
    let pwrLed = -1;
    if (name === 'COVER') beams = 0;
    else if (name === 'BUILD') {
      // hors tension ; la LED d'alimentation s'allume quand la batterie est posée
      power = 0;
      beams = 0;
      led = 'off';
      pwrLed = asm && asm.progress[I_BATTERY] >= 1 ? 1 : 0;
    } else if (introFromBuild && st.name === 'INTRO') {
      // mise sous tension : LED d'alimentation, démarrage des LED d'état, puis faisceaux infrarouges
      const t = st.t;
      pwrLed = 1;
      power = t < 0.5 ? 0 : t < 1.2 ? (Math.sin(t * 46) > -0.3 ? 1 : 0.1) : 1;
      if (t < 1.2) led = 'idle';
      beams = smooth01(1.3, 2.1, t);
    } else if (name === 'INTRO') {
      const t = st.name === 'INTRO' ? st.t : 0;
      beams = smooth01(2.8, 3.5, t);
      power = t < 2.6 ? 1 : 0.4 + 0.6 * (Math.sin(t * 40) > 0 || t > 3.2 ? 1 : 0);
    }
    this.drive.led = led;
    this.drive.power = power;
    this.drive.pwrLed = pwrLed;
    this.drive.beamPower = beams * (1 - 0.7 * this.readingAmt);
    this.drive.accel = d.acc;
    this.drive.time = this.time;
    this.drive.scan = this.scanAmt;
    for (let i = 0; i < IR_SENSORS.length; i++) {
      robot.sensorWorld(i, this.pose.x, this.pose.z, hx, this.sensorTmp);
      this.drive.beam[i] = rayToWall(world.maze, this.sensorTmp[0], this.sensorTmp[1], this.sensorTmp[2], this.sensorTmp[3], 6);
    }
    robot.root.position.set(this.pose.x, 0, this.pose.z);
    robot.root.rotation.set(0, hx, 0);
    robot.update(dt, this.drive, this.pose.x, this.pose.z, hx);
    world.updateShadow(this.pose.x, this.pose.z);
    const moved = Math.abs(this.pose.x - this.shadowPose.x) + Math.abs(this.pose.z - this.shadowPose.z) + Math.abs(wrapAngle(hx - this.shadowPose.h)) > 1e-5;
    if (moved || this.shadowDirty || Math.abs(this.drive.accel) > 0.01) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowPose.x = this.pose.x;
      this.shadowPose.z = this.pose.z;
      this.shadowPose.h = hx;
      this.shadowDirty = false;
    }

    // --- Effets ---
    if (led === 'boost') fx.emitDust(dt, 45, this.pose.x, this.pose.z, this.pose.h);
    fx.setPointScale(this.cssH * this.effRatio * 0.9);
    fx.update(dt);
    this.fovKick += ((led === 'boost' ? 4 : 0) - this.fovKick) * Math.min(1, dt * 4);
    this.rig.fovKick = this.fovKick;
    this.rig.setShake(fx.shake.x, fx.shake.y, fx.shake.z);

    // --- Trajet coloré et zone d'arrivée ---
    const overview = name === 'OVERVIEW' || name === 'OUTRO_ZOOM' || this.topView;
    const po = world.pathMat.uniforms.uOpacity;
    world.pathMat.uniforms.uTime.value = this.time;
    if (introFromBuild && st.name === 'INTRO' && st.t < 3.9) {
      // mise sous tension : le parcours de la souris se dessine une fois, en lumière, jusqu'au centre
      const t = st.t;
      world.pathMat.uniforms.uProgress.value = d.plan.traj.goalS * easeInOutCubic(smooth01(0.9, 2.9, t));
      po.value = 0.95 * smooth01(0.8, 1.1, t) * (1 - smooth01(3.0, 3.9, t));
      world.pathMat.uniforms.uGain.value = 2.6;
    } else {
      world.pathMat.uniforms.uProgress.value = sRender;
      const targetOpacity = name === 'BUILD' ? 0 : overview ? 0.95 : 0.16;
      po.value += (targetOpacity - po.value) * Math.min(1, dt * 3);
      if (name === 'BUILD') po.value = 0;
      world.pathMat.uniforms.uGain.value = overview ? 2.2 : 1.1;
    }
    // onde d'énergie sur le sol à la mise sous tension
    if (introFromBuild && st.name === 'INTRO') {
      const t = st.t;
      world.setPulse(world.floorReach * easeInOutCubic(smooth01(0.5, 2.7, t)), smooth01(0.45, 0.65, t) * (1 - smooth01(2.0, 2.8, t)));
    } else world.setPulse(0, 0);
    // cadre du panneau de clôture : seulement une fois les murs montés
    panels.goalAlwaysVisible = !asm || asm.progress[I_WALLS] >= 1;
    const celebT = st.name === 'CELEBRATING' ? st.t : -1;
    world.goalMat.uniforms.uPulse.value = celebT >= 0 ? Math.sin(Math.min(1, celebT / CELEB_DUR) * Math.PI) : (name === 'AT_GOAL' || name === 'OVERVIEW' || name === 'OUTRO_ZOOM' ? 0.25 : 0);
    world.goalMat.uniforms.uTime.value = this.time;

    // --- Caméra ---
    this.updateCamera(dt, name, st);

    // --- Panneaux ---
    const sx = this.rtScene.width / Math.max(1, this.canvas.width);
    const sy = this.rtScene.height / Math.max(1, this.canvas.height);
    this.updateSteps(dt);
    panels.update(d.panel, this.time, sx, sy, this.rig.camera.near, this.rig.camera.far);
    this.updateFullscreen(dt, name);
    // exposition : −0,15 EV en lecture
    const readingTarget = name === 'AT_STOP' || name === 'AT_GOAL' || name === 'CELEBRATING' ? 1 : 0;
    this.readingAmt += (readingTarget - this.readingAmt) * Math.min(1, dt * 2.5);
    this.exposure = Math.pow(2, -0.15 * this.readingAmt);

    // --- Interface ---
    this.updateHud(dt, name, st);
  }

  /** Chronomètre et barrières : démonstration pendant l'assemblage, temps de course pendant la présentation. */
  private updateTiming(name: string, sRender: number): void {
    const tm = this.timing;
    if (!tm) return;
    const asm = this.assembly;
    if (name === 'BUILD' || name === 'COVER') {
      tm.setRun(asm?.chronoDemo() ?? 0, asm?.gateDemo('startGate') ?? 0, asm?.gateDemo('finishGate') ?? 0);
    } else {
      // faisceau coupé tant que le corps du robot le traverse (du nez à l'arrière)
      const cut = (sg: number) => smooth01(sg - 0.15, sg + 0.1, sRender) * (1 - smooth01(sg + ROBOT_L - 0.1, sg + ROBOT_L + 0.35, sRender));
      tm.setRun(chronoAt(tm.run, sRender), cut(tm.run.sStart), cut(tm.run.sFinish));
    }
    tm.update(this.time);
  }

  private updateCamera(dt: number, name: string, st: Director['state']): void {
    const rig = this.rig;
    const world = this.world as World;
    const panels = this.panels as PanelRig;
    const d = this.director as Director;
    const tPos = this.vA;
    const tLook = this.vB;
    let fov = BASE_FOV;
    let mode: CamMode = 'chase';
    let u = 0;
    let stiff = 5;
    // pose « poursuite » : sans la rotation de célébration
    poseAt(d.plan.traj, this.sCurr, this.chasePose);
    if (name === 'BUILD' && this.assembly) {
      // « studio » : gros plan sur la pièce qui arrive, puis plan large du labyrinthe en construction
      fov = this.assembly.cameraPose(this.time, this.pose, this.pose, tPos, tLook);
      stiff = 2.3;
      if (st.name === 'BUILD' && st.zoom !== undefined && this.coverRobot) {
        // plongée depuis la couverture : de l'orbite de la vitrine vers le premier composant, autour du robot
        const f0 = this.assembly.showcasePose(d.coverT, this.pose, this.vC, this.vD);
        fov = orbitBlend(this.vC, this.vD, f0, tPos, tLook, fov, easeInOutCubic(smooth01(0, BUILD_ZOOM_DUR, st.zoom)), tPos, tLook);
        rig.cut();
      }
    } else if (name === 'COVER' && this.coverRobot && this.assembly) {
      fov = this.assembly.showcasePose(d.coverT, this.pose, tPos, tLook);
      stiff = 40;
      rig.cut();
    } else if (this.topView && name !== 'COVER' && name !== 'INTRO') {
      fov = rig.overviewPose(tPos, tLook);
      mode = 'overview';
      stiff = 2.6;
    } else if (name === 'COVER') {
      rig.coverPose(d.coverT, tPos, tLook);
      mode = 'cover';
      stiff = 40;
      rig.cut();
    } else if (name === 'INTRO' && st.name === 'INTRO') {
      if (!this.introFrom) {
        if (st.fromBuild) {
          // enchaînement depuis l'assemblage : la caméra part de là où elle est
          rig.freeze();
        } else {
          rig.coverPose(d.coverT, this.vC, this.vD);
          this.setRigFrom(this.vC, this.vD, BASE_FOV);
        }
        this.introFrom = true;
      }
      rig.chasePose(this.chasePose.x, this.chasePose.z, this.chasePose.h, world.wallH, tPos, tLook);
      mode = 'intro';
      u = Math.min(1, st.t / INTRO_DUR);
    } else if (name === 'AT_STOP' || name === 'AT_GOAL' || name === 'CELEBRATING' || this.approaching(name)) {
      // lecture (ou approche finale : la caméra se place avant l'arrêt complet du robot)
      const tp = d.plan.positions[d.target];
      const where = name === 'AT_STOP' ? 'stop' : name === 'AT_GOAL' || name === 'CELEBRATING' ? 'goal' : tp.kind === 'stop' ? 'stop' : 'goal';
      const stop = name === 'AT_STOP' ? d.panel.stop : tp.stop;
      panels.panelPose(where, where === 'stop' ? stop : -1, this.reading.center, this.reading.normal, this.reading.size);
      const back = rayToWall(world.maze, this.reading.center.x, this.reading.center.z, this.reading.normal.x, this.reading.normal.z, 12);
      this.reading.maxDist = Math.max(1.2, back - 0.35);
      fov = rig.readingPose(this.reading, tPos, tLook);
      mode = 'reading';
      stiff = 5.2;
      if (name === 'CELEBRATING' && st.name === 'CELEBRATING' && st.t < CELEB_DUR * 0.8) {
        // célébration : recul et plongée pour voir le robot tourner sous le panneau
        // (au-dessus des murs : aucun risque de les traverser)
        const n = this.reading.normal;
        tPos.copy(this.reading.center).addScaledVector(n, 11.5);
        tPos.y = world.wallH + 3.6;
        tLook.set((this.pose.x + this.reading.center.x) * 0.5, 1.9, (this.pose.z + this.reading.center.z) * 0.5);
        fov = 50;
        stiff = 4;
      }
    } else if (name === 'OUTRO_ZOOM' && st.name === 'OUTRO_ZOOM') {
      if (!this.outroFromSet) {
        panels.panelPose('goal', -1, this.reading.center, this.reading.normal, this.reading.size);
        const back = rayToWall(world.maze, this.reading.center.x, this.reading.center.z, this.reading.normal.x, this.reading.normal.z, 12);
        this.reading.maxDist = Math.max(1.2, back - 0.35);
        const f = rig.readingPose(this.reading, this.vC, this.vD);
        this.setRigFrom(this.vC, this.vD, f);
        this.outroFromSet = true;
      }
      fov = rig.overviewPose(tPos, tLook);
      mode = 'outro';
      u = st.t;
    } else if (name === 'OVERVIEW') {
      fov = rig.overviewPose(tPos, tLook);
      mode = 'overview';
      stiff = 3;
    } else {
      rig.chasePose(this.chasePose.x, this.chasePose.z, this.chasePose.h, world.wallH, tPos, tLook);
      stiff = 5.5;
    }
    if (name !== 'OUTRO_ZOOM') this.outroFromSet = false;
    // trajectoire sûre : ne jamais traverser un mur (monter d'abord, descendre en dernier)
    if ((mode === 'chase' || mode === 'reading' || mode === 'overview') && name !== 'BUILD') {
      const cur = rig.position;
      const top = world.wallH + 1.0;
      const horiz = Math.hypot(tPos.x - cur.x, tPos.z - cur.z);
      if (horiz > 0.9 && (cur.y < top || tPos.y < top)) {
        if (cur.y < top - 0.2) tPos.set(cur.x, top + 0.6, cur.z);
        else if (tPos.y < top) tPos.y = top + 0.6;
      }
    }
    rig.aspect = this.rect.z / Math.max(1, this.rect.w);
    rig.update(dt, mode, u, tPos, tLook, fov, stiff);
  }

  /** Blocs de la slide affichée : nouvelle slide = rien de révélé (sauf en reculant), animation du balayage. */
  private updateSteps(dt: number): void {
    const d = this.director as Director;
    const plan = this.plan as PresentationPlan;
    const pv = d.panel;
    const cur = pv.visible ? pv.slide : -1;
    if (cur !== this.stepSlide) {
      this.stepSlide = cur;
      const ps = cur >= 0 ? plan.slides[cur] : null;
      const on = !!ps && ps.role === 'content' && !!this.project && slideStepsOf(ps.ref, this.project.settings);
      const bl = on && ps ? blocksSync(ps.ref.assetId) : null;
      this.stepBlocks = bl && bl.length > 0 ? bl : null;
      const n = this.stepBlocks?.length ?? 0;
      this.stepTarget = this.navDir < 0 ? n : 0;
      this.stepShown = this.stepTarget;
    }
    const tg = this.stepTarget;
    if (this.stepShown < tg) this.stepShown = Math.min(tg, this.stepShown + dt / 0.6);
    else if (this.stepShown > tg) this.stepShown = Math.max(tg, this.stepShown - dt / 0.3);
    (this.panels as PanelRig).setBlocks(cur, this.stepBlocks, this.stepShown);
  }

  /** Suivant / précédent : révèle (ou masque) d'abord les blocs de la slide, puis change de slide. */
  private stepConsume(dir: number): boolean {
    const d = this.director;
    const n = this.stepBlocks?.length ?? 0;
    if (!d || n === 0 || d.stateName !== 'AT_STOP' || d.target !== d.pos || d.panel.slide !== this.stepSlide || d.panel.mix < 1) return false;
    if (dir > 0 && this.stepTarget < n) {
      this.stepTarget++;
      return true;
    }
    if (dir < 0 && this.stepTarget > 0) {
      this.stepTarget--;
      return true;
    }
    return false;
  }

  private navNext(): void {
    this.navDir = 1;
    if (this.topView) this.topView = false;
    if (this.stepConsume(1)) return;
    this.director?.next();
  }

  private navPrev(): void {
    this.navDir = -1;
    if (this.topView) this.topView = false;
    if (this.stepConsume(-1)) return;
    this.director?.prev();
  }

  /** Approche finale d'un arrêt en séquence (robot à moins de ~2,4 u, sans saut animé). */
  private approaching(name: string): boolean {
    const d = this.director as Director;
    if (name !== 'MOVING' && name !== 'CLOSING_MOVE') return false;
    const tp = d.plan.positions[d.target];
    if (tp.kind !== 'stop' && tp.kind !== 'goal') return false;
    return d.speedMul === 1 && Math.abs(tp.s - d.s) < 2.4;
  }

  /**
   * Slide plein écran : à l'arrêt (et après la célébration au centre), la slide « sort » du mur et s'étend à tout
   * l'écran en 2D, pixel près. Elle y retourne quand le robot repart.
   */
  private updateFullscreen(dt: number, name: string): void {
    const d = this.director as Director;
    const panels = this.panels as PanelRig;
    const images = this.images;
    const hud = this.hud;
    const panel = d.panel;
    const want = this.slideView === 'fullscreen' && !this.topView && panel.visible && panel.slide >= 0 && panel.opacity >= 0.99
      && (name === 'AT_STOP' || name === 'AT_GOAL') && panel.reveal >= (this.animOf(panel.slide) === 'none' ? 0 : 0.98);
    const rate = dt / 0.5;
    this.fsAmt = want ? Math.min(1, this.fsAmt + rate) : Math.max(0, this.fsAmt - rate * 1.4);
    if (this.fsSnap) {
      this.fsAmt = want ? 1 : 0;
      this.fsSnap = false;
    }
    this.fsEase = easeInOutCubic(this.fsAmt);
    if (this.fsAmt <= 0 || !images || panel.slide < 0) {
      hud.setFull(false);
      hud.setFullPills(0, 0, false);
      return;
    }
    const plan = this.plan as PresentationPlan;
    const cur = panel.slide;
    const from = panel.from >= 0 && panel.mix < 1 ? panel.from : -1;
    if (cur !== this.fsCur || from !== this.fsFrom) {
      this.fsCur = cur;
      this.fsFrom = from;
      this.fsWant.clear();
      this.fsWant.add(cur);
      if (cur > 0) this.fsWant.add(cur - 1);
      if (cur + 1 < plan.slides.length) this.fsWant.add(cur + 1);
      if (from >= 0) this.fsWant.add(from);
      images.keep(this.fsWant);
    }
    const W = this.cssW;
    const H = this.cssH;
    // rectangle écran de la zone mise en avant (slide ou tuile courante)
    const cam = this.rig.camera;
    const n = panels.normal;
    const rx = n.z;
    const rz = -n.x;
    const fc = panels.focusCenter;
    const hw = panels.focusSize.x / 2;
    const hh = panels.focusSize.y / 2;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let k = 0; k < 4; k++) {
      const sx = k & 1 ? 1 : -1;
      const sy = k & 2 ? 1 : -1;
      this.corner.set(fc.x + rx * hw * sx, fc.y + hh * sy, fc.z + rz * hw * sx).project(cam);
      const px = (this.corner.x * 0.5 + 0.5) * W;
      const py = (-this.corner.y * 0.5 + 0.5) * H;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const rw = Math.max(1, maxX - minX);
    const rcx = (minX + maxX) / 2;
    const rcy = (minY + maxY) / 2;
    // l'image (ajustée à l'écran) doit coïncider avec la slide projetée au début du zoom
    const meta = library.get(plan.slides[cur].ref.assetId);
    const aspect = meta ? meta.width / meta.height : this.panels?.ratio ?? 16 / 9;
    const iw = aspect > W / H ? W : H * aspect;
    const s0 = rw / iw;
    const e = this.fsEase;
    const s = s0 + (1 - s0) * e;
    const cx = rcx + (W / 2 - rcx) * e;
    const cy = rcy + (H / 2 - rcy) * e;
    hud.setFull(true, cx - (W / 2) * s, cy - (H / 2) * s, s, e);
    const imgAlpha = Math.min(1, this.fsAmt / 0.12);
    const fitB = plan.slides[cur].ref.fit;
    const fitA = from >= 0 ? plan.slides[from].ref.fit : fitB;
    hud.setFullImages(from >= 0 ? images.get(from) : images.get(cur), images.get(cur), from >= 0 ? easeInOutCubic(panel.mix) : 1, fitA, fitB, imgAlpha, this.animOf(cur), W, H);
    hud.setFullMasks(this.stepSlide === cur ? this.stepBlocks : null, this.stepShown, fitB, aspect, W, H, fillsSync(plan.slides[cur].ref.assetId));
    const ps = plan.slides[cur];
    hud.setFullPills(ps.sub, ps.role === 'content' ? ps.subCount : 1, e > 0.85);
  }

  private setRigFrom(p: THREE.Vector3, l: THREE.Vector3, f: number): void {
    // la pose de départ d'une transition scriptée devient la pose courante, puis on la fige
    this.rig.update(0, 'chase', 0, p, l, f, 1);
    this.rig.cut();
    this.rig.update(0, 'chase', 0, p, l, f, 1);
    this.rig.freeze();
  }

  private updateHud(dt: number, name: string, st: Director['state']): void {
    const d = this.director as Director;
    const nav = this.nav as NavPlan;
    const hud = this.hud;
    // couverture et incrustation
    const W = this.cssW;
    const H = this.cssH;
    const insetW = Math.max(220, W * 0.25);
    const insetH = insetW * 0.6;
    const m = Math.max(14, W * 0.018);
    let k = 1;
    let radius = 0;
    let border = 0;
    if (name === 'COVER') {
      k = 0;
      hud.setCoverState(true, 1, 1);
    } else if (name === 'INTRO' && st.name === 'INTRO' && !st.fromBuild) {
      const t = st.t;
      k = easeInOutCubic(smooth01(0.25, 2.6, t));
      hud.setCoverState(t < 1.9, 1 - 0.4 * easeInOutCubic(smooth01(0.1, 1.8, t)), 1 - smooth01(0.2, 1.8, t));
    } else if (st.name === 'BUILD' && st.zoom !== undefined && this.coverRobot) {
      // couverture → assemblage : l'incrustation du robot s'agrandit jusqu'au plein écran
      const t = st.zoom;
      k = easeInOutCubic(smooth01(0.1, 1.9, t));
      hud.setCoverState(t < 1.6, 1 - 0.4 * easeInOutCubic(smooth01(0.05, 1.5, t)), 1 - smooth01(0.1, 1.5, t));
    } else hud.setCoverState(false);
    if (k < 1) {
      radius = 18 * (1 - k);
      border = 1 - k;
    }
    const x = (W - insetW - m) * (1 - k);
    const yTop = (H - insetH - m) * (1 - k);
    const w = insetW + (W - insetW) * k;
    const h = insetH + (H - insetH) * k;
    // rect en pixels du tampon (origine en bas à gauche)
    const pr = this.pixelRatio;
    this.rect.set(x * pr, (H - yTop - h) * pr, w * pr, h * pr);
    this.outMat.uniforms.uRadius.value = radius * pr;
    this.outMat.uniforms.uBorder.value = border;
    this.outMat.uniforms.uVignette.value = 0.32 * k;
    // fondu au noir
    hud.setFade(d.fadeAlpha());
    // opacité du HUD
    let hudA = 1;
    if (name === 'COVER' || name === 'BUILD') hudA = 0;
    else if (name === 'INTRO' && st.name === 'INTRO') hudA = smooth01(3.8, 4.5, st.t);
    hud.setHudOpacity(hudA * (1 - this.fsEase));
    this.updateBuildHud(dt, name, st);
    // textes (reconstruits uniquement s'ils changent)
    const tp = nav.positions[d.target];
    const hudKey = d.target * 4 + (this.perfOn ? 1 : 0) + (name === this.lastHudState ? 0 : 2);
    if (hudKey !== this.lastHudKey || name !== this.lastHudState) {
      this.lastHudKey = d.target * 4 + (this.perfOn ? 1 : 0);
      this.lastHudState = name;
      this.updateHudText(tp, name);
    }
    // marqueurs de la vue d'ensemble
    const showMarkers = name === 'OVERVIEW' || (this.topView && name !== 'COVER' && name !== 'INTRO');
    hud.showMarkers(showMarkers);
    hud.showVignette(name === 'OVERVIEW' && !(this.timeline?.open ?? false));
    if (showMarkers) {
      const cam = this.rig.camera;
      for (let i = 0; i < this.stopWorld.length; i++) {
        this.vC.copy(this.stopWorld[i]).project(cam);
        const vis = this.vC.z < 1 && Math.abs(this.vC.x) < 1.05 && Math.abs(this.vC.y) < 1.05;
        hud.placeMarker(i, (this.vC.x * 0.5 + 0.5) * W, (-this.vC.y * 0.5 + 0.5) * H, vis);
      }
    }
    // URL (#/play?s=n ou ?b=k) quand la position atteinte change
    if (d.isIdle()) {
      const q = this.urlOf();
      if (q !== this.lastUrl) {
        this.lastUrl = q;
        this.hooks.position(q);
      }
    }
  }

  /** Fiche composant, ticket des coûts, ligne de rappel vers la pièce. */
  private updateBuildHud(dt: number, name: string, st: Director['state']): void {
    const bh = this.buildHud;
    const asm = this.assembly;
    if (!bh || !asm) return;
    const d = this.director as Director;
    let target = 0;
    if (name === 'BUILD') target = 1;
    else if (st.name === 'INTRO' && st.fromBuild) target = 1 - smooth01(0, 0.6, st.t);
    const zooming = st.name === 'BUILD' && st.zoom !== undefined && st.zoom < 1.7;
    if (zooming) this.buildHudA = 0;
    else if (name === 'BUILD') this.buildHudA = Math.min(1, this.buildHudA + dt / 0.45);
    else this.buildHudA = Math.min(this.buildHudA, target);
    bh.setOpacity(this.buildHudA * (this.hud.hudVisible ? 1 : 0));
    if (this.buildHudA <= 0) return;
    const step = d.buildStep();
    if (step >= 0) {
      bh.setStep(step, this.buildHudSnap);
      this.buildHudSnap = false;
    }
    bh.update(dt, d.buildPaused);
    // ligne de rappel : vers la première pièce du robot du composant courant, une fois arrivée
    const parts = asm.currentParts();
    const part = parts.find((k) => asm.isRobotPart(k));
    if (name === 'BUILD' && part && asm.progress[partIndex(part)] > 0.55) {
      asm.partWorld(part, this.pose, this.vC).project(this.rig.camera);
      const vis = this.vC.z < 1 && Math.abs(this.vC.x) < 0.95 && Math.abs(this.vC.y) < 0.95;
      bh.setLeader((this.vC.x * 0.5 + 0.5) * this.cssW, (-this.vC.y * 0.5 + 0.5) * this.cssH, vis);
    } else bh.setLeader(0, 0, false);
  }

  private lastHudKey = -1;
  private lastHudState = '';

  /** Textes du HUD (appelé seulement quand la cible ou l'état change). */
  private updateHudText(tp: NavPlan['positions'][number], name: string): void {
    const nav = this.nav as NavPlan;
    const plan = this.plan as PresentationPlan;
    const hud = this.hud;
    const S = nav.S;
    const num = tp.kind === 'start' || tp.kind === 'build' ? '—' : tp.kind === 'overview' ? '✓' : String(tp.slide + 1);
    let small = '';
    if (tp.kind === 'stop') {
      const ps = plan.slides[tp.slide];
      small = `Arrêt ${tp.stop + 1}/${nav.K} · slide ${ps.sub + 1}/${ps.subCount}`;
    } else if (tp.kind === 'goal') small = 'Arrivée · centre du labyrinthe';
    else if (tp.kind === 'cover') small = 'Slide de garde';
    else if (tp.kind === 'build') small = 'Assemblage et coûts';
    else if (tp.kind === 'start') small = `Départ · ${nav.K} arrêt${nav.K > 1 ? 's' : ''}`;
    else small = 'Vue d\'ensemble';
    const label = tp.slide >= 0 ? plan.slides[tp.slide].ref.label : '';
    hud.setInfo(num, String(S), small, label, this.perfOn ? name : '');
    this.timeline?.setCurrent(tp.kind === 'build' ? -2 : tp.slide);
  }

  // -------------------------------------------------------------------------
  // Rendu
  // -------------------------------------------------------------------------

  private render(): void {
    const r = this.renderer;
    r.info.reset();
    if (this.fsAmt >= 1 && !this.closeup) return; // slide plein écran opaque : économise le GPU
    const cam = this.rig.camera;
    // 1. scène → HDR
    r.setRenderTarget(this.rtScene);
    r.setClearColor(0x06080a, 1);
    r.clear(true, true, false);
    r.render(this.scene, cam);
    // 2. bloom
    if (this.quality.level.bloom) this.bloom.render(r, this.rtScene, this.rtScene, 0, false);
    // 3. sortie (ACES, vignettage, incrustation arrondie)
    r.setRenderTarget(null);
    r.setViewport(0, 0, this.cssW, this.cssH);
    r.setScissorTest(false);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, false);
    const pr = this.pixelRatio;
    r.setViewport(this.rect.x / pr, this.rect.y / pr, this.rect.z / pr, this.rect.w / pr);
    this.outMat.uniforms.uExposure.value = this.exposure;
    r.render(this.outScene, this.outCam);
    // 4. slides nettes (pleine résolution, sans tone mapping)
    const name = this.director?.stateName;
    if (name !== 'COVER' && name !== 'INTRO' && name !== 'BUILD' && this.panels) {
      r.setViewport(0, 0, this.cssW, this.cssH);
      r.render(this.panels.slideScene, cam);
    }
  }

  // -------------------------------------------------------------------------
  // Taille, résolution dynamique, qualité
  // -------------------------------------------------------------------------

  private resize(): void {
    const w = Math.max(1, this.root.clientWidth || window.innerWidth);
    const h = Math.max(1, this.root.clientHeight || window.innerHeight);
    this.cssW = w;
    this.cssH = h;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.quality.resMin = 0.6 / this.pixelRatio;
    this.renderer.setSize(w, h, false);
    this.updateRtSize();
    this.rig.cut();
  }

  private updateRtSize(): void {
    this.effRatio = Math.max(0.6, this.pixelRatio * this.quality.level.res);
    const rw = Math.max(16, Math.round(this.cssW * this.effRatio));
    const rh = Math.max(16, Math.round(this.cssH * this.effRatio));
    const px = rw * rh;
    const samples = Math.min(this.maxSamples, px > 3.6e6 ? 0 : px > 1.6e6 ? 2 : 4);
    if (samples !== this.rtScene.samples) {
      // le nombre d'échantillons ne peut pas changer à chaud : on recrée la cible
      const old = this.rtScene;
      this.rtScene = new THREE.WebGLRenderTarget(rw, rh, { type: THREE.HalfFloatType, samples, depthBuffer: true });
      this.rtScene.depthTexture = new THREE.DepthTexture(rw, rh, THREE.UnsignedIntType);
      this.outMat.uniforms.tScene.value = this.rtScene.texture;
      this.panels?.setDepthTexture(this.rtScene.depthTexture);
      old.depthTexture?.dispose();
      old.dispose();
      this.bloom.setSize(rw, rh);
    } else if (this.rtScene.width !== rw || this.rtScene.height !== rh) {
      this.rtScene.setSize(rw, rh);
      this.bloom.setSize(rw, rh);
    }
  }

  private watchDpr(): void {
    const q = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    const onChange = () => {
      q.removeEventListener('change', onChange);
      this.resize();
      this.watchDpr();
    };
    q.addEventListener('change', onChange);
    this.dprQuery = q;
  }

  private applyQuality(): void {
    const l = this.quality.level;
    this.shadowDirty = true;
    this.world?.setDetail(l.details);
    this.world?.setShadowQuality(l.softShadows, l.shadowSize);
    this.updateRtSize();
  }

  private cycleQuality(): void {
    const order: Quality[] = ['auto', 'high', 'low'];
    const cur = this.quality.mode;
    const next = order[(order.indexOf(cur) + 1) % order.length];
    this.quality.setMode(next);
    this.hooks.quality(next);
    if (this.project) this.project.settings.quality = next;
    const names: Record<Quality, string> = { auto: 'Auto (adaptative)', high: 'Haute', low: 'Basse' };
    this.hud.toast(`Qualité : ${names[next]}`);
    this.hud.setMenu(this.hud.menuOpen, next, this.quality.label());
  }

  // -------------------------------------------------------------------------
  // Entrées
  // -------------------------------------------------------------------------

  private gotoSlide(i: number, animated: boolean): void {
    this.navDir = 1;
    this.digitBuf = '';
    this.hud.setDigits('', 0);
    this.topView = false;
    this.director?.gotoSlide(i, animated);
  }

  private setMenu(open: boolean): void {
    this.director?.setMenu(open);
    this.hud.setMenu(open, this.quality.mode, this.quality.label());
  }

  private exitToConfig(): void {
    this.setMenu(false);
    this.director?.setMenu(true);
    this.hooks.exit();
  }

  private toggleFullscreen(): void {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void document.documentElement.requestFullscreen?.().catch(() => this.hud.toast('Plein écran refusé par le navigateur'));
  }

  // -------------------------------------------------------------------------
  // Simulation (touche S) : s'ouvre par-dessus la présentation, sur le même labyrinthe
  // -------------------------------------------------------------------------

  private sim: { dispose(): void } | null = null;

  async openSim(): Promise<void> {
    if (this.sim || !this.plan) return;
    const maze = this.plan.search.maze;
    this.sim = { dispose: () => undefined };
    this.stop();
    const layer = document.createElement('div');
    layer.className = 'sim-layer';
    this.root.append(layer);
    const close = () => {
      handle?.dispose();
      layer.remove();
      this.sim = null;
      if (!this.suspended) this.start();
    };
    let handle: { dispose(): void } | null = null;
    try {
      const { mountSimulation } = await import('../sim/index.ts');
      handle = mountSimulation(layer, maze, { onClose: close, closeLabel: 'Retour à la présentation' });
      this.sim = { dispose: close };
    } catch (e) {
      close();
      this.hud.toast(`Simulation indisponible : ${(e as Error).message}`);
    }
  }

  /** Application de simulation de l'équipe (touche M), telle quelle, en plein écran ; Échap revient ici. */
  openTeamApp(): void {
    if (this.sim) return;
    this.stop();
    this.sim = { dispose: () => closeTeamApp() };
    openTeamApp(() => {
      this.sim = null;
      if (!this.suspended) this.start();
    });
  }

  private onKey = (e: KeyboardEvent): void => {
    if (this.suspended || this.root.classList.contains('hidden') || !this.director || this.sim) return;
    const d = this.director;
    const k = e.key;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.hud.menuOpen) {
      if (k === 'Escape') {
        e.preventDefault();
        this.setMenu(false);
      } else if (k === 'q' || k === 'Q') this.cycleQuality();
      else if (k === 'f' || k === 'F') this.toggleFullscreen();
      return;
    }
    if (this.hud.black && k !== '.' && k !== 'b' && k !== 'B' && k !== 'Escape') {
      // l'écran noir ne se quitte que par . / B / Échap
      e.preventDefault();
      return;
    }
    if (/^[0-9]$/.test(k)) {
      this.digitBuf = (this.digitBuf + k).replace(/^0+/, '').slice(0, 4);
      this.hud.setDigits(this.digitBuf, this.nav?.S ?? 0);
      e.preventDefault();
      return;
    }
    if (k === 'Backspace' && this.digitBuf) {
      this.digitBuf = this.digitBuf.slice(0, -1);
      this.hud.setDigits(this.digitBuf, this.nav?.S ?? 0);
      e.preventDefault();
      return;
    }
    if (k === 'Enter' && this.digitBuf) {
      const n = parseInt(this.digitBuf, 10);
      const S = this.nav?.S ?? 0;
      if (n >= 1 && n <= S) this.gotoSlide(n - 1, false);
      else this.hud.toast(`Slide ${n} inexistante (1 à ${S})`);
      this.digitBuf = '';
      this.hud.setDigits('', 0);
      e.preventDefault();
      return;
    }
    switch (k) {
      case 'ArrowRight': case ' ': case 'PageDown': case 'Enter': case 'ArrowDown':
        e.preventDefault();
        this.navNext();
        break;
      case 'ArrowLeft': case 'PageUp': case 'ArrowUp':
        e.preventDefault();
        this.navPrev();
        break;
      case 'Home':
        e.preventDefault();
        this.topView = false;
        if (e.shiftKey) d.replayIntro();
        else d.home();
        break;
      case 'End':
        e.preventDefault();
        this.topView = false;
        d.end();
        break;
      case 'v': case 'V': {
        this.slideView = this.slideView === 'fullscreen' ? 'wall' : 'fullscreen';
        this.hooks.settings({ slideView: this.slideView });
        this.hud.toast(this.slideView === 'fullscreen' ? 'Slides : plein écran' : 'Slides : sur le mur (3D)');
        break;
      }
      case '+': case '=': case '-': case '_': {
        const up = k === '+' || k === '=';
        const curSpeed = d.speedScale;
        let idx = 0;
        for (let i = 0; i < SPEED_STEPS.length; i++) if (Math.abs(SPEED_STEPS[i] - curSpeed) < Math.abs(SPEED_STEPS[idx] - curSpeed)) idx = i;
        idx = Math.max(0, Math.min(SPEED_STEPS.length - 1, idx + (up ? 1 : -1)));
        d.speedScale = SPEED_STEPS[idx];
        this.hooks.settings({ speed: d.speedScale });
        this.hud.toast(`Vitesse du robot : ×${String(d.speedScale).replace('.', ',')} (${speedLabel(d.speedScale)})`);
        break;
      }
      case 'p': case 'P': {
        if (d.stateName !== 'BUILD' || !this.plan?.build || this.plan.build.autoDur <= 0) {
          if (d.stateName === 'BUILD') this.hud.toast('Avancement manuel : → pour le composant suivant');
          break;
        }
        d.buildPaused = !d.buildPaused;
        this.hud.toast(d.buildPaused ? 'Assemblage en pause (P pour reprendre)' : 'Assemblage : reprise');
        break;
      }
      case 's': case 'S':
        void this.openSim();
        break;
      case 'm': case 'M':
        this.openTeamApp();
        break;
      case 'o': case 'O':
        if (d.stateName === 'BUILD') break;
        this.topView = !this.topView;
        this.hud.toast(this.topView ? 'Vue du dessus (O pour revenir)' : 'Vue normale');
        break;
      case 't': case 'T':
        this.hud.toast(this.timeline?.toggle() ? 'Timeline épinglée' : 'Timeline masquée');
        break;
      case 'h': case 'H':
        this.hud.hudVisible = !this.hud.hudVisible;
        break;
      case 'f': case 'F':
        this.toggleFullscreen();
        break;
      case 'q': case 'Q':
        this.cycleQuality();
        break;
      case 'd': case 'D':
        this.perfOn = !this.perfOn;
        this.hud.perf.classList.toggle('hidden', !this.perfOn);
        if (this.perfOn) this.updatePerfOverlay();
        break;
      case 'c': case 'C':
        this.clickAdvance = !this.clickAdvance;
        this.hud.toast(this.clickAdvance ? 'Clic = suivant : activé' : 'Clic = suivant : désactivé');
        break;
      case '.': case 'b': case 'B':
        this.hud.toggleBlack();
        break;
      case 'Escape':
        e.preventDefault();
        if (this.hud.black) this.hud.toggleBlack();
        else if (this.digitBuf) {
          this.digitBuf = '';
          this.hud.setDigits('', 0);
        } else if (this.topView) this.topView = false;
        else this.setMenu(true);
        break;
      default:
        return;
    }
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (e.target !== this.canvas || e.button !== 0) {
      this.ptrDown = null;
      return;
    }
    this.ptrDown = { x: e.clientX, y: e.clientY, t: performance.now() };
  };

  private onPointerUp = (e: PointerEvent): void => {
    const p = this.ptrDown;
    this.ptrDown = null;
    if (!p || e.target !== this.canvas || !this.clickAdvance || !this.director || this.hud.menuOpen || this.hud.black) return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 6 || performance.now() - p.t > 600) return;
    this.navNext();
  };

  private onPointerMove = (): void => {
    this.root.classList.remove('hide-cursor');
    if (this.cursorTimer) clearTimeout(this.cursorTimer);
    this.cursorTimer = setTimeout(() => this.root.classList.add('hide-cursor'), 2500);
  };

  // -------------------------------------------------------------------------
  // Robustesse
  // -------------------------------------------------------------------------

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.hud.setLoading(true, 'Contexte graphique perdu — restauration en cours…');
  };

  private onContextRestored = (): void => {
    this.shadowDirty = true;
    this.kit?.regenerate();
    this.panels?.reloadTextures();
    this.contextLost = false;
    this.hud.setLoading(false);
    this.rig.cut();
    this.lastT = performance.now();
  };

  private onVisibility = (): void => {
    // onglet masqué : la boucle ne simule plus ; au retour, dt est plafonné
    this.lastT = performance.now();
    this.acc = 0;
  };

  // -------------------------------------------------------------------------
  // Mesures
  // -------------------------------------------------------------------------

  textureMB(): number {
    const rt = this.rtScene.width * this.rtScene.height * (8 + 4) * (this.rtScene.samples > 0 ? this.rtScene.samples + 1 : 1);
    const bloom = this.quality.level.bloom ? (this.rtScene.width * this.rtScene.height * 8 * 0.6) : 0;
    const shadow = this.quality.level.shadowSize ** 2 * 4;
    const canvas = this.canvas.width * this.canvas.height * 4 * 2;
    return ((this.kit?.bytes ?? 0) + (this.panels?.textures.bytes ?? 0) + rt + bloom + shadow + canvas) / (1024 * 1024);
  }

  measure(): Record<string, number | string> {
    const info = this.renderer.info;
    return {
      fpsAvg: Math.round((1000 / this.stats.avg(120)) * 10) / 10,
      fps1low: Math.round(this.stats.low1() * 10) / 10,
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      textureMB: Math.round(this.textureMB() * 10) / 10,
      jsMs: Math.round(this.stats.avgJs(120) * 100) / 100,
      gpuTextures: info.memory.textures,
      geometries: info.memory.geometries,
      quality: this.quality.mode,
      tier: this.quality.label(),
      pixelRatio: Math.round(this.effRatio * 100) / 100,
      rt: `${this.rtScene.width}×${this.rtScene.height}`,
      robotTriangles: this.robot?.triangles ?? 0,
      robotDrawCalls: this.robot?.drawCalls ?? 0,
      decals: this.world?.stats.decals ?? 0,
      walls: this.world?.stats.walls ?? 0,
      textureGenMs: Math.round(this.kit?.generationMs ?? 0),
      floorMacroMs: Math.round(this.world?.stats.macroMs ?? 0),
      loadMs: Math.round(this.loadMs),
      state: this.director?.stateName ?? '',
      slideView: this.slideView,
      fullscreen: Math.round(this.fsAmt * 100) / 100,
      speed: this.director?.speedScale ?? 1,
      msaa: this.rtScene.samples,
      slideAnim: this.director ? this.animOf(this.director.panel.slide) : '',
      blocks: this.stepBlocks?.length ?? 0,
      blocksShown: Math.round(this.stepShown * 100) / 100,
      hits: this.hitCount,
      celebrations: this.celebrateCount,
      buildStep: this.director?.buildStep() ?? -1,
      buildTotal: this.plan?.build?.totals.total ?? 0,
      buildPaused: this.director?.buildPaused ? 1 : 0,
    };
  }

  private updatePerfOverlay(): void {
    const m = this.measure();
    this.hud.perf.textContent =
      `FPS moyen   ${m.fpsAvg}\n1 % low     ${m.fps1low}\ndraw calls  ${m.drawCalls}\ntriangles   ${(m.triangles as number).toLocaleString('fr-FR')}\ntextures    ${m.textureMB} Mo (${m.gpuTextures})\ntemps JS    ${m.jsMs} ms\nrésolution  ${m.pixelRatio}× (${m.rt})\nqualité     ${m.quality} · ${m.tier}`;
  }

  // -------------------------------------------------------------------------
  // Mode ?debug&closeup : inspection du robot
  // -------------------------------------------------------------------------

  startCloseup(): void {
    this.root.classList.remove('hidden');
    this.hud.setLoading(false);
    this.closeup = true;
    this.resize();
    this.kit = new TextureKit(this.renderer, 1);
    this.kit.generate();
    this.robot = new Robot(this.kit);
    this.scene.add(this.robot.root);
    this.scene.background = new THREE.Color(0x15181c);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.32;
    const key = new THREE.DirectionalLight(0xffe2c4, 2.4);
    key.position.set(-3, 6, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = key.shadow.camera.bottom = -3;
    key.shadow.camera.right = key.shadow.camera.top = 3;
    key.shadow.radius = 3;
    const fill = new THREE.HemisphereLight(0x9db6ff, 0x17130f, 0.5);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshStandardMaterial({ color: 0x101012, roughness: 0.8 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(key, fill, floor);
    const cam = this.rig.camera;
    cam.position.set(2.2, 2.0, 3.0);
    cam.fov = 40;
    cam.aspect = this.cssW / this.cssH;
    cam.updateProjectionMatrix();
    this.orbit = new OrbitControls(cam, this.canvas);
    this.orbit.target.set(0, 0.4, 0);
    this.orbit.update();
    this.rect.set(0, 0, this.cssW * this.pixelRatio, this.cssH * this.pixelRatio);
    this.outMat.uniforms.uVignette.value = 0.2;
    this.drive.led = 'idle';
    this.drive.power = 1;
    this.drive.beam.fill(1.5);
    this.perfOn = true;
    this.hud.perf.classList.remove('hidden');
    this.hud.setInfo('Robot', 'gros plan', 'Glisser : tourner · molette : zoom', '', 'CLOSEUP');
    this.start();
  }

  private renderCloseup(dt: number): void {
    this.time += dt;
    const robot = this.robot as Robot;
    this.renderer.shadowMap.needsUpdate = true;
    this.drive.time = this.time;
    this.drive.v = 0.6 * Math.sin(this.time * 0.5);
    this.drive.accel = 0;
    robot.update(dt, this.drive, 0, 0, 0);
    this.orbit?.update();
    const cam = this.rig.camera;
    if (cam.aspect !== this.cssW / this.cssH) {
      cam.aspect = this.cssW / this.cssH;
      cam.updateProjectionMatrix();
    }
    this.rect.set(0, 0, this.cssW * this.pixelRatio, this.cssH * this.pixelRatio);
    this.render();
    this.stats.push(16.7, 0);
    this.perfT += dt;
    if (this.perfT > 0.5) {
      this.perfT = 0;
      const m = this.measure();
      this.hud.perf.textContent = `ROBOT (gros plan)\ntriangles robot  ${m.robotTriangles}\ndraw calls robot ${m.robotDrawCalls}\ndraw calls frame ${m.drawCalls}\ntriangles frame  ${m.triangles}`;
    }
  }

  dispose(): void {
    this.teardownPlan();
    this.robot?.dispose();
    this.kit?.dispose();
    this.rtScene.dispose();
    this.bloom.dispose();
    this.outMat.dispose();
    this.renderer.dispose();
    this.resizeObs.disconnect();
    window.removeEventListener('keydown', this.onKey);
    document.removeEventListener('visibilitychange', this.onVisibility);
    void this.dprQuery;
    this.root.remove();
  }
}

export { HALF_MAZE, CELL };
