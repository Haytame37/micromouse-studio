// Conversion photo / capture d'écran → labyrinthe : port en TypeScript (sans OpenCV) du convertisseur de l'équipe,
// `final-project/micromouse-app/backend/engine/image_converter.py` (application de simulation de l'équipe).
//
// Même chaîne que l'original : flou gaussien 3×3 → seuil d'Otsu → plus grand contour externe → approximation
// polygonale → redressement en perspective (1024 px) → détection automatique 16×16 / 32×32 → lecture de chaque
// bord de case dans une bande. Les primitives OpenCV utilisées sont réécrites ici en suivant leurs définitions
// (arrondis entiers compris) ; tests/imageMaze.test.ts vérifie la reconstruction sur des images générées.
//
// Module pur (aucun accès au DOM) : l'image arrive déjà en niveaux de gris.

import type { Grid } from '../core/grid.ts';

export interface GrayImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface ImageConversion {
  size: number;
  grid: Grid;
  /** image redressée (1024 × 1024), pour la vérification visuelle des murs */
  warped: GrayImage;
  /** murs détectés, [x][y] = [N, E, S, O] — même repère que le moteur (y vers le haut) */
  cells: boolean[][][];
  /** chemin suivi : 'perspective' (contour à 4 coins), 'crop' (rectangle englobant) ou 'resize' (image entière) */
  method: 'perspective' | 'crop' | 'resize';
}

const WARP = 1024;

/** Gris OpenCV (BGR2GRAY, utilisé pour le BMP) à partir de RGBA : Y = 0,299 R + 0,587 G + 0,114 B, en virgule fixe. */
export function rgbaToGray(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): GrayImage {
  const data = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < data.length; i++, p += 4) data[i] = (rgba[p] * 4899 + rgba[p + 1] * 9617 + rgba[p + 2] * 1868 + 8192) >> 14;
  return { width, height, data };
}

/**
 * Gamma déclaré par un fichier PNG (chunk gAMA, ×100 000 ; sRGB = 45 455), 0 s'il n'en déclare pas,
 * null si les octets ne sont pas un PNG.
 */
export function pngGamma(bytes: Uint8Array): number | null {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 8 || sig.some((v, i) => bytes[i] !== v)) return null;
  const u32 = (i: number) => ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
  let gamma = 0;
  for (let i = 8; i + 8 <= bytes.length;) {
    const n = u32(i);
    const type = String.fromCharCode(bytes[i + 4], bytes[i + 5], bytes[i + 6], bytes[i + 7]);
    if (type === 'IDAT' || type === 'IEND') break;
    if (type === 'sRGB') return 45455;
    if (type === 'gAMA' && n === 4) gamma = u32(i + 8);
    i += 12 + n;
  }
  return gamma;
}

/**
 * Gris d'un PNG couleur comme cv2.imread(…, IMREAD_GRAYSCALE) : OpenCV laisse libpng convertir
 * (png_set_rgb_to_gray 0,299 / 0,587). Si le fichier déclare un gamma, libpng calcule en lumière linéaire
 * puis réencode ; sinon il tronque la somme pondérée. Les pixels déjà gris (R = V = B) sont gardés tels quels.
 */
export function pngRgbaToGray(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, fileGamma: number): GrayImage {
  const rc = 9797; // (29 900 × 32 768) / 100 000, tronqué comme libpng
  const gc = 19234;
  const bc = 32768 - rc - gc;
  const data = new Uint8Array(width * height);
  const recip = (a: number) => Math.floor(1e10 / a + 0.5);
  const significant = (g: number) => g < 95000 || g > 105000;
  const table = (g: number) => Uint8Array.from({ length: 256 }, (_, i) => (significant(g) && i > 0 && i < 255 ? Math.floor(255 * Math.pow(i / 255, g * 1e-5) + 0.5) : i));
  const toLinear = fileGamma ? table(recip(fileGamma)) : null;
  const fromLinear = fileGamma ? table(recip(recip(fileGamma))) : null;
  for (let i = 0, p = 0; i < data.length; i++, p += 4) {
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    if (r === g && r === b) data[i] = r;
    else if (toLinear && fromLinear) data[i] = fromLinear[(rc * toLinear[r] + gc * toLinear[g] + bc * toLinear[b] + 16384) >> 15];
    else data[i] = (rc * r + gc * g + bc * b) >> 15;
  }
  return { width, height, data };
}

