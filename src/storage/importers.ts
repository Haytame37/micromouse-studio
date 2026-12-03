// Import des slides : images (PNG, JPG, WebP), PDF (une slide par page), dossiers, slides de démonstration.

import { newId, naturalCompare, LEG_PALETTE } from '../core/project.ts';
import { generateMaze, solvePath, hasWall, idx, SIZE, NORTH, EAST, SOUTH, WEST } from '../core/maze.ts';
import { library, makeThumb, canvasToBlob, type AssetMeta } from './assets.ts';

export const PDF_RENDER_WIDTH = 1920;

export interface ImportProgress {
  label: string;
  done: number;
  total: number;
}

export interface ImportResult {
  added: number;
  errors: string[];
  cancelled: boolean;
}

const IMAGE_EXT = /\.(png|jpe?g|webp)$/i;
const PDF_EXT = /\.pdf$/i;
const PPT_EXT = /\.(pptx?|ppsx?|potx?|key|odp)$/i;
export const PPTX_MESSAGE = 'Exporte en PDF ou en PNG depuis PowerPoint (Fichier > Exporter).';

function mimeOf(f: File): string {
  if (f.type) return f.type;
  const n = f.name.toLowerCase();
  if (n.endsWith('.png')) return 'image/png';
  if (n.endsWith('.webp')) return 'image/webp';
  if (n.endsWith('.pdf')) return 'application/pdf';
  return 'image/jpeg';
}

function pathOf(f: File): string {
  return (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
}

/** Récupère les fichiers d'un glisser-déposer, dossiers compris (récursif). */
export async function filesFromDataTransfer(dt: DataTransfer): Promise<File[]> {
  const out: File[] = [];
  const entries: FileSystemEntry[] = [];
  for (const item of Array.from(dt.items)) {
    if (item.kind !== 'file') continue;
    const e = item.webkitGetAsEntry?.();
    if (e) entries.push(e);
    else {
      const f = item.getAsFile();
      if (f) out.push(f);
    }
  }
  const readDir = (dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> =>
    new Promise((resolve) => {
      const reader = dir.createReader();
      const acc: FileSystemEntry[] = [];
      const pump = () =>
        reader.readEntries(
          (batch) => {
            if (batch.length === 0) resolve(acc);
            else {
              acc.push(...batch);
              pump();
            }
          },
          () => resolve(acc),
        );
      pump();
    });
  const walk = async (e: FileSystemEntry, prefix: string): Promise<void> => {
    if (e.isFile) {
      const f = await new Promise<File | null>((res) => (e as FileSystemFileEntry).file(res, () => res(null)));
      if (f) {
        try {
          Object.defineProperty(f, 'webkitRelativePath', { value: prefix + f.name });
        } catch {
          /* lecture seule : on garde le nom */
        }
        out.push(f);
      }
    } else if (e.isDirectory) {
      for (const c of await readDir(e as FileSystemDirectoryEntry)) await walk(c, `${prefix}${e.name}/`);
    }
  };
  for (const e of entries) await walk(e, '');
  return out;
}

/**
 * Importe une liste de fichiers. Chaque fichier en erreur est signalé et les autres continuent.
 * Les fichiers sont triés en ordre naturel (Slide2 avant Slide10).
 */
export async function importFiles(
  files: File[],
  onProgress: (p: ImportProgress) => void,
  signal: AbortSignal,
): Promise<ImportResult> {
  const sorted = files.slice().sort((a, b) => naturalCompare(pathOf(a), pathOf(b)));
  const errors: string[] = [];
  let added = 0;
  const images = sorted.filter((f) => IMAGE_EXT.test(f.name) || /^image\/(png|jpeg|webp)$/.test(f.type));
  const total = sorted.length;
  let doneCount = 0;
  const batch: Array<{ meta: AssetMeta; blob: Blob; thumb: Blob }> = [];
  const flush = async (): Promise<number> => {
    const n = batch.length;
    if (n) await library.add(batch.splice(0));
    return n;
  };
  for (const f of sorted) {
    if (signal.aborted) break;
    const name = pathOf(f);
    onProgress({ label: name, done: doneCount, total });
    try {
      if (PPT_EXT.test(f.name)) {
        errors.push(`${name} : format PowerPoint non importé. ${PPTX_MESSAGE}`);
      } else if (images.includes(f)) {
        const item = await importImage(f, name);
        batch.push(item);
        if (batch.length >= 8) added += await flush();
      } else if (PDF_EXT.test(f.name) || f.type === 'application/pdf') {
        added += await flush();
        added += await importPdf(f, name, (d, t) => onProgress({ label: `${name} — page ${d}/${t}`, done: doneCount + (t ? d / t : 0), total }), signal, errors);
      } else if (f.name.startsWith('.') || /thumbs\.db$/i.test(f.name)) {
        /* fichiers système ignorés */
      } else {
        errors.push(`${name} : format non pris en charge (PNG, JPG, WebP ou PDF).`);
      }
    } catch (e) {
      const err = e as { quota?: boolean; message?: string };
      if (err.quota) {
        errors.push(err.message ?? 'Quota de stockage atteint.');
        break;
      }
      errors.push(`${name} : fichier illisible ou corrompu (${err.message ?? 'erreur inconnue'}).`);
    }
    doneCount++;
  }
  added += await flush();
  onProgress({ label: 'Terminé', done: total, total });
  return { added, errors, cancelled: signal.aborted };
}

async function importImage(f: File, name: string): Promise<{ meta: AssetMeta; blob: Blob; thumb: Blob }> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(f);
  } catch {
    throw new Error('image non décodable');
  }
  try {
    const { thumb, avg } = await makeThumb(bmp, bmp.width, bmp.height);
    const meta: AssetMeta = {
      id: newId('a'), name: f.name, width: bmp.width, height: bmp.height,
      mime: mimeOf(f), seq: library.nextSeq(), avg, source: name.includes('/') ? name.slice(0, name.lastIndexOf('/')) : '',
    };
    return { meta, blob: f, thumb };
  } finally {
    bmp.close();
  }
}

