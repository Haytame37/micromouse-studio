// Bibliothèque d'assets : métadonnées en mémoire, blobs et miniatures dans IndexedDB.

import type { AssetInfo, Project } from '../core/project.ts';
import { naturalCompare, createProject, sanitizeProject } from '../core/project.ts';
import {
  STORE_ASSETS, STORE_BLOBS, STORE_THUMBS, STORE_PROJECT, getAll, get, put, putMany, removeMany, StorageError,
} from './idb.ts';

// ---------------------------------------------------------------------------
// Projet courant : sauvegarde automatique (IndexedDB) et restauration à la réouverture.
// ---------------------------------------------------------------------------

class ProjectStore {
  project: Project = createProject();
  version = 0;
  saveState: 'saved' | 'pending' | 'error' = 'saved';
  lastError = '';
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  async load(): Promise<void> {
    const r = await get<{ id: string; data: unknown }>(STORE_PROJECT, 'current');
    this.project = sanitizeProject(r?.data ?? null);
    // première visite : seed 2026, le labyrinthe du diaporama et de la documentation de l'équipe
    this.version++;
    this.emit();
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  /** Modifie le projet, sauvegarde (différée) et notifie. */
  update(fn: (p: Project) => void): void {
    fn(this.project);
    this.version++;
    this.scheduleSave();
    this.emit();
  }

  replace(p: Project): void {
    this.project = p;
    this.version++;
    this.scheduleSave();
    this.emit();
  }

  private scheduleSave(): void {
    if (this.timer) clearTimeout(this.timer);
    this.saveState = 'pending';
    this.timer = setTimeout(() => void this.flush(), 300);
  }

  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    try {
      await put(STORE_PROJECT, { id: 'current', data: JSON.parse(JSON.stringify(this.project)) });
      this.saveState = 'saved';
      this.lastError = '';
    } catch (e) {
      this.saveState = 'error';
      this.lastError = e instanceof StorageError ? e.message : String(e);
    }
    this.emit();
  }
}

export const projectStore = new ProjectStore();

/** Asset complet tel que défini par le modèle (blob et miniature stockés à part). */
export interface Asset extends AssetMeta {
  blob: Blob;
  thumbBlob: Blob;
}

export interface AssetMeta extends AssetInfo {
  mime: string;
  /** Ordre d'import (tri stable de la bibliothèque). */
  seq: number;
  /** Couleur moyenne (sRGB, 0..255) pour la lueur du panneau. */
  avg: [number, number, number];
  /** Origine (nom du PDF, dossier) pour l'affichage. */
  source: string;
}

export const THUMB_WIDTH = 320;

type Listener = () => void;

class AssetLibrary {
  private list: AssetMeta[] = [];
  private byId = new Map<string, AssetMeta>();
  private thumbUrls = new Map<string, string>();
  private listeners = new Set<Listener>();
  private seq = 0;
  loaded = false;

  async load(): Promise<void> {
    const metas = await getAll<AssetMeta>(STORE_ASSETS);
    metas.sort((a, b) => a.seq - b.seq || naturalCompare(a.name, b.name));
    this.list = metas;
    this.byId = new Map(metas.map((m) => [m.id, m] as const));
    this.seq = metas.reduce((m, a) => Math.max(m, a.seq + 1), 0);
    this.loaded = true;
    this.emit();
  }

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  all(): readonly AssetMeta[] {
    return this.list;
  }

  get(id: string): AssetMeta | undefined {
    return this.byId.get(id);
  }

  infoMap(): Map<string, AssetInfo> {
    return this.byId as Map<string, AssetInfo>;
  }

  nextSeq(): number {
    return this.seq++;
  }

  async add(items: Array<{ meta: AssetMeta; blob: Blob; thumb: Blob }>): Promise<void> {
    if (items.length === 0) return;
    const entries: Array<{ store: string; value: unknown }> = [];
    for (const it of items) {
      entries.push({ store: STORE_ASSETS, value: it.meta });
      entries.push({ store: STORE_BLOBS, value: { id: it.meta.id, blob: it.blob } });
      entries.push({ store: STORE_THUMBS, value: { id: it.meta.id, blob: it.thumb } });
    }
    await putMany(entries);
    for (const it of items) {
      this.list.push(it.meta);
      this.byId.set(it.meta.id, it.meta);
    }
    this.emit();
  }

