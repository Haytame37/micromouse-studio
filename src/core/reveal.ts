// Révélation progressive d'une slide « bloc par bloc » (comme les animations de puces d'un diaporama),
// à partir de l'image seule : aucune information sur le contenu n'est nécessaire, donc les slides
// peuvent être changées librement. Logique pure (testée sous Node).
//
// Principe : un pixel est « du fond » s'il ressemble à la couleur dominante de sa ligne OU de sa colonne
// (fond uni, dégradé vertical, bandeau horizontal, barre latérale). Les lignes sans encre séparent des
// blocs ; le premier bloc (titre) et un pied de page éventuel restent toujours visibles.

export interface RevealBlock {
  /** Rectangle à masquer tant que le bloc n'est pas révélé (0..1, y vers le bas). */
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Couleur du fond sous le bloc (0..255), en haut et en bas du rectangle (dégradé vertical du masque). */
  bg: [number, number, number];
  bg2: [number, number, number];
}

export interface RevealOptions {
  /** Nombre maximal de blocs révélables (hors titre / pied de page). */
  maxBlocks?: number;
  /** Écart vertical minimal entre deux blocs (fraction de la hauteur). */
  minGap?: number;
}

const T = 54; // distance (somme des écarts RVB) au-delà de laquelle un pixel est de l'encre

function dominant(data: ArrayLike<number>, start: number, count: number, stride: number, hist: Uint32Array, touched: Uint16Array): { key: number; share: number; r: number; g: number; b: number } {
  let nt = 0;
  let best = 0;
  let bestN = 0;
  for (let i = 0, o = start; i < count; i++, o += stride) {
    const k = ((data[o] >> 4) << 8) | ((data[o + 1] >> 4) << 4) | (data[o + 2] >> 4);
    if (hist[k] === 0) touched[nt++] = k;
    const n = ++hist[k];
    if (n > bestN) {
      bestN = n;
      best = k;
    }
  }
  let r = 0;
  let g = 0;
  let b = 0;
  let m = 0;
  for (let i = 0, o = start; i < count; i++, o += stride) {
    const k = ((data[o] >> 4) << 8) | ((data[o + 1] >> 4) << 4) | (data[o + 2] >> 4);
    if (k === best) {
      r += data[o];
      g += data[o + 1];
      b += data[o + 2];
      m++;
    }
  }
  for (let i = 0; i < nt; i++) hist[touched[i]] = 0;
  return { key: best, share: bestN / Math.max(1, count), r: r / Math.max(1, m), g: g / Math.max(1, m), b: b / Math.max(1, m) };
}

/** Couleur dominante des pixels sans encre d'une zone (robuste à l'anticrénelage du texte). */
function bgColor(data: ArrayLike<number>, ink: Uint8Array, w: number, x0: number, x1: number, y0: number, y1: number, hist: Uint32Array, rowCol: Float32Array): [number, number, number] {
  let best = -1;
  let bestN = 0;
  const keys: number[] = [];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (ink[y * w + x]) continue;
      const o = (y * w + x) * 4;
      const k = ((data[o] >> 4) << 8) | ((data[o + 1] >> 4) << 4) | (data[o + 2] >> 4);
      if (hist[k] === 0) keys.push(k);
      const n = ++hist[k];
      if (n > bestN) {
        bestN = n;
        best = k;
      }
    }
  }
  let r = 0;
  let g = 0;
  let b = 0;
  let m = 0;
  if (best >= 0) {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const o = (y * w + x) * 4;
        const k = ((data[o] >> 4) << 8) | ((data[o + 1] >> 4) << 4) | (data[o + 2] >> 4);
        if (k !== best || ink[y * w + x]) continue;
        r += data[o];
        g += data[o + 1];
        b += data[o + 2];
        m++;
      }
    }
  }
  for (const k of keys) hist[k] = 0;
  if (m === 0) {
    const yy = Math.min(rowCol.length / 3 - 1, Math.max(0, y0));
    return [Math.round(rowCol[yy * 3]), Math.round(rowCol[yy * 3 + 1]), Math.round(rowCol[yy * 3 + 2])];
  }
  return [Math.round(r / m), Math.round(g / m), Math.round(b / m)];
}

interface Seg {
  a: number;
  b: number;
}

/**
 * Détecte les blocs révélables d'une image RGBA (w × h). Retourne [] si la slide ne s'y prête pas
 * (photo pleine page, un seul bloc, fond non uni…).
 */
