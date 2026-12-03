// Modèle de données et construction du plan de présentation — logique pure.

import { autoGroups, autoStopCount, wantedStops } from './distribute.ts';
import { findMaze, selectStops, type MazeSearch } from './maze.ts';
import { buildPlanOf, defaultBuild, sanitizeBuild, type BuildPlan, type BuildSettings } from './bom.ts';

export type Fit = 'contain' | 'cover';
export type Quality = 'auto' | 'high' | 'low';
export type StopsMode = 'auto' | 'manual';

export interface SlideRef {
  id: string;
  assetId: string;
  /** ≤ 40 caractères, affiché dans la timeline. */
  label: string;
  fit: Fit;
  /** Note optionnelle (non affichée dans la slide). */
  note: string;
  /** Animation d'apparition ('inherit' = réglage global). */
  anim: SlideAnimRef;
  /** Révélation du contenu bloc par bloc ('inherit' = réglage global). */
  steps: StepsRef;
}

/** Animations d'apparition des slides (sur le mur et en plein écran). */
export type SlideAnim = 'projector' | 'tiles' | 'zoom' | 'fade' | 'none';
export type SlideAnimSetting = SlideAnim | 'mix';
export type SlideAnimRef = SlideAnimSetting | 'inherit';
export type StepsRef = 'inherit' | 'on' | 'off';

export const SLIDE_ANIMS: ReadonlyArray<readonly [SlideAnimSetting, string]> = [
  ['mix', 'Variée (projection, tuiles, zoom)'],
  ['projector', 'Projection laser'],
  ['tiles', 'Assemblage en tuiles'],
  ['zoom', 'Zoom doux'],
  ['fade', 'Fondu'],
  ['none', 'Aucune'],
];
const ANIM_SET = new Set<string>(SLIDE_ANIMS.map((a) => a[0]));
const MIX_CYCLE: SlideAnim[] = ['projector', 'tiles', 'zoom'];

export type SlideView = 'fullscreen' | 'wall';
export type WallLayout = 'sequence' | 'mosaic';

export interface Settings {
  quality: Quality;
  reactions: { speed: boolean; wallHit: boolean };
  cinematic: boolean;
  /** Facteur de vitesse du robot (0,5 = lent … 2,5 = très rapide). */
  speed: number;
  /** Affichage des slides aux arrêts : plein écran net (2D) ou projetées sur le mur (3D). */
  slideView: SlideView;
  /** Autoriser plusieurs slides sur le même mur (sinon une slide par arrêt). */
  multiPerWall: boolean;
  /** Plusieurs slides sur un mur : l'une après l'autre, ou côte à côte en mosaïque. */
  wallLayout: WallLayout;
  /** Animation d'apparition par défaut des slides. */
  slideAnim: SlideAnimSetting;
  /** Révéler le contenu des slides bloc par bloc (détection automatique des blocs). */
  revealSteps: boolean;
}

/** Animation effective d'une slide (index global : sert à alterner en mode « variée »). */
export function slideAnimOf(ref: SlideRef, s: Settings, index: number): SlideAnim {
  const a = ref.anim === 'inherit' ? s.slideAnim : ref.anim;
  return a === 'mix' ? MIX_CYCLE[((index % MIX_CYCLE.length) + MIX_CYCLE.length) % MIX_CYCLE.length] : a;
}

/** Révélation bloc par bloc active pour cette slide ? */
export function slideStepsOf(ref: SlideRef, s: Settings): boolean {
  return ref.steps === 'inherit' ? s.revealSteps : ref.steps === 'on';
}

export const SPEED_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5] as const;
export const SPEED_MIN = 0.5;
export const SPEED_MAX = 2.5;

export function speedLabel(v: number): string {
  if (v <= 0.6) return 'lente';
  if (v < 0.9) return 'calme';
  if (v <= 1.1) return 'normale';
  if (v <= 1.6) return 'rapide';
  return 'très rapide';
}

/** Plafond effectif de slides par arrêt (1 si l'option « plusieurs slides par mur » est désactivée). */
export function effectiveMaxPerStop(p: Project): number {
  return p.settings.multiPerWall ? p.maxPerStop : 1;
}

export interface Project {
  version: 1;
  seed: number;
  useCover: boolean;
  cover: SlideRef | null;
  content: SlideRef[];
  closing: SlideRef | null;
  stopsMode: StopsMode;
  maxStops: number;
  maxPerStop: number;
  /** Mode manuel uniquement : SlideRef.id par arrêt. */
  groups: string[][];
  settings: Settings;
  /** Séquence d'assemblage et coûts (DH) du robot et du labyrinthe. */
  build: BuildSettings;
}

