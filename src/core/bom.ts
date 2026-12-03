// Nomenclature et coûts (en DH) du micromouse et du labyrinthe — logique pure, testée sous Node.
//
// Chaque ligne est un composant (ou un lot) affiché pendant la séquence d'assemblage : son prix s'ajoute
// au total et les pièces 3D associées (`parts`) apparaissent sur le robot ou dans le labyrinthe.
// Tout est modifiable dans l'interface : noms, quantités, prix, ordre, pièces 3D.

import { SIZE, NORTH, SOUTH, EAST, WEST, hasWall, idx, type Maze } from './maze.ts';

export type BomCat = 'robot' | 'maze';

/** Pièces 3D animables (robot puis labyrinthe). L'ordre fixe l'indice utilisé par les shaders. */
export const PART_KEYS = [
  'chassis', 'mcu', 'crystal', 'driver', 'imu', 'regulator', 'resistors', 'capacitors', 'transistors',
  'connectors', 'switches', 'leds', 'buzzer', 'motors', 'wheels', 'irEmitters', 'irReceivers', 'battery',
  'floor', 'posts', 'walls', 'paint',
] as const;
export type PartKey = typeof PART_KEYS[number];

export const PART_INFO: Record<PartKey, { label: string; cat: BomCat }> = {
  chassis: { label: 'Circuit imprimé (châssis)', cat: 'robot' },
  mcu: { label: 'Microcontrôleur', cat: 'robot' },
  crystal: { label: 'Quartz', cat: 'robot' },
  driver: { label: 'Driver moteurs', cat: 'robot' },
  imu: { label: 'Gyroscope (IMU)', cat: 'robot' },
  regulator: { label: 'Régulateur 3,3 V', cat: 'robot' },
  resistors: { label: 'Résistances', cat: 'robot' },
  capacitors: { label: 'Condensateurs', cat: 'robot' },
  transistors: { label: 'Transistors', cat: 'robot' },
  connectors: { label: 'Connecteurs', cat: 'robot' },
  switches: { label: 'Interrupteur et boutons', cat: 'robot' },
  leds: { label: 'LED', cat: 'robot' },
  buzzer: { label: 'Buzzer', cat: 'robot' },
  motors: { label: 'Moteurs + encodeurs', cat: 'robot' },
  wheels: { label: 'Roues', cat: 'robot' },
  irEmitters: { label: 'Émetteurs IR + supports', cat: 'robot' },
  irReceivers: { label: 'Récepteurs IR', cat: 'robot' },
  battery: { label: 'Batterie', cat: 'robot' },
  floor: { label: 'Plateau (sol)', cat: 'maze' },
  posts: { label: 'Poteaux', cat: 'maze' },
  walls: { label: 'Murs', cat: 'maze' },
  paint: { label: 'Peinture', cat: 'maze' },
};

export function partIndex(k: PartKey): number {
  return PART_KEYS.indexOf(k);
}

/** Quantité calculée d'après le labyrinthe généré (murs ou poteaux réellement présents). */
export type AutoQty = 'walls' | 'posts' | null;

export interface BomLine {
  id: string;
  name: string;
  /** Précision affichée sous le nom (référence, caractéristique). */
  detail: string;
  cat: BomCat;
  qty: number;
  auto: AutoQty;
  /** Prix unitaire (devise du projet). */
  unit: number;
  parts: PartKey[];
}

export type BuildAdvance = 'auto' | 'manual';

export interface BuildSettings {
  enabled: boolean;
  /** Avancement : automatique (stepDur secondes par composant) ou à chaque « suivant ». */
  advance: BuildAdvance;
  stepDur: number;
  currency: string;
  /** Mention affichée sous le total (source des prix…). */
  note: string;
  lines: BomLine[];
}

export const STEP_DUR_MIN = 1;
export const STEP_DUR_MAX = 15;
export const NAME_MAX = 60;
export const DETAIL_MAX = 90;
export const MAX_LINES = 60;

let lineCounter = 0;
export function newLineId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c && typeof c.randomUUID === 'function') return `b_${c.randomUUID()}`;
  lineCounter++;
  return `b_${Date.now().toString(36)}_${lineCounter}_${Math.floor(Math.random() * 1e6).toString(36)}`;
}