// ---------------------------------------------------------------------------
// PDF (pdfjs-dist servi localement : worker, polices standard, cMaps, wasm)
// ---------------------------------------------------------------------------

const fontUrls = import.meta.glob('../../node_modules/pdfjs-dist/standard_fonts/*', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const cmapUrls = import.meta.glob('../../node_modules/pdfjs-dist/cmaps/*.bcmap', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const wasmUrls = import.meta.glob('../../node_modules/pdfjs-dist/wasm/*.{wasm,js}', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

function byFileName(map: Record<string, string>): Map<string, string> {
  const m = new Map<string, string>();
  for (const [k, v] of Object.entries(map)) m.set(k.slice(k.lastIndexOf('/') + 1), v);
  return m;
}

const LOCAL_DATA: Record<string, Map<string, string>> = {
  standardFontDataUrl: byFileName(fontUrls),
  cMapUrl: byFileName(cmapUrls),
  wasmUrl: byFileName(wasmUrls),
};

/** Fabrique de données binaires pdfjs : uniquement des fichiers locaux émis par le build. */
class LocalBinaryDataFactory {
  constructor(_opts: unknown) {}
  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const url = LOCAL_DATA[kind]?.get(filename);
    if (!url) throw new Error(`donnée pdfjs locale absente : ${kind}/${filename}`);
    const r = await fetch(url);
    if (!r.ok) throw new Error(`lecture impossible : ${filename}`);
    return new Uint8Array(await r.arrayBuffer());
  }
}

type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
let pdfjsPromise: Promise<PdfJs> | null = null;

function loadPdfJs(): Promise<PdfJs> {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ]).then(([lib, worker]) => {
      lib.GlobalWorkerOptions.workerSrc = (worker as { default: string }).default;
      return lib;
    });
    pdfjsPromise.catch(() => {
      pdfjsPromise = null;
    });
  }
  return pdfjsPromise;
}

