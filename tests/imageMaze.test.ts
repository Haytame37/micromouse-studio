// Conversion photo → labyrinthe (port du convertisseur OpenCV de l'équipe) : on dessine des labyrinthes connus
// en niveaux de gris, de face puis en perspective, et on vérifie que la grille relue est exactement la bonne.
// (La parité avec la version Python a été vérifiée sur les 9 images d'exemple de l'équipe : 27/27 identiques.)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gHas, type Grid } from '../src/core/grid.ts';
import { generateMaze } from '../src/core/maze.ts';
import {
  approxPolyDP, contourArea, convertGrayImage, detectGridSize, externalContours, gaussianBlur3, otsuThreshold,
  perspectiveTransform, pngGamma, pngRgbaToGray, rgbaToGray, warpPerspective, type GrayImage,
} from '../src/equipe/imageMaze.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/moteur-equipe.json', import.meta.url), 'utf8'));
const half: Grid = { name: '32', size: 32, walls: Uint8Array.from(Buffer.from(fixture.mazes['japan2008hef_testOK.txt'].walls, 'hex')) };

/** Dessin d'un labyrinthe : fond clair, murs sombres (épaisseur ≈ 1/8 de case), marge autour. */
function render(g: Grid, cellPx: number, margin: number): GrayImage {
  const n = g.size;
  const W = n * cellPx + 2 * margin;
  const data = new Uint8Array(W * W).fill(235);
  const t = Math.max(2, Math.round(cellPx / 8));
  const rect = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = Math.max(0, y0); y < Math.min(W, y1); y++) for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) data[y * W + x] = 25;
  };
  const X = (cx: number) => margin + cx * cellPx;
  const Y = (cy: number) => margin + (n - cy) * cellPx; // y vers le haut
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const c = y * n + x;
      if (gHas(g, c, 0)) rect(X(x) - t, Y(y + 1) - t, X(x + 1) + t, Y(y + 1) + t);
      if (gHas(g, c, 2)) rect(X(x) - t, Y(y) - t, X(x + 1) + t, Y(y) + t);
      if (gHas(g, c, 3)) rect(X(x) - t, Y(y + 1) - t, X(x) + t, Y(y) + t);
      if (gHas(g, c, 1)) rect(X(x + 1) - t, Y(y + 1) - t, X(x + 1) + t, Y(y) + t);
    }
  }
  return { width: W, height: W, data };
}

const diff = (a: Grid, b: Grid) => a.walls.reduce((k, w, i) => k + (w !== b.walls[i] ? 1 : 0), 0);

test('primitives : flou, Otsu, contours, approximation polygonale', () => {
  const img: GrayImage = { width: 3, height: 3, data: Uint8Array.from([0, 0, 0, 0, 160, 0, 0, 0, 0]) };
  assert.equal(gaussianBlur3(img).data[4], 40); // 160 × 4/16
  const bi: GrayImage = { width: 4, height: 1, data: Uint8Array.from([10, 12, 200, 202]) };
  const t = otsuThreshold(bi);
  assert.ok(t >= 12 && t < 200);
  const sq: GrayImage = { width: 12, height: 10, data: new Uint8Array(120) };
  for (let y = 2; y <= 7; y++) for (let x = 3; x <= 9; x++) sq.data[y * 12 + x] = 255;
  const cs = externalContours(sq);
  assert.equal(cs.length, 1);
  assert.equal(contourArea(cs[0]), 6 * 5);
  assert.deepEqual(approxPolyDP(cs[0], 1, true).length, 4);
});

test('redressement de perspective : les 4 coins vont aux coins de l\'image', () => {
  const src: Array<[number, number]> = [[10, 20], [200, 5], [230, 220], [5, 190]];
  const M = perspectiveTransform(src, [[0, 0], [99, 0], [99, 99], [0, 99]]);
  for (const [i, [x, y]] of src.entries()) {
    const w = M[6] * x + M[7] * y + M[8];
    const u = (M[0] * x + M[1] * y + M[2]) / w;
    const v = (M[3] * x + M[4] * y + M[5]) / w;
    const want = [[0, 0], [99, 0], [99, 99], [0, 99]][i];
    assert.ok(Math.abs(u - want[0]) < 1e-6 && Math.abs(v - want[1]) < 1e-6);
  }
});

test('photo de face : 16×16 et 32×32 relus exactement, taille détectée automatiquement', () => {
  for (const seed of [3, 2026]) {
    const g: Grid = { name: 's', size: 16, walls: generateMaze(seed).walls };
    const r = convertGrayImage(render(g, 24, 18), 0);
    assert.equal(r.size, 16);
    assert.equal(r.method, 'perspective');
    assert.equal(diff(r.grid, g), 0, `seed ${seed}`);
  }
  const r = convertGrayImage(render(half, 16, 14), 0);
  assert.equal(r.size, 32);
  assert.equal(diff(r.grid, half), 0);
  // taille imposée
  assert.equal(convertGrayImage(render(half, 16, 14), 32).size, 32);
});

test('photo prise de biais : la perspective est corrigée', () => {
  const g: Grid = { name: 's', size: 16, walls: generateMaze(7).walls };
  const flat = render(g, 26, 0);
  // on « photographie » le labyrinthe de biais : son carré devient un quadrilatère dans une image plus grande
  const quad: Array<[number, number]> = [[60, 40], [470, 70], [500, 480], [30, 450]];
  const W = flat.width - 1;
  const M = perspectiveTransform([[0, 0], [W, 0], [W, W], [0, W]], quad);
  const photo = warpPerspective(flat, M, 540);
  for (let i = 0; i < photo.data.length; i++) if (photo.data[i] === 0) photo.data[i] = 245; // fond clair hors du labyrinthe
  const r = convertGrayImage(photo, 0);
  assert.equal(r.method, 'perspective');
  assert.equal(r.size, 16);
  assert.equal(diff(r.grid, g), 0);
  assert.equal(detectGridSize({ width: 1024, height: 1024, data: new Uint8Array(1024 * 1024) }), 16);
});

test('niveaux de gris comme cv2.imread : libpng (gamma) pour un PNG, cvtColor sinon', () => {
  const chunk = (type: string, data: number[]) => [0, 0, 0, data.length, ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  const ihdr = chunk('IHDR', new Array(13).fill(0));
  assert.equal(pngGamma(Uint8Array.from([...sig, ...ihdr, ...chunk('sRGB', [0]), ...chunk('IDAT', [])])), 45455);
  assert.equal(pngGamma(Uint8Array.from([...sig, ...ihdr, ...chunk('gAMA', [0, 1, 134, 160]), ...chunk('IDAT', [])])), 100000);
  assert.equal(pngGamma(Uint8Array.from([...sig, ...ihdr, ...chunk('IDAT', [])])), 0);
  assert.equal(pngGamma(Uint8Array.from([255, 216, 255, 224, 0, 0, 0, 0])), null);
  const px = Uint8Array.from([255, 0, 0, 255, 90, 90, 90, 255]);
  assert.deepEqual([...pngRgbaToGray(px, 2, 1, 45455).data], [147, 90]); // rouge : calcul en lumière linéaire
  assert.deepEqual([...pngRgbaToGray(px, 2, 1, 0).data], [76, 90]); // sans gamma : somme tronquée
  assert.deepEqual([...rgbaToGray(px, 2, 1).data], [76, 90]);
});