function line(name: string, detail: string, cat: BomCat, qty: number, unit: number, parts: PartKey[], auto: AutoQty = null): BomLine {
  return { id: newLineId(), name, detail, cat, qty, auto, unit, parts };
}

/**
 * Liste par défaut : prix RELEVÉS en décembre 2026 (boutiques marocaines en ligne, sinon prix officiels du
 * fabricant convertis à 1 USD ≈ 10,08 DH), détail et sources dans docs/BUDGET.md.
 * Robot d'après la conception Micromouse d'IEEE at UCLA (Nucleo-F411RE, L293DD, moteurs Pololu 30:1 à encodeurs,
 * capteurs IR à phototransistors, LiPo 2S). Labyrinthe 16 × 16 au format officiel (cases de 18 cm).
 */
export function defaultBomLines(): BomLine[] {
  return [
    line('Circuit imprimé (PCB) 2 couches', 'JLCPCB, lot minimum de 5, port et taxes compris (devis à confirmer)', 'robot', 1, 250, ['chassis']),
    line('Carte STM32 Nucleo-F411RE', 'Cortex-M4 100 MHz, programmateur ST-Link intégré (ElectroMaroc)', 'robot', 1, 320, ['mcu', 'crystal']),
    line('Driver moteurs L293D(D) + support', 'Double pont en H 600 mA par canal', 'robot', 1, 30, ['driver']),
    line('Régulateur 3,3 V AMS1117 / AZ1117', 'Alimente la logique depuis la batterie', 'robot', 1, 10, ['regulator']),
    line('MOSFET BS170', 'Commutation des émetteurs infrarouges (MicroPlanet)', 'robot', 4, 4, ['transistors']),
    line('Résistances et condensateurs', '≈ 16 résistances, 10 condensateurs (découplage, régulateur 10 µF / 22 µF)', 'robot', 1, 40, ['resistors', 'capacitors']),
    line('Connecteurs, interrupteur, barrettes', 'JST PH 2 broches, interrupteur à glissière, barrettes 2 × 19 hautes', 'robot', 1, 60, ['connectors', 'switches']),
    line('LED d\'état et buzzer', 'LED d\'alimentation, LED de debug, buzzer', 'robot', 1, 15, ['leds', 'buzzer']),
    line('Gyroscope MPU-6050 (recommandé)', 'Accéléromètre + gyroscope 6 axes, virages précis', 'robot', 1, 40, ['imu']),
    line('Micromoteurs Pololu 30:1 MP 6V + encodeurs', 'Réf. 2378 (24,95 $) + demi-kit encodeurs magnétiques 4760 (8,95 $ la paire)', 'robot', 2, 296, ['motors']),
    line('Supports moteurs Pololu 1086', 'Paire de supports (2,95 $)', 'robot', 1, 30, []),
    line('Roues Pololu 32 × 7 mm', 'Réf. 1088, la paire (4,45 $)', 'robot', 1, 45, ['wheels']),
    line('Émetteurs infrarouges 850-880 nm', 'LED IR 5 mm, une par capteur (MicroPlanet)', 'robot', 4, 2, ['irEmitters']),
    line('Récepteurs infrarouges (phototransistors)', 'Assortis à la longueur d\'onde des émetteurs', 'robot', 4, 3, ['irReceivers']),
    line('Batterie LiPo 2S 7,4 V', '1300 à 1500 mAh, 25C', 'robot', 1, 220, ['battery']),
    line('Chargeur équilibreur LiPo B3', 'Charge 2S / 3S en sécurité (A2itronic)', 'robot', 1, 220, []),
    line('Frais d\'importation Pololu', 'Port ≈ 25 $ + droits de douane et TVA 20 % (estimation)', 'robot', 1, 540, []),
    line('Visserie, entretoises, fils, étain', 'Montage et câblage', 'robot', 1, 50, []),
    line('Plateau de base en MDF 18 mm', 'Panneaux 122 × 244 cm, brut à peindre (≈ 114 DH/m²)', 'maze', 4, 340, ['floor']),
    line('Poteaux 12 × 12 × 50 mm', 'Tasseaux 12 × 12 recoupés, un à chaque coin de cellule', 'maze', 288, 0.6, ['posts'], 'posts'),
    line('Murs en MDF 168 × 50 × 12 mm', 'Un panneau 12 mm ≈ 300 murs ; quantité calculée sur ce labyrinthe', 'maze', 289, 0.9, ['walls'], 'walls'),
    line('Peinture', 'Sol noir mat 4 L, murs blancs 4 L, dessus rouges 1 L', 'maze', 1, 550, ['paint']),
    line('Découpe en atelier, colle, transport', '≈ 70 m de coupe, colle à bois, livraison des panneaux (devis)', 'maze', 1, 700, []),
  ];
}