async function importPdf(
  f: File,
  name: string,
  onPage: (done: number, total: number) => void,
  signal: AbortSignal,
  errors: string[],
): Promise<number> {
  const pdfjs = await loadPdfJs();
  const data = new Uint8Array(await f.arrayBuffer());
  const task = pdfjs.getDocument({
    data,
    BinaryDataFactory: LocalBinaryDataFactory,
    useWorkerFetch: false,
    cMapPacked: true,
    isEvalSupported: false,
    enableXfa: false,
    standardFontDataUrl: 'local/',
    cMapUrl: 'local/',
    wasmUrl: 'local/',
  } as Parameters<PdfJs['getDocument']>[0]);
  const onAbort = () => void task.destroy();
  signal.addEventListener('abort', onAbort);
  let added = 0;
  try {
    let doc;
    try {
      doc = await task.promise;
    } catch (e) {
      if (signal.aborted) return 0;
      const msg = (e as Error).name === 'PasswordException' ? 'PDF protégé par mot de passe' : 'PDF illisible ou corrompu';
      throw new Error(msg);
    }
    const total = doc.numPages;
    const base = f.name.replace(/\.pdf$/i, '');
    const canvas = document.createElement('canvas');
    for (let i = 1; i <= total; i++) {
      if (signal.aborted) break;
      onPage(i - 1, total);
      try {
        const page = await doc.getPage(i);
        const vp0 = page.getViewport({ scale: 1 });
        const scale = PDF_RENDER_WIDTH / vp0.width;
        const vp = page.getViewport({ scale });
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) throw new Error('canvas indisponible');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, canvas, viewport: vp } as Parameters<typeof page.render>[0]).promise;
        const blob = await canvasToBlob(canvas, 'image/png');
        const { thumb, avg } = await makeThumb(canvas, canvas.width, canvas.height);
        const pageName = `${base} — p${String(i).padStart(String(total).length, '0')}.png`;
        await library.add([{
          meta: {
            id: newId('a'), name: pageName, width: canvas.width, height: canvas.height,
            mime: 'image/png', seq: library.nextSeq(), avg, source: name,
          },
          blob,
          thumb,
        }]);
        added++;
        page.cleanup();
      } catch (e) {
        if (signal.aborted) break;
        const err = e as { quota?: boolean; message?: string };
        if (err.quota) throw e;
        errors.push(`${name}, page ${i} : rendu impossible (${err.message ?? 'erreur'}).`);
      }
    }
    onPage(total, total);
    canvas.width = 0;
    await task.destroy();
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
  return added;
}

// ---------------------------------------------------------------------------
// Slides de démonstration (générées par canvas, thème Micromouse)
// ---------------------------------------------------------------------------

type DemoKind = 'title' | 'bullets' | 'diagram' | 'bars' | 'line' | 'flood' | 'specs' | 'maze' | 'end';
interface DemoSlide {
  kind: DemoKind;
  title: string;
  sub?: string;
  items?: string[];
  pairs?: Array<[string, string]>;
  data?: number[];
  labels?: string[];
}