/** Arrondi au plus proche, à égalité vers le pair (cvRound / lrint). */
function rint(v: number): number {
  const f = Math.floor(v);
  const d = v - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

/** Index « réfléchi 101 » (gfedcb|abcdefgh|gfedcba), bordure par défaut d'OpenCV. */
function reflect101(i: number, n: number): number {
  if (n === 1) return 0;
  while (i < 0 || i >= n) i = i < 0 ? -i : 2 * n - 2 - i;
  return i;
}

/** cv2.GaussianBlur(img, (3, 3), 0) : noyau [1 2 1]/4 séparable, arrondi (S + 8) >> 4. */
export function gaussianBlur3(img: GrayImage): GrayImage {
  const { width: w, height: h, data } = img;
  const tmp = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 0; x < w; x++) tmp[r + x] = data[r + reflect101(x - 1, w)] + 2 * data[r + x] + data[r + reflect101(x + 1, w)];
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const a = reflect101(y - 1, h) * w;
    const b = y * w;
    const c = reflect101(y + 1, h) * w;
    for (let x = 0; x < w; x++) out[b + x] = (tmp[a + x] + 2 * tmp[b + x] + tmp[c + x] + 8) >> 4;
  }
  return { width: w, height: h, data: out };
}

/** Seuil d'Otsu, même boucle que getThreshVal_Otsu_8u d'OpenCV. */
export function otsuThreshold(img: GrayImage): number {
  const hist = new Float64Array(256);
  for (const v of img.data) hist[v]++;
  const scale = 1 / img.data.length;
  let mu = 0;
  for (let i = 0; i < 256; i++) mu += i * hist[i];
  mu *= scale;
  let mu1 = 0;
  let q1 = 0;
  let maxSigma = 0;
  let maxVal = 0;
  const eps = 1.1920928955078125e-7; // FLT_EPSILON
  for (let i = 0; i < 256; i++) {
    const p = hist[i] * scale;
    mu1 *= q1;
    q1 += p;
    const q2 = 1 - q1;
    if (Math.min(q1, q2) < eps || Math.max(q1, q2) > 1 - eps) continue;
    mu1 = (mu1 + i * p) / q1;
    const mu2 = (mu - q1 * mu1) / q2;
    const sigma = q1 * q2 * (mu1 - mu2) * (mu1 - mu2);
    if (sigma > maxSigma) {
      maxSigma = sigma;
      maxVal = i;
    }
  }
  return maxVal;
}

/** _binarize_walls : flou + Otsu, puis inversion si le fond est blanc (les murs doivent valoir 255). */
export function binarizeWalls(gray: GrayImage): GrayImage {
  const blurred = gaussianBlur3(gray);
  const t = otsuThreshold(blurred);
  const out = new Uint8Array(blurred.data.length);
  let sum = 0;
  for (let i = 0; i < out.length; i++) {
    out[i] = blurred.data[i] > t ? 255 : 0;
    sum += out[i];
  }
  if (sum / out.length > 127) for (let i = 0; i < out.length; i++) out[i] = 255 - out[i];
  return { width: gray.width, height: gray.height, data: out };
}

type Pt = [number, number];
const CODE: ReadonlyArray<Pt> = [[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1], [1, 1]];

/**
 * Contours externes (cv2.findContours, RETR_EXTERNAL, CHAIN_APPROX_SIMPLE) : suivi de bord de Suzuki-Abe,
 * 8-connexité, un contour par composante (le contour d'une composante logée dans un trou d'une autre est inclus :
 * il est toujours plus petit que son englobant, ce qui ne change pas le « plus grand contour »).
 */