export function defaultBuild(): BuildSettings {
  return {
    enabled: true,
    advance: 'auto',
    stepDur: 3,
    currency: 'DH',
    note: 'Prix relevés au Maroc en décembre 2026 (TTC) — à confirmer par devis',
    lines: defaultBomLines(),
  };
}

function clampNum(v: unknown, lo: number, hi: number, def: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(',', '.')) : NaN;
  if (!Number.isFinite(n)) return def;
  return Math.min(hi, Math.max(lo, n));
}

/** Arrondi au centime (évite 0,1 + 0,2 = 0,30000000000000004). */
export function cents(v: number): number {
  return Math.round(v * 100) / 100;
}

export function sanitizeLine(raw: unknown): BomLine | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<BomLine>;
  const name = typeof r.name === 'string' ? r.name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '';
  const parts = Array.isArray(r.parts) ? [...new Set(r.parts.filter((p): p is PartKey => (PART_KEYS as readonly string[]).includes(p as string)))] : [];
  return {
    id: typeof r.id === 'string' && r.id ? r.id : newLineId(),
    name: name || 'Composant',
    detail: typeof r.detail === 'string' ? r.detail.replace(/\s+/g, ' ').trim().slice(0, DETAIL_MAX) : '',
    cat: r.cat === 'maze' ? 'maze' : 'robot',
    qty: Math.round(clampNum(r.qty, 0, 100000, 1) * 100) / 100,
    auto: r.auto === 'walls' || r.auto === 'posts' ? r.auto : null,
    unit: cents(clampNum(r.unit, 0, 10_000_000, 0)),
    parts,
  };
}

export function sanitizeBuild(raw: unknown): BuildSettings {
  const b = defaultBuild();
  if (!raw || typeof raw !== 'object') return b;
  const r = raw as Partial<BuildSettings>;
  b.enabled = r.enabled !== false;
  b.advance = r.advance === 'manual' ? 'manual' : 'auto';
  b.stepDur = Math.round(clampNum(r.stepDur, STEP_DUR_MIN, STEP_DUR_MAX, 3) * 2) / 2;
  if (typeof r.currency === 'string') b.currency = r.currency.trim().slice(0, 8) || 'DH';
  if (typeof r.note === 'string') b.note = r.note.trim().slice(0, 120);
  if (Array.isArray(r.lines)) {
    const seen = new Set<string>();
    b.lines = [];
    for (const x of r.lines.slice(0, MAX_LINES)) {
      const l = sanitizeLine(x);
      if (!l) continue;
      if (seen.has(l.id)) l.id = newLineId();
      seen.add(l.id);
      b.lines.push(l);
    }
  }
  return b;
}

// ---------------------------------------------------------------------------
// Quantités et totaux
// ---------------------------------------------------------------------------

export interface MazeCounts {
  walls: number;
  posts: number;
}

/** Murs réellement posés (même énumération que le rendu 3D) et poteaux (17 × 17, sans celui du centre). */
export function mazeCounts(maze: Maze): MazeCounts {
  let walls = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const c = idx(x, y);
      if (hasWall(maze, c, NORTH)) walls++;
      if (y === 0 && hasWall(maze, c, SOUTH)) walls++;
      if (hasWall(maze, c, WEST)) walls++;
      if (x === SIZE - 1 && hasWall(maze, c, EAST)) walls++;
    }
  }
  return { walls, posts: (SIZE + 1) * (SIZE + 1) - 1 };
}

export function lineQty(l: BomLine, counts: MazeCounts | null): number {
  if (l.auto && counts) return counts[l.auto];
  return l.qty;
}

export function lineTotal(l: BomLine, counts: MazeCounts | null): number {
  return cents(lineQty(l, counts) * l.unit);
}

export interface BomTotals {
  robot: number;
  maze: number;
  total: number;
}