const DEMO: DemoSlide[] = [
  { kind: 'title', title: 'Micromouse', sub: 'Un robot autonome face au labyrinthe' },
  { kind: 'maze', title: 'Le défi', items: ['Labyrinthe 16 × 16, cellules de 180 mm', 'Départ dans un coin, murs sur trois côtés', 'Arrivée : zone centrale 2 × 2, une seule entrée', 'Le robot explore, cartographie, puis fonce'] },
  { kind: 'diagram', title: 'Architecture du robot' },
  { kind: 'specs', title: 'Alimentation', pairs: [['Batterie', '2 cellules LiPo 3,7 V'], ['Capacité', '1200 mAh, 1 A continu'], ['Tension max', '8,4 V (2 × 4,2 V)'], ['Seuil bas conseillé', '3,4 V par cellule'], ['Régulateur', 'AZ1117 → rail 3V3'], ['Découplage', '10 µF + 22 µF (MLCC 0805)']] },
  { kind: 'specs', title: 'Moteurs et encodeurs', pairs: [['Moteurs', 'Micro-moteurs CC à réducteur'], ['Rapport', '30:1 (20:1 ou 10:1 possibles)'], ['Encodeurs', 'Magnétiques, 2 capteurs Hall à 90°'], ['Résolution', '12 impulsions / tour moteur'], ['Roue', '360 impulsions / tour'], ['Pilote', 'Double pont en H L293DD']] },
  { kind: 'bullets', title: 'Capteurs infrarouges', items: ['4 émetteurs IR 880 nm (angle 15°)', '4 phototransistors à filtre lumière du jour', 'Un émetteur allumé à la fois', 'Lecture ADC 12 bits : 0 à 4095', 'Moyenne par DMA en tampon circulaire'] },
  { kind: 'bullets', title: 'Microcontrôleur', items: ['STM32 (cœur Cortex-M4, boîtier LQFP64)', 'Boucle de commande toutes les 1 ms (SysTick)', 'PWM moteurs à 5 kHz (TIM4, 4 canaux)', 'Encodeurs en mode quadrature (TIM1, TIM2)', 'Programmation SWD : SWCLK, SWDIO, NRST'] },
  { kind: 'line', title: 'Commande PID : réglage', sub: 'Augmenter kP jusqu\'à l\'oscillation, puis ajouter kD', data: [0, 0.35, 0.72, 0.98, 1.12, 1.15, 1.08, 1.01, 0.98, 0.99, 1.0, 1.0] },
  { kind: 'bullets', title: 'Virages', items: ['Virage sur place : 90° mesurés en impulsions', 'Corrections bornées (vitesse max 0,8, angle ±0,3)', 'Sans bornes : dépassement et sifflement des moteurs', 'Virages lissés en course rapide'] },
  { kind: 'flood', title: 'Algorithme Floodfill', sub: 'Distance au centre : 0 dans la zone d\'arrivée, +1 par cellule' },
  { kind: 'bullets', title: 'Exploration', items: ['Lire les murs avec les capteurs IR', 'Mettre à jour la carte des murs', 'Recalculer les distances (file circulaire de 512)', 'Avancer vers la cellule voisine la plus proche du but', 'Bonus : retour au départ en prenant le départ comme but'] },
  { kind: 'bars', title: 'Course rapide : temps par essai', data: [38.2, 24.6, 17.9, 14.1, 12.4], labels: ['Explo.', 'Essai 1', 'Essai 2', 'Essai 3', 'Essai 4'] },
  { kind: 'line', title: 'Profil de vitesse trapézoïdal', sub: 'Accélération bornée à chaque milliseconde', data: [0, 0.3, 0.6, 0.9, 1, 1, 1, 1, 1, 0.7, 0.4, 0.1, 0] },
  { kind: 'bullets', title: 'Leçons apprises', items: ['Mesurer avant de régler', 'Capteurs : calibrer selon l\'éclairage de la salle', 'Batterie : surveiller la tension en continu', 'Simuler l\'algorithme avant de l\'embarquer'] },
  { kind: 'end', title: 'Merci !', sub: 'Questions ?' },
];

function demoSlide(i: number, n: number): DemoSlide {
  if (i === 0) return DEMO[0];
  if (i === n - 1) return DEMO[DEMO.length - 1];
  const body = DEMO.slice(1, -1);
  const base = body[(i - 1) % body.length];
  const round = Math.floor((i - 1) / body.length);
  return round === 0 ? base : { ...base, title: `${base.title} (${round + 1})` };
}