export function externalContours(mask: GrayImage): Pt[][] {
  const w = mask.width + 2;
  const h = mask.height + 2;
  // image bordée d'un pixel nul ; 0 = fond, 1 = objet non visité, 2 = composante déjà traitée
  const f = new Uint8Array(w * h);
  for (let y = 0; y < mask.height; y++) for (let x = 0; x < mask.width; x++) if (mask.data[y * mask.width + x]) f[(y + 1) * w + x + 1] = 1;
  const at = (x: number, y: number) => f[y * w + x];
  const contours: Pt[][] = [];
  const stack: number[] = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      if (at(x, y) !== 1 || at(x - 1, y) !== 0) continue;
      // suivi du bord externe à partir de (x, y)
      const pts: Pt[] = [];
      let s = 4;
      const sEnd0 = s;
      let x1 = 0;
      let y1 = 0;
      do {
        s = (s + 7) & 7;
        x1 = x + CODE[s][0];
        y1 = y + CODE[s][1];
      } while (at(x1, y1) === 0 && s !== sEnd0);
      if (s === sEnd0) {
        pts.push([x - 1, y - 1]);
      } else {
        let x3 = x;
        let y3 = y;
        let prev = s ^ 4;
        for (;;) {
          const sEnd = s;
          let x4 = 0;
          let y4 = 0;
          for (;;) {
            s++;
            x4 = x3 + CODE[s & 7][0];
            y4 = y3 + CODE[s & 7][1];
            if (at(x4, y4) !== 0 || s - sEnd >= 8) break;
          }
          s &= 7;
          if (s !== prev) {
            pts.push([x3 - 1, y3 - 1]);
            prev = s;
          }
          if (x4 === x && y4 === y && x3 === x1 && y3 === y1) break;
          x3 = x4;
          y3 = y4;
          s = (s + 4) & 7;
        }
      }
      contours.push(pts);
      // marque toute la composante (8-connexité) pour ne pas la reprendre
      stack.push(y * w + x);
      f[y * w + x] = 2;
      while (stack.length) {
        const p = stack.pop() as number;
        const px = p % w;
        const py = (p - px) / w;
        for (const [dx, dy] of CODE) {
          const q = (py + dy) * w + px + dx;
          if (f[q] === 1) {
            f[q] = 2;
            stack.push(q);
          }
        }
      }
    }
  }
  return contours;
}

export function contourArea(pts: Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    a += x0 * y1 - x1 * y0;
  }
  return Math.abs(a) / 2;
}

export function arcLength(pts: Pt[], closed: boolean): number {
  let l = 0;
  const n = pts.length;
  for (let i = closed ? 0 : 1; i < n; i++) {
    const [ax, ay] = pts[(i + n - 1) % n];
    const [bx, by] = pts[i];
    l += Math.hypot(bx - ax, by - ay);
  }
  return l;
}