export function bomTotals(lines: readonly BomLine[], counts: MazeCounts | null): BomTotals {
  let robot = 0;
  let maze = 0;
  for (const l of lines) {
    const t = lineTotal(l, counts);
    if (l.cat === 'maze') maze += t;
    else robot += t;
  }
  return { robot: cents(robot), maze: cents(maze), total: cents(robot + maze) };
}

/** true si au moins un montant a des centimes (on affiche alors 2 décimales partout). */
export function needsDecimals(lines: readonly BomLine[], counts: MazeCounts | null): boolean {
  return lines.some((l) => Math.abs(l.unit * 100 - Math.round(l.unit) * 100) > 0.5 || Math.abs(lineTotal(l, counts) - Math.round(lineTotal(l, counts))) > 0.004);
}

/** Format français : espaces fines insécables pour les milliers, virgule décimale. Ex. « 1 455,50 DH ». */
export function formatMoney(v: number, currency: string, decimals: boolean): string {
  return `${formatNumber(v, decimals)}${currency ? ` ${currency}` : ''}`;
}

export function formatNumber(v: number, decimals: boolean): string {
  const neg = v < 0;
  const a = Math.abs(v);
  const ip = Math.floor(decimals ? a + 1e-9 : Math.round(a));
  const frac = decimals ? Math.round((a - ip) * 100) : 0;
  const intStr = String(frac >= 100 ? ip + 1 : ip).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const out = decimals ? `${intStr},${String(frac >= 100 ? 0 : frac).padStart(2, '0')}` : intStr;
  return neg ? `−${out}` : out;
}

// ---------------------------------------------------------------------------
// Séquence d'assemblage
// ---------------------------------------------------------------------------

export interface BuildStep {
  index: number;
  line: BomLine;
  qty: number;
  total: number;
  /** Cumuls après l'ajout de ce composant. */
  cumRobot: number;
  cumMaze: number;
  cumTotal: number;
}

export interface BuildPlan {
  steps: BuildStep[];
  totals: BomTotals;
  counts: MazeCounts;
  currency: string;
  decimals: boolean;
  note: string;
  /** Secondes par composant en avancement automatique (0 = au clic). */
  autoDur: number;
  /**
   * Étape d'apparition de chaque pièce 3D (indice = PART_KEYS) ; -1 = pièce non citée, présente d'emblée.
   * Une pièce citée par plusieurs lignes apparaît à la première.
   */
  firstStep: Int16Array;
  /** Une pièce du labyrinthe n'apparaît qu'avec sa ligne ; si aucune ligne « labyrinthe », il est déjà construit. */
  hasMaze: boolean;
  hasRobot: boolean;
}

export function buildPlanOf(b: BuildSettings, maze: Maze): BuildPlan | null {
  if (!b.enabled || b.lines.length === 0) return null;
  const counts = mazeCounts(maze);
  const steps: BuildStep[] = [];
  let r = 0;
  let m = 0;
  const firstStep = new Int16Array(PART_KEYS.length).fill(-1);
  b.lines.forEach((l, i) => {
    const total = lineTotal(l, counts);
    if (l.cat === 'maze') m = cents(m + total);
    else r = cents(r + total);
    steps.push({ index: i, line: l, qty: lineQty(l, counts), total, cumRobot: r, cumMaze: m, cumTotal: cents(r + m) });
    for (const p of l.parts) {
      const k = partIndex(p);
      if (firstStep[k] < 0) firstStep[k] = i;
    }
  });
  return {
    steps,
    totals: { robot: r, maze: m, total: cents(r + m) },
    counts,
    currency: b.currency,
    decimals: needsDecimals(b.lines, counts),
    note: b.note,
    autoDur: b.advance === 'auto' ? b.stepDur : 0,
    firstStep,
    hasMaze: b.lines.some((l) => l.cat === 'maze'),
    hasRobot: b.lines.some((l) => l.cat === 'robot'),
  };
}

/**
 * Cible d'assemblage de chaque pièce à l'étape `step` (0..n-1 ; n = écran du total ; -1 = rien d'assemblé).
 * 1 = posée, 0 = absente. Les pièces non citées sont toujours présentes.
 */
export function partTargets(plan: BuildPlan, step: number, out: Float32Array): Float32Array {
  for (let i = 0; i < PART_KEYS.length; i++) {
    const f = plan.firstStep[i];
    out[i] = f < 0 || f <= step ? 1 : 0;
  }
  return out;
}