export function detectBlocks(data: ArrayLike<number>, w: number, h: number, opts: RevealOptions = {}): RevealBlock[] {
  const maxBlocks = Math.max(1, opts.maxBlocks ?? 8);
  if (w < 8 || h < 8) return [];
  const hist = new Uint32Array(4096);
  const touched = new Uint16Array(Math.max(w, h));
  const rowCol = new Float32Array(h * 3);
  const colCol = new Float32Array(w * 3);
  for (let y = 0; y < h; y++) {
    const d = dominant(data, y * w * 4, w, 4, hist, touched);
    rowCol[y * 3] = d.r;
    rowCol[y * 3 + 1] = d.g;
    rowCol[y * 3 + 2] = d.b;
  }
  for (let x = 0; x < w; x++) {
    const d = dominant(data, x * 4, h, w * 4, hist, touched);
    colCol[x * 3] = d.r;
    colCol[x * 3 + 1] = d.g;
    colCol[x * 3 + 2] = d.b;
  }
  const ink = new Uint8Array(w * h);
  const rowInk = new Uint32Array(h);
  let totalInk = 0;
  for (let y = 0; y < h; y++) {
    const rr = rowCol[y * 3];
    const rg = rowCol[y * 3 + 1];
    const rb = rowCol[y * 3 + 2];
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      const dRow = Math.abs(r - rr) + Math.abs(g - rg) + Math.abs(b - rb);
      if (dRow <= T) continue;
      const dCol = Math.abs(r - colCol[x * 3]) + Math.abs(g - colCol[x * 3 + 1]) + Math.abs(b - colCol[x * 3 + 2]);
      if (dCol <= T) continue;
      ink[y * w + x] = 1;
      rowInk[y]++;
      totalInk++;
    }
  }
  // trop d'encre : photo / fond texturé → pas de révélation
  if (totalInk > w * h * 0.6) return [];
  const blankMax = Math.max(1, Math.floor(w * 0.003));
  // segments de lignes avec de l'encre
  let segs: Seg[] = [];
  let start = -1;
  for (let y = 0; y <= h; y++) {
    const inked = y < h && rowInk[y] > blankMax;
    if (inked && start < 0) start = y;
    else if (!inked && start >= 0) {
      segs.push({ a: start, b: y });
      start = -1;
    }
  }
  if (segs.length < 2) return [];
  // filets fins (soulignement, barre d'accent, séparateur) : rattachés au segment le plus proche
  const thin = Math.max(2, Math.round(h * 0.016));
  const near = h * 0.05;
  const merged: Seg[] = [];
  for (let i = 0; i < segs.length; i++) {
    const s = { ...segs[i] };
    if (s.b - s.a <= thin) {
      const prev = merged[merged.length - 1];
      const next = segs[i + 1];
      const gapUp = prev ? s.a - prev.b : Infinity;
      const gapDown = next ? next.a - s.b : Infinity;
      if (gapUp < near && gapUp <= gapDown) {
        prev.b = s.b;
        continue;
      }
      if (gapDown < near) {
        segs[i + 1] = { a: s.a, b: next.b };
        continue;
      }
    }
    merged.push(s);
  }
  segs = merged;
  // lignes d'un même paragraphe : écart faible → même bloc
  const minGap = Math.max(2, Math.round(h * (opts.minGap ?? 0.022)));
  const glued: Seg[] = [];
  for (const s of segs) {
    const prev = glued[glued.length - 1];
    if (prev && s.a - prev.b < minGap) prev.b = s.b;
    else glued.push({ ...s });
  }
  segs = glued;
  if (segs.length < 2) return [];
  // titre (premier segment) toujours visible ; pied de page (petit, tout en bas) aussi
  const title = segs.shift() as Seg;
  let footer: Seg | null = null;
  const last = segs[segs.length - 1];
  if (segs.length > 0 && last.a > h * 0.8 && last.b - last.a < h * 0.07) footer = segs.pop() as Seg;
  if (segs.length === 0) return [];
  // trop de blocs : fusionne les plus proches
  while (segs.length > maxBlocks) {
    let k = 0;
    let best = Infinity;
    for (let i = 0; i + 1 < segs.length; i++) {
      const gap = segs[i + 1].a - segs[i].b;
      if (gap < best) {
        best = gap;
        k = i;
      }
    }
    segs[k].b = segs[k + 1].b;
    segs.splice(k + 1, 1);
  }
  const out: RevealBlock[] = [];
  const padY = Math.max(2, Math.round(h * 0.014));
  const pad = Math.round(w * 0.012);
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const above = i === 0 ? title.b : segs[i - 1].b;
    const below = i + 1 < segs.length ? segs[i + 1].a : footer ? footer.a : h;
    // rectangle serré autour de l'encre (sans déborder sur les blocs voisins)
    const y0 = Math.max(Math.floor((above + s.a) / 2), s.a - padY);
    const y1 = Math.min(Math.ceil((s.b + below) / 2), s.b + padY, h);
    // étendue horizontale de l'encre du bloc (+ marge)
    let minX = w;
    let maxX = -1;
    for (let y = s.a; y < s.b; y++) {
      for (let x = 0; x < w; x++) {
        if (!ink[y * w + x]) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
    if (maxX < minX) continue;
    const x0 = Math.max(0, minX - pad);
    const x1 = Math.min(w, maxX + 1 + pad);
    const mid = Math.max(y0 + 1, Math.round((y0 + y1) / 2));
    const top = bgColor(data, ink, w, x0, x1, y0, mid, hist, rowCol);
    const bot = bgColor(data, ink, w, x0, x1, mid, y1, hist, rowCol);
    out.push({ x0: x0 / w, x1: x1 / w, y0: y0 / h, y1: y1 / h, bg: top, bg2: bot });
  }
  return out;
}