  async remove(ids: string[]): Promise<void> {
    await removeMany([STORE_ASSETS, STORE_BLOBS, STORE_THUMBS], ids);
    const set = new Set(ids);
    this.list = this.list.filter((a) => !set.has(a.id));
    for (const id of ids) {
      this.byId.delete(id);
      const u = this.thumbUrls.get(id);
      if (u) URL.revokeObjectURL(u);
      this.thumbUrls.delete(id);
    }
    this.emit();
  }

  async blob(id: string): Promise<Blob | null> {
    const r = await get<{ id: string; blob: Blob }>(STORE_BLOBS, id);
    return r?.blob ?? null;
  }

  async thumbBlob(id: string): Promise<Blob | null> {
    const r = await get<{ id: string; blob: Blob }>(STORE_THUMBS, id);
    return r?.blob ?? null;
  }

  /** URL objet de la miniature (créée à la demande, mise en cache : petites images). */
  async thumbUrl(id: string): Promise<string | null> {
    const cached = this.thumbUrls.get(id);
    if (cached) return cached;
    const b = await this.thumbBlob(id);
    if (!b) return null;
    const u = URL.createObjectURL(b);
    this.thumbUrls.set(id, u);
    return u;
  }

  thumbUrlSync(id: string): string | null {
    return this.thumbUrls.get(id) ?? null;
  }
}

export const library = new AssetLibrary();

// ---------------------------------------------------------------------------
// Décodage et miniatures
// ---------------------------------------------------------------------------

/** Décode une image (redimensionnée si elle dépasse maxSize) ; flipY pour les textures WebGL. */
export async function decodeBitmap(blob: Blob, maxSize = 0, flipY = false): Promise<ImageBitmap> {
  const opts: ImageBitmapOptions = { imageOrientation: flipY ? 'flipY' : 'from-image', premultiplyAlpha: 'none' };
  let bmp = await createImageBitmap(blob, opts);
  if (maxSize > 0 && (bmp.width > maxSize || bmp.height > maxSize)) {
    const k = maxSize / Math.max(bmp.width, bmp.height);
    const w = Math.max(1, Math.round(bmp.width * k));
    const h = Math.max(1, Math.round(bmp.height * k));
    bmp.close();
    bmp = await createImageBitmap(blob, { ...opts, resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
  }
  return bmp;
}

function canvas2d(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: false });
  if (!g) throw new Error('Canvas 2D indisponible');
  return { c, g };
}

export function canvasToBlob(c: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('encodage impossible'))), type, quality);
  });
}

/** Miniature 320 px de large (WebP) + couleur moyenne. */
export async function makeThumb(source: CanvasImageSource, w: number, h: number): Promise<{ thumb: Blob; avg: [number, number, number] }> {
  const tw = THUMB_WIDTH;
  const th = Math.max(1, Math.round((h / w) * tw));
  const { c, g } = canvas2d(tw, th);
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, tw, th);
  g.drawImage(source, 0, 0, tw, th);
  const thumb = await canvasToBlob(c, 'image/webp', 0.85);
  const { c: c1, g: g1 } = canvas2d(8, 8);
  g1.drawImage(c, 0, 0, 8, 8);
  const d = g1.getImageData(0, 0, 8, 8).data;
  let r = 0;
  let gg = 0;
  let b = 0;
  for (let i = 0; i < d.length; i += 4) {
    r += d[i];
    gg += d[i + 1];
    b += d[i + 2];
  }
  const n = d.length / 4;
  c1.width = 0;
  c.width = 0;
  return { thumb, avg: [Math.round(r / n), Math.round(gg / n), Math.round(b / n)] };
}

/** Image de remplacement (slide manquante ou illisible) : jamais de plantage. */
export function placeholderCanvas(name: string, w = 1920, h = 1080, reason = 'Slide introuvable'): HTMLCanvasElement {
  const { c, g } = canvas2d(w, h);
  const grd = g.createLinearGradient(0, 0, w, h);
  grd.addColorStop(0, '#2a1416');
  grd.addColorStop(1, '#141820');
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#ff5d6c';
  g.lineWidth = 12;
  g.setLineDash([40, 24]);
  g.strokeRect(40, 40, w - 80, h - 80);
  g.setLineDash([]);
  g.fillStyle = '#ff5d6c';
  g.font = `700 ${Math.round(h * 0.09)}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.fillText(`⚠ ${reason}`, w / 2, h * 0.45);
  g.fillStyle = '#e8e8ea';
  g.font = `500 ${Math.round(h * 0.05)}px system-ui, sans-serif`;
  g.fillText(name.slice(0, 60), w / 2, h * 0.58);
  return c;
}
