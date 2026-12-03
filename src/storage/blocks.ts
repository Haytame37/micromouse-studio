// Blocs révélables d'une slide (détection automatique sur l'image, mise en cache par asset).
// Calculé une fois, sur une version réduite (640 px de large) : rapide et indépendant du contenu.

import { detectBlocks, type RevealBlock } from '../core/reveal.ts';
import { library, decodeBitmap } from './assets.ts';

const DETECT_W = 640;
const cache = new Map<string, RevealBlock[]>();
const fills = new Map<string, string[]>();

/** Médiane de 5 pixels voisins sur une ligne (insensible aux filets de 1 px). */
function median5(d: Uint8ClampedArray, w: number, y: number, x0: number, out: number[], k: number): void {
  const v: number[] = [];
  for (let c = 0; c < 3; c++) {
    v.length = 0;
    for (let i = 0; i < 5; i++) {
      const x = Math.min(w - 1, Math.max(0, x0 + i));
      v.push(d[(y * w + x) * 4 + c]);
    }
    v.sort((a, b) => a - b);
    out[k + c] = v[2];
  }
}

/**
 * Fond reconstruit de chaque bloc (pour l'affichage plein écran) : ligne par ligne, interpolation entre
 * les bords gauche et droit du rectangle, qui ne contiennent pas d'encre.
 */
function makeFills(data: Uint8ClampedArray, w: number, h: number, blocks: readonly RevealBlock[]): string[] {
  const out: string[] = [];
  const lr = [0, 0, 0, 0, 0, 0];
  for (const b of blocks) {
    const x0 = Math.max(0, Math.floor(b.x0 * w));
    const x1 = Math.min(w, Math.ceil(b.x1 * w));
    const y0 = Math.max(0, Math.floor(b.y0 * h));
    const y1 = Math.min(h, Math.ceil(b.y1 * h));
    const bw = Math.max(1, x1 - x0);
    const bh = Math.max(1, y1 - y0);
    const c = document.createElement('canvas');
    c.width = bw;
    c.height = bh;
    const g = c.getContext('2d');
    if (!g) {
      out.push('');
      continue;
    }
    const img = g.createImageData(bw, bh);
    for (let y = 0; y < bh; y++) {
      median5(data, w, y0 + y, x0, lr, 0);
      median5(data, w, y0 + y, x1 - 5, lr, 3);
      for (let x = 0; x < bw; x++) {
        const t = bw > 1 ? x / (bw - 1) : 0;
        const s = t * t * (3 - 2 * t);
        const o = (y * bw + x) * 4;
        img.data[o] = lr[0] + (lr[3] - lr[0]) * s;
        img.data[o + 1] = lr[1] + (lr[4] - lr[1]) * s;
        img.data[o + 2] = lr[2] + (lr[5] - lr[2]) * s;
        img.data[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    out.push(c.toDataURL('image/png'));
  }
  return out;
}

/** Fonds reconstruits des blocs (data URL, même ordre que les blocs) ; null si pas encore calculés. */
export function fillsSync(assetId: string): string[] | null {
  return fills.get(assetId) ?? null;
}

const pending = new Map<string, Promise<RevealBlock[]>>();

/** Blocs déjà calculés (null si pas encore). */
export function blocksSync(assetId: string): RevealBlock[] | null {
  return cache.get(assetId) ?? null;
}

export function getBlocks(assetId: string): Promise<RevealBlock[]> {
  const c = cache.get(assetId);
  if (c) return Promise.resolve(c);
  const p = pending.get(assetId);
  if (p) return p;
  const job = (async () => {
    try {
      const blob = await library.blob(assetId);
      if (!blob) return [];
      const bmp = await decodeBitmap(blob, DETECT_W, false);
      const w = bmp.width;
      const h = bmp.height;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      if (!g) {
        bmp.close();
        return [];
      }
      g.drawImage(bmp, 0, 0);
      bmp.close();
      const data = g.getImageData(0, 0, w, h).data;
      const blocks = detectBlocks(data, w, h, { maxBlocks: 8 });
      fills.set(assetId, makeFills(data, w, h, blocks));
      return blocks;
    } catch {
      return [];
    }
  })().then((b) => {
    cache.set(assetId, b);
    pending.delete(assetId);
    return b;
  });
  pending.set(assetId, job);
  return job;
}

/** Précalcule les blocs de plusieurs slides, sans bloquer (une à la fois, pendant les temps morts). */
export async function precomputeBlocks(assetIds: readonly string[]): Promise<void> {
  for (const id of assetIds) {
    if (cache.has(id)) continue;
    await getBlocks(id);
    await new Promise((r) => setTimeout(r, 0));
  }
}