/** Métadonnées d'asset utiles à la logique pure (pas de blob). */
export interface AssetInfo {
  id: string;
  name: string;
  width: number;
  height: number;
}

export const LABEL_MAX = 40;
export const DEFAULT_MAX_STOPS = 20;
export const DEFAULT_MAX_PER_STOP = 4;
export const MAX_PER_STOP_LIMIT = 12;

export function defaultSettings(): Settings {
  return {
    quality: 'auto', reactions: { speed: true, wallHit: true }, cinematic: true,
    speed: 1, slideView: 'fullscreen', multiPerWall: true, wallLayout: 'sequence',
    slideAnim: 'mix', revealSteps: true,
  };
}

export function createProject(seed = 2026): Project {
  return {
    version: 1,
    seed,
    useCover: true,
    cover: null,
    content: [],
    closing: null,
    stopsMode: 'auto',
    maxStops: DEFAULT_MAX_STOPS,
    maxPerStop: DEFAULT_MAX_PER_STOP,
    groups: [],
    settings: defaultSettings(),
    build: defaultBuild(),
  };
}

let idCounter = 0;
/** Identifiant unique (crypto.randomUUID n'existe pas hors contexte sécurisé : repli déterministe). */
export function newId(prefix = 'r'): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c && typeof c.randomUUID === 'function') return `${prefix}_${c.randomUUID()}`;
  idCounter = (idCounter + 1) % 1e9;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}_${Math.floor(Math.random() * 1e9).toString(36)}`;
}

export function cleanLabel(s: string): string {
  return s.replace(/\s+/g, ' ').trim().slice(0, LABEL_MAX);
}

/** Label par défaut : nom de fichier sans extension. */
export function labelFromName(name: string): string {
  return cleanLabel(name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' '));
}

export function makeRef(asset: AssetInfo): SlideRef {
  return { id: newId('s'), assetId: asset.id, label: labelFromName(asset.name), fit: 'contain', note: '', anim: 'inherit', steps: 'inherit' };
}

/** Tri naturel des noms (Slide2 avant Slide10). */
export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' });
}

/** Normalise un projet relu (versions futures, champs manquants, valeurs hors bornes). */
export function sanitizeProject(raw: unknown): Project {
  const p = createProject();
  if (!raw || typeof raw !== 'object') return p;
  const r = raw as Partial<Project>;
  const ref = (x: unknown): SlideRef | null => {
    if (!x || typeof x !== 'object') return null;
    const o = x as Partial<SlideRef>;
    if (typeof o.id !== 'string' || typeof o.assetId !== 'string') return null;
    return {
      id: o.id,
      assetId: o.assetId,
      label: cleanLabel(typeof o.label === 'string' ? o.label : ''),
      fit: o.fit === 'cover' ? 'cover' : 'contain',
      note: typeof o.note === 'string' ? o.note : '',
      anim: typeof o.anim === 'string' && (o.anim === 'inherit' || ANIM_SET.has(o.anim)) ? o.anim : 'inherit',
      steps: o.steps === 'on' || o.steps === 'off' ? o.steps : 'inherit',
    };
  };
  if (typeof r.seed === 'number' && Number.isFinite(r.seed)) p.seed = Math.abs(Math.trunc(r.seed)) >>> 0;
  p.useCover = r.useCover !== false;
  p.cover = ref(r.cover);
  p.closing = ref(r.closing);
  p.content = Array.isArray(r.content) ? (r.content.map(ref).filter(Boolean) as SlideRef[]) : [];
  p.stopsMode = r.stopsMode === 'manual' ? 'manual' : 'auto';
  if (typeof r.maxStops === 'number') p.maxStops = clampInt(r.maxStops, 1, 256);
  if (typeof r.maxPerStop === 'number') p.maxPerStop = clampInt(r.maxPerStop, 1, MAX_PER_STOP_LIMIT);
  p.groups = Array.isArray(r.groups)
    ? r.groups.filter(Array.isArray).map((g) => g.filter((x) => typeof x === 'string'))
    : [];
  const s = r.settings;
  if (s && typeof s === 'object') {
    p.settings.quality = s.quality === 'high' || s.quality === 'low' ? s.quality : 'auto';
    p.settings.cinematic = s.cinematic !== false;
    p.settings.reactions.speed = s.reactions?.speed !== false;
    p.settings.reactions.wallHit = s.reactions?.wallHit !== false;
    if (typeof s.speed === 'number' && Number.isFinite(s.speed)) p.settings.speed = Math.min(SPEED_MAX, Math.max(SPEED_MIN, s.speed));
    p.settings.slideView = s.slideView === 'wall' ? 'wall' : 'fullscreen';
    p.settings.multiPerWall = s.multiPerWall !== false;
    p.settings.wallLayout = s.wallLayout === 'mosaic' ? 'mosaic' : 'sequence';
    if (typeof s.slideAnim === 'string' && ANIM_SET.has(s.slideAnim)) p.settings.slideAnim = s.slideAnim;
    p.settings.revealSteps = s.revealSteps !== false;
  }
  p.build = sanitizeBuild(r.build);
  if (p.stopsMode === 'manual') syncManual(p);
  return p;
}

export function clampInt(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.min(hi, Math.max(lo, Math.round(v)));
}

/**
 * Mode manuel : les groupes sont la source de vérité. Supprime les ids inconnus, ajoute les slides
 * orphelines dans le dernier arrêt, puis recalcule `content` = concaténation des groupes.
 */
export function syncManual(p: Project): void {
  const byId = new Map(p.content.map((r) => [r.id, r] as const));
  const seen = new Set<string>();
  const groups: string[][] = [];
  for (const g of p.groups) {
    const ng: string[] = [];
    for (const id of g) {
      if (byId.has(id) && !seen.has(id)) {
        ng.push(id);
        seen.add(id);
      }
    }
    groups.push(ng);
  }
  const orphans = p.content.filter((r) => !seen.has(r.id)).map((r) => r.id);
  if (orphans.length) {
    if (groups.length === 0) groups.push([]);
    groups[groups.length - 1].push(...orphans);
  }
  p.groups = groups;
  p.content = groups.flat().map((id) => byId.get(id) as SlideRef);
}

/** Passe en mode manuel en figeant la répartition automatique courante. */
export function toManual(p: Project, currentGroups: string[][]): void {
  p.stopsMode = 'manual';
  p.groups = currentGroups.map((g) => g.slice());
  syncManual(p);
}

// ---------------------------------------------------------------------------
// Palette : une couleur par tronçon (entre deux arrêts), partagée par l'aperçu, la timeline et la 3D.
// ---------------------------------------------------------------------------

export const LEG_PALETTE = [
  '#ff5d6c', '#ffb340', '#f5e050', '#79dd6f', '#35d3c0', '#4aa8ff',
  '#8f7bff', '#e06cff', '#ff73b0', '#b0e05a', '#5ee3ff', '#ff8a4f',
] as const;

/** Couleur du tronçon i (tronçon 0 = départ → arrêt 1 ; le dernier tronçon mène au centre). */
export function legColor(i: number): string {
  const n = LEG_PALETTE.length;
  return LEG_PALETTE[((i % n) + n) % n];
}

// ---------------------------------------------------------------------------
// Plan de présentation
// ---------------------------------------------------------------------------

export type SlideRole = 'cover' | 'content' | 'closing';

export interface PlanSlide {
  /** Index global (0..S-1) dans l'ordre de présentation. */
  index: number;
  ref: SlideRef;
  role: SlideRole;
  /** Arrêt (0..K-1) pour une slide de contenu, -1 sinon. */
  stop: number;
  /** Position dans l'arrêt (0..c-1) et nombre de slides de l'arrêt. */
  sub: number;
  subCount: number;
}

export interface PlanStop {
  /** Index dans le trajet (cellule de virage). */
  pathIndex: number;
  cell: number;
  /** Index globaux des slides de cet arrêt. */
  slides: number[];
  color: string;
}

export interface PresentationPlan {
  search: MazeSearch;
  stops: PlanStop[];
  slides: PlanSlide[];
  /** Nombre total de slides (couverture + contenu + clôture). */
  S: number;
  /** Nombre de slides de contenu. */
  M: number;
  /** Nombre d'arrêts-murs. */
  K: number;
  /** Groupes effectifs (SlideRef.id) — utiles pour basculer en manuel. */
  groups: string[][];
  /** Ratio largeur/hauteur majoritaire des slides (utilisé pour les panneaux). */
  panelRatio: number;
  mixedRatios: boolean;
  /** Le plafond maxPerStop ne peut pas être respecté (auto). */
  perStopImpossible: boolean;
  /** K a dû être réduit faute de virages (aucune seed adaptée trouvée). */
  reducedK: boolean;
  /** K demandé (avant réduction éventuelle). */
  wantedK: number;
  raisedK: boolean;
  /** Séquence d'assemblage (null si désactivée ou vide). */
  build: BuildPlan | null;
}

/** Ratio majoritaire (arrondi à 0,01) ; égalité → le plus proche de 16:9 ; défaut 16:9. */
export function majorityRatio(ratios: readonly number[]): { ratio: number; mixed: boolean } {
  const valid = ratios.filter((r) => Number.isFinite(r) && r > 0);
  if (valid.length === 0) return { ratio: 16 / 9, mixed: false };
  const counts = new Map<number, { n: number; sum: number }>();
  for (const r of valid) {
    const k = Math.round(r * 100);
    const c = counts.get(k) ?? { n: 0, sum: 0 };
    c.n++;
    c.sum += r;
    counts.set(k, c);
  }
  let best: { n: number; sum: number } | null = null;
  for (const c of counts.values()) {
    if (!best || c.n > best.n || (c.n === best.n && Math.abs(c.sum / c.n - 16 / 9) < Math.abs(best.sum / best.n - 16 / 9))) best = c;
  }
  const b = best as { n: number; sum: number };
  return { ratio: b.sum / b.n, mixed: counts.size > 1 };
}

/**
 * Construit le plan : recherche du labyrinthe, nombre d'arrêts, groupes, numérotation globale.
 * `assets` donne les dimensions (ratio) ; une asset manquante est tolérée (ratio ignoré).
 */
export function buildPlan(p: Project, assets: ReadonlyMap<string, AssetInfo>): PresentationPlan {
  const M = p.content.length;
  let groupsIds: string[][];
  let wantedK: number;
  if (p.stopsMode === 'manual') {
    const copy: Project = { ...p, groups: p.groups.map((g) => g.slice()), content: p.content.slice() };
    syncManual(copy);
    groupsIds = copy.groups;
    wantedK = groupsIds.length;
  } else {
    groupsIds = [];
    wantedK = wantedStops(M, p.settings.multiPerWall ? p.maxStops : M, effectiveMaxPerStop(p));
  }
  const search = findMaze(p.seed, wantedK);
  const C = search.capacity;
  let K: number;
  let perStopImpossible = false;
  let raisedK = false;
  if (p.stopsMode === 'manual') {
    K = Math.min(groupsIds.length, C);
  } else {
    const a = autoStopCount(M, p.settings.multiPerWall ? p.maxStops : M, C, effectiveMaxPerStop(p));
    K = a.K;
    perStopImpossible = !a.ok;
    raisedK = a.raised;
    groupsIds = autoGroups(p.content.map((r) => r.id), K);
  }
  const reducedK = wantedK > C;
  const byId = new Map(p.content.map((r) => [r.id, r] as const));

  const slides: PlanSlide[] = [];
  const push = (ref: SlideRef, role: SlideRole, stop: number, sub: number, subCount: number) => {
    slides.push({ index: slides.length, ref, role, stop, sub, subCount });
  };
  if (p.useCover && p.cover) push(p.cover, 'cover', -1, 0, 1);

  const pathIdx = selectStops(search.candidates, search.path.length, K);
  const stops: PlanStop[] = [];
  // En manuel, si K > capacité, les groupes excédentaires sont tronqués (la validation bloque le lancement).
  for (let k = 0; k < Math.min(K, pathIdx.length); k++) {
    const ids = groupsIds[k] ?? [];
    const st: PlanStop = { pathIndex: pathIdx[k], cell: search.path[pathIdx[k]], slides: [], color: legColor(k) };
    ids.forEach((id, j) => {
      const ref = byId.get(id);
      if (!ref) return;
      st.slides.push(slides.length);
      push(ref, 'content', k, j, ids.length);
    });
    stops.push(st);
  }
  if (p.closing) push(p.closing, 'closing', -1, 0, 1);

  const ratios: number[] = [];
  for (const s of slides) {
    const a = assets.get(s.ref.assetId);
    if (a && a.width > 0 && a.height > 0) ratios.push(a.width / a.height);
  }
  const { ratio, mixed } = majorityRatio(ratios);

  return {
    search,
    stops,
    slides,
    S: slides.length,
    M,
    K: stops.length,
    groups: groupsIds,
    panelRatio: ratio,
    mixedRatios: mixed,
    perStopImpossible,
    reducedK,
    wantedK,
    raisedK,
    build: buildPlanOf(p.build, search.maze),
  };
}
