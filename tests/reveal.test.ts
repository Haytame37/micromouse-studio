import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectBlocks } from '../src/core/reveal.ts';

type Rect = [number, number, number, number, [number, number, number], boolean?];

/**
 * Image synthétique : fond + rectangles. Par défaut un rectangle imite une ligne de texte (encre une colonne sur
 * deux : comme des lettres, le fond reste majoritaire sur la ligne) ; `solid` = aplat (bandeau, barre latérale).
 */
function img(w: number, h: number, bg: [number, number, number], rects: Rect[]): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) d.set([bg[0], bg[1], bg[2], 255], i * 4);
  for (const [x0, y0, x1, y1, c, solid] of rects) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (solid || x % 4 < 2) d.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
  }
  return d;
}

test('titre + 3 puces → 3 blocs révélables, masques couleur du fond', () => {
  const W = 640;
  const H = 360;
  const ink: [number, number, number] = [20, 20, 30];
  const rects: Rect[] = [
    [40, 20, 600, 60, ink], // titre
    [60, 100, 400, 112, ink], [60, 116, 380, 128, ink], // puce 1 sur deux lignes
    [60, 170, 500, 182, ink],
    [60, 240, 450, 252, ink],
  ];
  const b = detectBlocks(img(W, H, [250, 250, 245], rects), W, H);
  assert.equal(b.length, 3);
  assert.ok(b[0].y0 * H <= 100 && b[0].y1 * H >= 128);
  assert.ok(b[0].y0 * H > 60, 'le titre reste visible');
  for (const x of b) assert.deepEqual(x.bg, [250, 250, 245]);
  assert.ok(b[1].y0 >= b[0].y1 - 1e-9, 'blocs ordonnés sans chevauchement');
});

test('barre latérale colorée et pied de page : ni masqués ni comptés', () => {
  const W = 640;
  const H = 360;
  const ink: [number, number, number] = [255, 255, 255];
  const rects: Rect[] = [
    [0, 0, 90, 360, [30, 60, 140], true], // barre latérale pleine hauteur
    [120, 24, 560, 62, ink],
    [130, 110, 520, 124, ink],
    [130, 180, 520, 194, ink],
    [500, 336, 620, 348, ink], // numéro de page
  ];
  const b = detectBlocks(img(W, H, [16, 18, 24], rects), W, H);
  assert.equal(b.length, 2);
  for (const x of b) assert.ok(x.x0 * W > 90, 'la barre latérale n\'est pas masquée');
});

test('photo pleine page ou slide à un seul bloc : pas de révélation', () => {
  const W = 200;
  const H = 120;
  const noise = new Uint8ClampedArray(W * H * 4);
  let a = 1;
  for (let i = 0; i < noise.length; i++) {
    a = (a * 1103515245 + 12345) & 0x7fffffff;
    noise[i] = i % 4 === 3 ? 255 : a % 256;
  }
  assert.deepEqual(detectBlocks(noise, W, H), []);
  const one = img(W, H, [255, 255, 255], [[20, 40, 180, 80, [0, 0, 0]]] as Rect[]);
  assert.deepEqual(detectBlocks(one, W, H), []);
});

test('au plus maxBlocks blocs (les plus proches sont fusionnés)', () => {
  const W = 400;
  const H = 600;
  const rects: Rect[] = [[20, 10, 380, 30, [0, 0, 0]]];
  for (let i = 0; i < 12; i++) rects.push([30, 60 + i * 42, 300, 72 + i * 42, [0, 0, 0]]);
  const b = detectBlocks(img(W, H, [255, 255, 255], rects), W, H, { maxBlocks: 5 });
  assert.equal(b.length, 5);
});

test('barre d\'accent fine au-dessus du titre : rattachée au titre (toujours visible)', () => {
  const W = 640;
  const H = 360;
  const ink: [number, number, number] = [240, 240, 240];
  const rects: Rect[] = [
    [40, 26, 100, 31, [255, 180, 60], true], // barre d'accent (5 px)
    [40, 38, 400, 64, ink], // titre
    [60, 110, 500, 122, ink],
    [60, 170, 500, 182, ink],
  ];
  const b = detectBlocks(img(W, H, [16, 18, 24], rects), W, H);
  assert.equal(b.length, 2);
  assert.ok(b[0].y0 * H > 64, 'le titre n\'est pas un bloc révélable');
});

test('masque : couleur dominante du fond, sans l\'anticrénelage', () => {
  const W = 640;
  const H = 360;
  const rects: Rect[] = [
    [40, 20, 600, 60, [0, 0, 0]],
    [60, 100, 400, 112, [0, 0, 0]], [61, 99, 401, 113, [120, 120, 120]], // halo gris (anticrénelage)
    [60, 170, 500, 182, [0, 0, 0]],
  ];
  const b = detectBlocks(img(W, H, [250, 250, 245], rects), W, H);
  assert.equal(b.length, 2);
  assert.deepEqual(b[0].bg, [250, 250, 245]);
  assert.deepEqual(b[0].bg2, [250, 250, 245]);
});