/** cv2.approxPolyDP (Douglas-Peucker, version contour fermé d'OpenCV, avec le nettoyage final). */
export function approxPolyDP(src: Pt[], epsilon: number, closed: boolean): Pt[] {
  const count = src.length;
  if (!count) return [];
  const eps = epsilon * epsilon;
  const dst: Pt[] = [];
  const stack: Array<[number, number]> = [];
  let isClosed = closed;
  let initIters = 3;
  let rStart = 0;
  let pos = 0;
  let startPt: Pt = [-1000000, -1000000];
  if (!isClosed) {
    const endPt = src[0];
    startPt = src[count - 1];
    if (startPt[0] !== endPt[0] || startPt[1] !== endPt[1]) stack.push([0, count - 1]);
    else {
      isClosed = true;
      initIters = 1;
    }
  }
  if (isClosed) {
    let leEps = false;
    rStart = 0;
    for (let i = 0; i < initIters; i++) {
      let maxDist = 0;
      pos = (pos + rStart) % count;
      startPt = src[pos];
      pos = (pos + 1) % count;
      for (let j = 1; j < count; j++) {
        const pt = src[pos];
        pos = (pos + 1) % count;
        const dx = pt[0] - startPt[0];
        const dy = pt[1] - startPt[1];
        const d = dx * dx + dy * dy;
        if (d > maxDist) {
          maxDist = d;
          rStart = j;
        }
      }
      leEps = maxDist <= eps;
    }
    if (!leEps) {
      const sStart = pos % count;
      const sEnd = (rStart + sStart) % count;
      stack.push([sEnd, sStart]);
      stack.push([sStart, sEnd]);
    } else dst.push(startPt);
  }
  while (stack.length) {
    const [a, b] = stack.pop() as [number, number];
    const endPt = src[b];
    let p = a;
    const sPt = src[p];
    p = (p + 1) % count;
    let leEps: boolean;
    let split = 0;
    if (p !== b) {
      const dx = endPt[0] - sPt[0];
      const dy = endPt[1] - sPt[1];
      let maxDist = 0;
      while (p !== b) {
        const pt = src[p];
        p = (p + 1) % count;
        const d = Math.abs((pt[1] - sPt[1]) * dx - (pt[0] - sPt[0]) * dy);
        if (d > maxDist) {
          maxDist = d;
          split = (p + count - 1) % count;
        }
      }
      leEps = maxDist * maxDist <= eps * (dx * dx + dy * dy);
    } else leEps = true;
    if (leEps) dst.push(src[a]);
    else {
      stack.push([split, b]);
      stack.push([a, split]);
    }
  }
  if (!isClosed) dst.push(src[count - 1]);
  // nettoyage : retire les points presque alignés
  const n = dst.length;
  let newCount = n;
  const rd = (i: number) => dst[((i % n) + n) % n];
  let rp = closed ? n - 1 : 0;
  let start = rd(rp);
  rp = (rp + 1) % n;
  let wpos = rp;
  let pt = rd(rp);
  rp = (rp + 1) % n;
  for (let i = closed ? 0 : 1; i < n - (closed ? 0 : 1) && newCount > 2; i++) {
    const end = rd(rp);
    rp = (rp + 1) % n;
    const dx = end[0] - start[0];
    const dy = end[1] - start[1];
    const dist = Math.abs((pt[0] - start[0]) * dy - (pt[1] - start[1]) * dx);
    const inner = (pt[0] - start[0]) * (end[0] - pt[0]) + (pt[1] - start[1]) * (end[1] - pt[1]);
    if (dist * dist <= 0.5 * eps * (dx * dx + dy * dy) && dx !== 0 && dy !== 0 && inner >= 0) {
      newCount--;
      dst[wpos] = start = end;
      wpos = (wpos + 1) % n;
      pt = rd(rp);
      rp = (rp + 1) % n;
      i++;
      continue;
    }
    dst[wpos] = start = pt;
    wpos = (wpos + 1) % n;
    pt = end;
  }
  if (!closed) dst[wpos] = pt;
  return dst.slice(0, newCount);
}

export function isContourConvex(pts: Pt[]): boolean {
  const n = pts.length;
  if (n < 3) return false;
  let orientation = 0;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[(i + 1) % n];
    const [cx, cy] = pts[(i + 2) % n];
    const cross = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
    orientation |= cross > 0 ? 1 : cross < 0 ? 2 : 3;
    if (orientation === 3) return false;
  }
  return true;
}

/** _order_quad_points : haut-gauche, haut-droite, bas-droite, bas-gauche. */
export function orderQuad(pts: Pt[]): Pt[] {
  const argBy = (f: (p: Pt) => number, max: boolean) => {
    let best = 0;
    for (let i = 1; i < pts.length; i++) if (max ? f(pts[i]) > f(pts[best]) : f(pts[i]) < f(pts[best])) best = i;
    return pts[best];
  };
  return [argBy((p) => p[0] + p[1], false), argBy((p) => p[1] - p[0], false), argBy((p) => p[0] + p[1], true), argBy((p) => p[1] - p[0], true)];
}

/** Résout A·x = b (élimination de Gauss avec pivot partiel). */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) throw new Error('Transformation de perspective dégénérée.');
    for (let r = c + 1; r < n; r++) {
      const k = M[r][c] / M[c][c];
      for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let j = r + 1; j < n; j++) s -= M[r][j] * x[j];
    x[r] = s / M[r][r];
  }
  return x;
}