const W = 1920;
const H = 1080;

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function drawMaze(g: CanvasRenderingContext2D, x: number, y: number, size: number, seed: number, accent: string): void {
  const m = generateMaze(seed);
  const path = solvePath(m);
  const c = size / SIZE;
  g.fillStyle = '#0b0e12';
  g.fillRect(x, y, size, size);
  g.fillStyle = 'rgba(53,211,192,0.18)';
  g.fillRect(x + 7 * c, y + (SIZE - 9) * c, 2 * c, 2 * c);
  g.strokeStyle = accent;
  g.lineWidth = c * 0.28;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  path.forEach((p, k) => {
    const px = x + ((p % SIZE) + 0.5) * c;
    const py = y + (SIZE - Math.floor(p / SIZE) - 0.5) * c;
    if (k === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  });
  g.stroke();
  g.strokeStyle = '#f2efe6';
  g.lineWidth = Math.max(2, c * 0.12);
  g.lineCap = 'square';
  g.beginPath();
  for (let yy = 0; yy < SIZE; yy++) {
    for (let xx = 0; xx < SIZE; xx++) {
      const cell = idx(xx, yy);
      const X = x + xx * c;
      const Y = y + (SIZE - 1 - yy) * c;
      if (hasWall(m, cell, NORTH)) { g.moveTo(X, Y); g.lineTo(X + c, Y); }
      if (hasWall(m, cell, WEST)) { g.moveTo(X, Y); g.lineTo(X, Y + c); }
      if (yy === 0 && hasWall(m, cell, SOUTH)) { g.moveTo(X, Y + c); g.lineTo(X + c, Y + c); }
      if (xx === SIZE - 1 && hasWall(m, cell, EAST)) { g.moveTo(X + c, Y); g.lineTo(X + c, Y + c); }
    }
  }
  g.stroke();
  g.fillStyle = '#e8333d';
  for (let yy = 0; yy <= SIZE; yy++) for (let xx = 0; xx <= SIZE; xx++) g.fillRect(x + xx * c - c * 0.07, y + yy * c - c * 0.07, c * 0.14, c * 0.14);
}

function renderDemo(g: CanvasRenderingContext2D, i: number, n: number): void {
  const s = demoSlide(i, n);
  const accent = LEG_PALETTE[i % LEG_PALETTE.length];
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#141a22');
  bg.addColorStop(1, '#0b0e13');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // trame discrète
  g.strokeStyle = 'rgba(255,255,255,0.035)';
  g.lineWidth = 1;
  for (let x = 0; x <= W; x += 60) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let y = 0; y <= H; y += 60) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  const footer = () => {
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.font = '500 30px system-ui, "Segoe UI", sans-serif';
    g.fillText('Micromouse Studio · démo', 96, H - 56);
    g.textAlign = 'right';
    g.fillText(`${i + 1} / ${n}`, W - 96, H - 56);
    g.textAlign = 'left';
  };
  if (s.kind === 'title' || s.kind === 'end') {
    g.fillStyle = accent;
    g.fillRect(96, 330, 14, 330);
    g.fillStyle = '#f4f6f8';
    g.font = '800 150px system-ui, "Segoe UI", sans-serif';
    g.fillText(s.title, 150, 470, 980);
    g.fillStyle = 'rgba(244,246,248,0.75)';
    g.font = '500 56px system-ui, "Segoe UI", sans-serif';
    // sous-titre sur deux lignes au besoin (ne doit pas passer sous le labyrinthe à droite)
    const words = (s.sub ?? '').split(' ');
    const lines: string[] = [];
    for (const w of words) {
      const cur = lines.length ? lines[lines.length - 1] : '';
      if (lines.length && g.measureText(`${cur} ${w}`).width <= 960) lines[lines.length - 1] = `${cur} ${w}`;
      else lines.push(w);
    }
    lines.slice(0, 2).forEach((l, k) => g.fillText(l, 156, 575 + k * 68, 960));
    drawMaze(g, 1180, 250, 560, 7 + i, accent);
    footer();
    return;
  }
  // en-tête
  g.fillStyle = accent;
  g.fillRect(96, 110, 120, 10);
  g.fillStyle = '#f4f6f8';
  g.font = '750 84px system-ui, "Segoe UI", sans-serif';
  g.fillText(s.title, 96, 220);
  if (s.sub) {
    g.fillStyle = 'rgba(244,246,248,0.65)';
    g.font = '500 40px system-ui, "Segoe UI", sans-serif';
    g.fillText(s.sub, 100, 285);
  }
  const top = s.sub ? 360 : 320;
  switch (s.kind) {
    case 'bullets':
    case 'maze': {
      const items = s.items ?? [];
      const maxW = s.kind === 'maze' ? 980 : 1600;
      g.font = '500 50px system-ui, "Segoe UI", sans-serif';
      items.forEach((t, k) => {
        const y = top + 40 + k * 118;
        g.fillStyle = LEG_PALETTE[(i + k + 1) % LEG_PALETTE.length];
        roundRect(g, 100, y - 34, 34, 34, 8);
        g.fill();
        g.fillStyle = '#e9edf1';
        g.fillText(t, 170, y, maxW);
      });
      if (s.kind === 'maze') drawMaze(g, 1260, 300, 560, 2026, accent);
      break;
    }
    case 'specs': {
      const pairs = s.pairs ?? [];
      pairs.forEach(([k, v], j) => {
        const col = j % 2;
        const row = Math.floor(j / 2);
        const x = 100 + col * 870;
        const y = top + row * 200;
        g.fillStyle = 'rgba(255,255,255,0.05)';
        roundRect(g, x, y, 820, 160, 22);
        g.fill();
        g.fillStyle = accent;
        g.fillRect(x, y + 24, 8, 112);
        g.fillStyle = 'rgba(233,237,241,0.6)';
        g.font = '600 34px system-ui, "Segoe UI", sans-serif';
        g.fillText(k.toUpperCase(), x + 40, y + 62);
        g.fillStyle = '#f4f6f8';
        g.font = '600 48px system-ui, "Segoe UI", sans-serif';
        g.fillText(v, x + 40, y + 124, 760);
      });
      break;
    }
    case 'diagram': {
      const boxes: Array<[string, number, number, string]> = [
        ['LiPo 2S', 120, 420, '#ffb340'], ['3V3', 520, 420, '#f5e050'], ['STM32', 920, 420, '#4aa8ff'],
        ['L293DD', 1340, 300, '#ff5d6c'], ['Moteurs', 1340, 560, '#ff8a4f'], ['Capteurs IR', 920, 720, '#35d3c0'], ['Encodeurs', 1340, 800, '#8f7bff'],
      ];
      const center = (b: [string, number, number, string]) => [b[1] + 160, b[2] + 70] as const;
      const link = (a: number, b: number) => {
        const [x1, y1] = center(boxes[a]);
        const [x2, y2] = center(boxes[b]);
        g.strokeStyle = 'rgba(233,237,241,0.5)';
        g.lineWidth = 6;
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.stroke();
      };
      link(0, 1); link(1, 2); link(2, 3); link(3, 4); link(2, 5); link(4, 6); link(6, 2); link(0, 3);
      for (const b of boxes) {
        g.fillStyle = '#1b222c';
        roundRect(g, b[1], b[2], 320, 140, 24);
        g.fill();
        g.strokeStyle = b[3];
        g.lineWidth = 6;
        g.stroke();
        g.fillStyle = '#f4f6f8';
        g.font = '700 46px system-ui, "Segoe UI", sans-serif';
        g.textAlign = 'center';
        g.fillText(b[0], b[1] + 160, b[2] + 86);
        g.textAlign = 'left';
      }
      break;
    }
    case 'bars': {
      const data = s.data ?? [];
      const max = Math.max(...data);
      const bw = 1500 / data.length;
      data.forEach((v, k) => {
        const h = (v / max) * 520;
        const x = 160 + k * bw;
        g.fillStyle = LEG_PALETTE[(k + 3) % LEG_PALETTE.length];
        roundRect(g, x + 30, 920 - h, bw - 60, h, 14);
        g.fill();
        g.fillStyle = '#f4f6f8';
        g.font = '700 44px system-ui, "Segoe UI", sans-serif';
        g.textAlign = 'center';
        g.fillText(`${v.toFixed(1).replace('.', ',')} s`, x + bw / 2, 900 - h);
        g.fillStyle = 'rgba(233,237,241,0.7)';
        g.font = '500 36px system-ui, "Segoe UI", sans-serif';
        g.fillText(s.labels?.[k] ?? '', x + bw / 2, 975);
        g.textAlign = 'left';
      });
      break;
    }
    case 'line': {
      const data = s.data ?? [];
      const x0 = 180;
      const y0 = 930;
      const w = 1560;
      const h = 500;
      g.strokeStyle = 'rgba(233,237,241,0.35)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x0, y0 - h - 40);
      g.lineTo(x0, y0);
      g.lineTo(x0 + w, y0);
      g.stroke();
      g.setLineDash([16, 14]);
      g.beginPath();
      g.moveTo(x0, y0 - h / 1.2);
      g.lineTo(x0 + w, y0 - h / 1.2);
      g.stroke();
      g.setLineDash([]);
      g.strokeStyle = accent;
      g.lineWidth = 10;
      g.lineJoin = 'round';
      g.beginPath();
      data.forEach((v, k) => {
        const x = x0 + (k / (data.length - 1)) * w;
        const y = y0 - (v / 1.2) * h;
        if (k === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      });
      g.stroke();
      break;
    }
    case 'flood': {
      const m = generateMaze(11);
      const dist = new Int32Array(SIZE * SIZE).fill(-1);
      const q: number[] = [];
      for (const [x, y] of [[7, 7], [8, 7], [7, 8], [8, 8]]) {
        dist[idx(x, y)] = 0;
        q.push(idx(x, y));
      }
      for (let h = 0; h < q.length; h++) {
        const c = q[h];
        const x = c % SIZE;
        const y = Math.floor(c / SIZE);
        const nb: Array<[number, number, number]> = [[x, y + 1, NORTH], [x + 1, y, EAST], [x, y - 1, SOUTH], [x - 1, y, WEST]];
        for (const [nx, ny, d] of nb) {
          if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE || hasWall(m, c, d)) continue;
          const n2 = idx(nx, ny);
          if (dist[n2] < 0) {
            dist[n2] = dist[c] + 1;
            q.push(n2);
          }
        }
      }
      const maxD = Math.max(...dist);
      const size = 640;
      const c = size / SIZE;
      const ox = 1180;
      const oy = 330;
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          const v = dist[idx(x, y)];
          const t = v / maxD;
          g.fillStyle = `hsl(${170 - t * 170}, 70%, ${22 + (1 - t) * 30}%)`;
          g.fillRect(ox + x * c, oy + (SIZE - 1 - y) * c, c - 2, c - 2);
          g.fillStyle = 'rgba(255,255,255,0.85)';
          g.font = `600 ${Math.round(c * 0.42)}px system-ui, sans-serif`;
          g.textAlign = 'center';
          g.fillText(String(v), ox + x * c + c / 2, oy + (SIZE - 1 - y) * c + c * 0.64);
          g.textAlign = 'left';
        }
      }
      g.fillStyle = '#e9edf1';
      g.font = '500 46px system-ui, "Segoe UI", sans-serif';
      ['BFS depuis le but', 'Murs horizontaux et verticaux', 'Tableau des distances', 'Code en C, pas en C++'].forEach((t, k) => {
        g.fillStyle = LEG_PALETTE[(k + 5) % LEG_PALETTE.length];
        g.fillRect(100, top + 6 + k * 120, 26, 26);
        g.fillStyle = '#e9edf1';
        g.fillText(t, 160, top + 34 + k * 120, 940);
      });
      break;
    }
    default:
      break;
  }
  footer();
}