/** cv2.getPerspectiveTransform : matrice 3×3 (à plat) qui envoie src[i] sur dst[i]. */
export function perspectiveTransform(src: Pt[], dst: Pt[]): number[] {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const u = dst[i][0];
    A.push([x, y, 1, 0, 0, 0, -x * u, -y * u]);
    b.push(u);
  }
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const v = dst[i][1];
    A.push([0, 0, 0, x, y, 1, -x * v, -y * v]);
    b.push(v);
  }
  return [...solve(A, b), 1];
}

function invert3(m: number[]): number[] {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-15) throw new Error('Matrice non inversible.');
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}

/**
 * cv2.warpPerspective (INTER_LINEAR, bord constant 0), comme OpenCV 5 : coordonnées source et interpolation
 * bilinéaire en float32 (Math.fround), produits-sommes fusionnés (fma), arrondi au pair.
 */
export function warpPerspective(img: GrayImage, M: number[], size: number): GrayImage {
  const inv = invert3(M);
  const f = inv.map((v) => Math.fround(v));
  const fr = Math.fround;
  const { width: sw, height: sh, data } = img;
  const out = new Uint8Array(size * size);
  const px = (x: number, y: number) => (x >= 0 && y >= 0 && x < sw && y < sh ? data[y * sw + x] : 0);
  for (let y = 0; y < size; y++) {
    const rX = fr(y * inv[1] + inv[2]);
    const rY = fr(y * inv[4] + inv[5]);
    const rW = fr(y * inv[7] + inv[8]);
    for (let x = 0; x < size; x++) {
      const W = fr(x * f[6] + rW);
      const sx = fr(fr(x * f[0] + rX) / W);
      const sy = fr(fr(x * f[3] + rY) / W);
      if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
      const ix = Math.floor(sx);
      const iy = Math.floor(sy);
      if (ix >= sw || ix + 1 < 0 || iy >= sh || iy + 1 < 0) continue;
      const a = fr(sx - ix);
      const b = fr(sy - iy);
      const p00 = px(ix, iy);
      const p10 = px(ix, iy + 1);
      const t = fr(a * (px(ix + 1, iy) - p00) + p00);
      const u = fr(a * (px(ix + 1, iy + 1) - p10) + p10);
      const v = fr(b * fr(u - t) + t);
      out[y * size + x] = Math.max(0, Math.min(255, rint(v)));
    }
  }
  return { width: size, height: size, data: out };
}

/** cv2.resize INTER_NEAREST */
export function resizeNearest(img: GrayImage, w: number, h: number): GrayImage {
  const out = new Uint8Array(w * h);
  const sx = img.width / w;
  const sy = img.height / h;
  for (let y = 0; y < h; y++) {
    const yy = Math.min(Math.floor(y * sy), img.height - 1);
    for (let x = 0; x < w; x++) out[y * w + x] = img.data[yy * img.width + Math.min(Math.floor(x * sx), img.width - 1)];
  }
  return { width: w, height: h, data: out };
}

/** cv2.resize INTER_AREA : moyenne des surfaces en réduction, interpolation linéaire en agrandissement. */
export function resizeArea(img: GrayImage, w: number, h: number): GrayImage {
  const out = new Uint8Array(w * h);
  const sx = img.width / w;
  const sy = img.height / h;
  if (sx >= 1 && sy >= 1) {
    const spans = (n: number, s: number, lim: number) => Array.from({ length: n }, (_, d) => {
      const a = d * s;
      const b = Math.min(a + s, lim);
      const parts: Array<[number, number]> = [];
      for (let i = Math.floor(a); i < Math.ceil(b); i++) parts.push([i, (Math.min(b, i + 1) - Math.max(a, i)) / s]);
      return parts;
    });
    const xs = spans(w, sx, img.width);
    const ys = spans(h, sy, img.height);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = 0;
        for (const [iy, wy] of ys[y]) for (const [ix, wx] of xs[x]) v += img.data[iy * img.width + ix] * wx * wy;
        out[y * w + x] = Math.max(0, Math.min(255, rint(v)));
      }
    }
    return { width: w, height: h, data: out };
  }
  // agrandissement : interpolation linéaire aux coefficients « surface », en virgule fixe comme OpenCV
  // (coefficients × 2048, passe horizontale entière, passe verticale SIMD : mulhi puis arrondi sur 2 bits)
  const coef = (n: number, lim: number) => {
    const inv = n / lim;
    const scale = 1 / inv;
    return Array.from({ length: n }, (_, d) => {
      let i = Math.floor(d * scale);
      let f = Math.fround(d + 1 - (i + 1) * inv);
      f = f <= 0 ? 0 : Math.fround(f - Math.floor(f));
      if (i < 0) [i, f] = [0, 0];
      if (i >= lim - 1) [i, f] = [lim - 1, 0];
      const a0 = Math.max(-32768, Math.min(32767, rint(Math.fround(1 - f) * 2048)));
      const a1 = Math.max(-32768, Math.min(32767, rint(f * 2048)));
      return [i, Math.min(i + 1, lim - 1), a0, a1] as const;
    });
  };
  const cx = coef(w, img.width);
  const cy = coef(h, img.height);
  const rows = new Map<number, Int32Array>();
  const row = (iy: number) => {
    let r = rows.get(iy);
    if (!r) {
      r = new Int32Array(w);
      const base = iy * img.width;
      for (let x = 0; x < w; x++) {
        const [i0, i1, a0, a1] = cx[x];
        r[x] = img.data[base + i0] * a0 + img.data[base + i1] * a1;
      }
      rows.set(iy, r);
    }
    return r;
  };
  for (let y = 0; y < h; y++) {
    const [i0, i1, b0, b1] = cy[y];
    const r0 = row(i0);
    const r1 = row(i1);
    for (let x = 0; x < w; x++) {
      const v = (Math.floor(((r0[x] >> 4) * b0) / 65536) + Math.floor(((r1[x] >> 4) * b1) / 65536) + 2) >> 2;
      out[y * w + x] = Math.max(0, Math.min(255, v));
    }
  }
  return { width: w, height: h, data: out };
}

function crop(img: GrayImage, x: number, y: number, w: number, h: number): GrayImage {
  const out = new Uint8Array(w * h);
  for (let r = 0; r < h; r++) out.set(img.data.subarray((y + r) * img.width + x, (y + r) * img.width + x + w), r * w);
  return { width: w, height: h, data: out };
}

/** _extract_maze_roi : redresse le plus grand contour (ou recadre / redimensionne) en 1024 × 1024. */
export function extractMazeRoi(gray: GrayImage, mask: GrayImage, size = WARP): { gray: GrayImage; mask: GrayImage; method: ImageConversion['method'] } {
  const fallback = () => {
    const resized = resizeArea(gray, size, size);
    return { gray: resized, mask: binarizeWalls(resized), method: 'resize' as const };
  };
  const contours = externalContours(mask);
  if (!contours.length) return fallback();
  let largest = contours[0];
  let best = contourArea(largest);
  for (const c of contours.slice(1)) {
    const a = contourArea(c);
    if (a > best) {
      best = a;
      largest = c;
    }
  }
  if (best < 0.15 * gray.width * gray.height) return fallback();
  const approx = approxPolyDP(largest, 0.02 * arcLength(largest, true), true);
  if (approx.length === 4 && isContourConvex(approx)) {
    const M = perspectiveTransform(orderQuad(approx), [[0, 0], [size - 1, 0], [size - 1, size - 1], [0, size - 1]]);
    const wg = warpPerspective(gray, M, size);
    const wm = warpPerspective(mask, M, size);
    for (let i = 0; i < wm.data.length; i++) wm.data[i] = wm.data[i] > 127 ? 255 : 0;
    return { gray: wg, mask: wm, method: 'perspective' };
  }
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of largest) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  return { gray: resizeArea(crop(gray, x0, y0, bw, bh), size, size), mask: resizeNearest(crop(mask, x0, y0, bw, bh), size, size), method: 'crop' };
}