/** Génère N slides propres (2 à 60) pour tester sans fichiers. */
export async function generateDemoSlides(n: number, onProgress: (p: ImportProgress) => void, signal: AbortSignal): Promise<ImportResult> {
  const count = Math.max(2, Math.min(60, Math.round(n)));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d', { alpha: false });
  if (!g) return { added: 0, errors: ['Canvas 2D indisponible.'], cancelled: false };
  let added = 0;
  const errors: string[] = [];
  const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');
  for (let i = 0; i < count; i++) {
    if (signal.aborted) break;
    onProgress({ label: `Slide de démonstration ${i + 1}/${count}`, done: i, total: count });
    try {
      g.clearRect(0, 0, W, H);
      renderDemo(g, i, count);
      const blob = await canvasToBlob(canvas, 'image/png');
      const { thumb, avg } = await makeThumb(canvas, W, H);
      await library.add([{
        meta: {
          id: newId('a'), name: `Démo ${String(i + 1).padStart(2, '0')} — ${demoSlide(i, count).title}.png`,
          width: W, height: H, mime: 'image/png', seq: library.nextSeq(), avg, source: `démo-${stamp}`,
        },
        blob,
        thumb,
      }]);
      added++;
    } catch (e) {
      const err = e as { quota?: boolean; message?: string };
      errors.push(err.message ?? 'erreur de génération');
      if (err.quota) break;
    }
  }
  canvas.width = 0;
  onProgress({ label: 'Terminé', done: count, total: count });
  return { added, errors, cancelled: signal.aborted };
}