const meanRowMax = (mask: GrayImage, r0: number, r1: number, c0: number, c1: number, byRow: boolean): number => {
  // max, sur les lignes (byRow) ou les colonnes, de la moyenne du masque dans le rectangle [r0,r1[ × [c0,c1[
  let best = 0;
  if (r1 <= r0 || c1 <= c0) return 0;
  if (byRow) {
    for (let r = r0; r < r1; r++) {
      let s = 0;
      for (let c = c0; c < c1; c++) s += mask.data[r * mask.width + c];
      best = Math.max(best, s / 255 / (c1 - c0));
    }
  } else {
    for (let c = c0; c < c1; c++) {
      let s = 0;
      for (let r = r0; r < r1; r++) s += mask.data[r * mask.width + c];
      best = Math.max(best, s / 255 / (r1 - r0));
    }
  }
  return best;
};

/** detect_grid_size : présence de murs sur les lignes « impaires » d'une grille 32 → 32×32, sinon 16×16. */
export function detectGridSize(mask: GrayImage): number {
  const w = mask.width;
  const cell = w / 32;
  const band = Math.max(2, Math.trunc(cell * 0.18));
  let hits = 0;
  for (let k = 1; k < 32; k += 2) {
    const pos = rint(k * cell);
    const lo = Math.max(0, pos - band);
    const hi = Math.min(w, pos + band + 1);
    const rowPeak = meanRowMax(mask, lo, hi, 0, mask.width, true);
    const colPeak = meanRowMax(mask, 0, mask.height, lo, hi, false);
    if (Math.max(rowPeak, colPeak) > 0.25) hits++;
  }
  return hits >= 6 ? 32 : 16;
}

/** _sample_edge : un bord est un mur si une ligne de la bande est couverte à 50 % ou plus. */
function sampleEdge(mask: GrayImage, horizontal: boolean, bPos: number, sStart: number, sEnd: number, band: number): boolean {
  const margin = 0.25 * (sEnd - sStart);
  const s0 = rint(sStart + margin);
  const s1 = rint(sEnd - margin);
  const pos = rint(bPos);
  const b0 = Math.max(0, pos - band);
  const b1 = Math.min(horizontal ? mask.height : mask.width, pos + band + 1);
  const score = horizontal ? meanRowMax(mask, b0, b1, s0, s1, true) : meanRowMax(mask, s0, s1, b0, b1, false);
  return score >= 0.5;
}

/** convert_image_bytes, sans le décodage (fait par le navigateur) : `size` = 0 pour la détection automatique. */
export function convertGrayImage(gray: GrayImage, size = 0, name = 'image'): ImageConversion {
  if (!gray.width || !gray.height) throw new Error("Impossible de décoder l'image fournie.");
  const raw = binarizeWalls(gray);
  const roi = extractMazeRoi(gray, raw, WARP);
  const n = size > 0 ? size : detectGridSize(roi.mask);
  const cell = WARP / n;
  const band = Math.max(3, Math.trunc(rint(cell * 0.16)));
  const cells: boolean[][][] = [];
  for (let x = 0; x < n; x++) {
    cells.push([]);
    const x0 = x * cell;
    const x1 = (x + 1) * cell;
    for (let y = 0; y < n; y++) {
      const r = n - 1 - y;
      const y0 = r * cell;
      const y1 = (r + 1) * cell;
      cells[x].push([
        y === n - 1 || sampleEdge(roi.mask, true, y0, x0, x1, band),
        x === n - 1 || sampleEdge(roi.mask, false, x1, y0, y1, band),
        y === 0 || sampleEdge(roi.mask, true, y1, x0, x1, band),
        x === 0 || sampleEdge(roi.mask, false, x0, y0, y1, band),
      ]);
    }
  }
  // enforce_consistency : bordures fermées, murs symétriques entre cases voisines
  const walls = new Uint8Array(n * n);
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      const c = cells[x][y];
      if (y === n - 1) c[0] = true;
      if (x === n - 1) c[1] = true;
      if (y === 0) c[2] = true;
      if (x === 0) c[3] = true;
      if (x + 1 < n) c[1] = cells[x + 1][y][3] = c[1] || cells[x + 1][y][3];
      if (y + 1 < n) c[0] = cells[x][y + 1][2] = c[0] || cells[x][y + 1][2];
    }
  }
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) walls[y * n + x] = cells[x][y].reduce((m, on, d) => m | (on ? 1 << d : 0), 0);
  return { size: n, grid: { name, size: n, walls }, warped: roi.gray, cells, method: roi.method };
}
