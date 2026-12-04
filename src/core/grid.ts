// Grille de labyrinthe générique N × N (16 × 16 classique, jusqu'à 32 × 32 en demi-format) — logique pure.
//
// Mêmes conventions que maze.ts : cellule (x, y), y vers le nord, index = y × N + x,
// directions 0 = N, 1 = E, 2 = S, 3 = O, walls[i] = masque de bits (bit d = mur côté d).
// Lecture / écriture des formats du simulateur mms (.num et .txt) et contrôle des règles.

export const DX = [0, 1, 0, -1] as const;
export const DY = [1, 0, -1, 0] as const;

export interface Grid {
  /** Nom affiché (seed, nom du fichier, compétition…). */
  readonly name: string;
  readonly size: number;
  readonly walls: Uint8Array;
}

export function gIdx(g: { size: number }, x: number, y: number): number {
  return y * g.size + x;
}
export function gHas(g: Grid, cell: number, d: number): boolean {
  return (g.walls[cell] & (1 << d)) !== 0;
}
/** Voisin de `cell` dans la direction d, ou -1 hors de la grille. */
export function gNext(size: number, cell: number, d: number): number {
  const x = (cell % size) + DX[d];
  const y = ((cell / size) | 0) + DY[d];
  if (x < 0 || y < 0 || x >= size || y >= size) return -1;
  return y * size + x;
}

/** Les 4 cellules du but central 2 × 2. */
export function goalCells(size: number): number[] {
  const a = size / 2 - 1;
  const b = size / 2;
  return [a + a * size, b + a * size, a + b * size, b + b * size];
}

export function isGoal(size: number, cell: number): boolean {
  const x = cell % size;
  const y = (cell / size) | 0;
  const a = size / 2 - 1;
  return (x === a || x === a + 1) && (y === a || y === a + 1);
}

/** Rend les murs cohérents : bord fermé, mur présent des deux côtés dès qu'il l'est d'un côté. */
export function normalizeWalls(size: number, walls: Uint8Array): Uint8Array {
  const out = new Uint8Array(walls);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const c = y * size + x;
      for (let d = 0; d < 4; d++) {
        const n = gNext(size, c, d);
        if (n < 0) out[c] |= 1 << d;
        else if ((out[c] | (out[n] >> ((d + 2) & 3) << d)) & (1 << d)) {
          out[c] |= 1 << d;
          out[n] |= 1 << ((d + 2) & 3);
        }
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Formats mms
// ---------------------------------------------------------------------------

/** Format .num : une ligne « x y N E S O » par cellule (1 = mur). */
export function parseNum(text: string, name = 'labyrinthe'): Grid {
  const rows: number[][] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const v = line.split(/\s+/).map(Number);
    if (v.length !== 6 || v.some((n) => !Number.isInteger(n))) throw new Error(`Format .num invalide : « ${line.slice(0, 40)} »`);
    rows.push(v);
  }
  const size = Math.round(Math.sqrt(rows.length));
  if (size < 2 || size * size !== rows.length || size % 2) throw new Error(`Format .num invalide : ${rows.length} cellules, il faut une grille carrée de côté pair.`);
  const walls = new Uint8Array(size * size);
  for (const [x, y, n, e, s, w] of rows) {
    if (x < 0 || y < 0 || x >= size || y >= size) throw new Error(`Format .num invalide : cellule (${x}, ${y}) hors grille.`);
    walls[y * size + x] = (n ? 1 : 0) | (e ? 2 : 0) | (s ? 4 : 0) | (w ? 8 : 0);
  }
  return { name, size, walls: normalizeWalls(size, walls) };
}

/**
 * Format .txt (dessin ASCII, nord en haut) : lignes paires = poteaux et murs horizontaux
 * (« o---o » ou « +---+ »), lignes impaires = murs verticaux (« | ») ; 4 caractères par cellule.
 */
export function parseTxt(text: string, name = 'labyrinthe'): Grid {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim().length > 0);
  const size = (lines.length - 1) / 2;
  if (!Number.isInteger(size) || size < 2 || size % 2) throw new Error(`Format .txt invalide : ${lines.length} lignes (attendu 2 × N + 1, N pair).`);
  const walls = new Uint8Array(size * size);
  const at = (s: string, i: number) => (i < s.length ? s[i] : ' ');
  for (let y = 0; y < size; y++) {
    const top = lines[2 * (size - 1 - y)];
    const mid = lines[2 * (size - 1 - y) + 1];
    const bot = lines[2 * (size - 1 - y) + 2];
    for (let x = 0; x < size; x++) {
      const seg = (s: string) => s.slice(4 * x + 1, 4 * x + 4).includes('-');
      walls[y * size + x] = (seg(top) ? 1 : 0) | (at(mid, 4 * x + 4) === '|' ? 2 : 0) | (seg(bot) ? 4 : 0) | (at(mid, 4 * x) === '|' ? 8 : 0);
    }
  }
  return { name, size, walls: normalizeWalls(size, walls) };
}

/** Lit un fichier .num ou .txt (détection par l'extension, sinon par le contenu). */
export function parseMazeFile(fileName: string, text: string): Grid {
  const base = fileName.replace(/\.[^.]+$/, '');
  if (/\.num$/i.test(fileName)) return parseNum(text, base);
  if (/\.txt$/i.test(fileName)) return parseTxt(text, base);
  return /^\s*\d+\s+\d+\s+[01]/.test(text) ? parseNum(text, base) : parseTxt(text, base);
}

export function toNum(g: Grid): string {
  const out: string[] = [];
  for (let x = 0; x < g.size; x++) {
    for (let y = 0; y < g.size; y++) {
      const w = g.walls[y * g.size + x];
      out.push(`${x} ${y} ${w & 1 ? 1 : 0} ${w & 2 ? 1 : 0} ${w & 4 ? 1 : 0} ${w & 8 ? 1 : 0}`);
    }
  }
  return out.join('\n') + '\n';
}

export function toTxt(g: Grid): string {
  const n = g.size;
  const goal = new Set(goalCells(n));
  const lines: string[] = [];
  const hline = (y: number, side: 0 | 2) => {
    let s = 'o';
    for (let x = 0; x < n; x++) s += (g.walls[y * n + x] & (1 << side) ? '---' : '   ') + 'o';
    return s;
  };
  lines.push(hline(n - 1, 0));
  for (let y = n - 1; y >= 0; y--) {
    let s = g.walls[y * n] & 8 ? '|' : ' ';
    for (let x = 0; x < n; x++) {
      const c = y * n + x;
      const label = c === 0 ? ' S ' : goal.has(c) ? ' G ' : '   ';
      s += label + (g.walls[c] & 2 ? '|' : ' ');
    }
    lines.push(s);
    lines.push(hline(y, 2));
  }
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Règles (IEEE / UKMARS / demi-format)
// ---------------------------------------------------------------------------

export interface RuleCheck {
  rule: string;
  ok: boolean;
  detail: string;
}

/** Nombre d'ouvertures entre le but 2 × 2 et le reste du labyrinthe. */
export function goalEntrances(g: Grid): number {
  let n = 0;
  for (const c of goalCells(g.size)) {
    for (let d = 0; d < 4; d++) {
      const nb = gNext(g.size, c, d);
      if (nb >= 0 && !isGoal(g.size, nb) && !gHas(g, c, d)) n++;
    }
  }
  return n;
}

/** Cellules atteignables depuis le départ (0, 0). */
export function reachable(g: Grid, from = 0): Uint8Array {
  const seen = new Uint8Array(g.size * g.size);
  const stack = [from];
  seen[from] = 1;
  while (stack.length) {
    const c = stack.pop() as number;
    for (let d = 0; d < 4; d++) {
      if (gHas(g, c, d)) continue;
      const n = gNext(g.size, c, d);
      if (n >= 0 && !seen[n]) {
        seen[n] = 1;
        stack.push(n);
      }
    }
  }
  return seen;
}

/** Nombre de murs posés sur le poteau (px, py) (coin sud-ouest de la cellule (px, py)), 0 ≤ px, py ≤ N. */
export function postWalls(g: Grid, px: number, py: number): number {
  const n = g.size;
  let k = 0;
  // mur horizontal vers l'est : côté sud de (px, py) ou côté nord de (px, py − 1)
  if (px < n && ((py < n && gHas(g, py * n + px, 2)) || (py > 0 && gHas(g, (py - 1) * n + px, 0)))) k++;
  // vers l'ouest
  if (px > 0 && ((py < n && gHas(g, py * n + px - 1, 2)) || (py > 0 && gHas(g, (py - 1) * n + px - 1, 0)))) k++;
  // vertical vers le nord : côté ouest de (px, py) ou côté est de (px − 1, py)
  if (py < n && ((px < n && gHas(g, py * n + px, 3)) || (px > 0 && gHas(g, py * n + px - 1, 1)))) k++;
  // vers le sud
  if (py > 0 && ((px < n && gHas(g, (py - 1) * n + px, 3)) || (px > 0 && gHas(g, (py - 1) * n + px - 1, 1)))) k++;
  return k;
}

export function checkRules(g: Grid): RuleCheck[] {
  const n = g.size;
  const half = n > 16;
  const out: RuleCheck[] = [];
  out.push({ rule: half ? 'Dimensions demi-format (≤ 32 × 32)' : 'Dimensions classiques (16 × 16)', ok: half ? n <= 32 : n === 16, detail: `${n} × ${n}` });
  const start = g.walls[0];
  const startWalls = (start & 1 ? 1 : 0) + (start & 2 ? 1 : 0) + (start & 4 ? 1 : 0) + (start & 8 ? 1 : 0);
  out.push({ rule: 'Départ fermé sur 3 côtés', ok: startWalls === 3, detail: `${startWalls} murs` });
  const e = goalEntrances(g);
  out.push({ rule: half ? 'But accessible (≥ 1 entrée)' : 'Une seule entrée au but', ok: half ? e >= 1 : e === 1, detail: `${e} entrée${e > 1 ? 's' : ''}` });
  let missing = 0;
  const c = n / 2;
  for (let px = 1; px < n; px++) for (let py = 1; py < n; py++) if (!(px === c && py === c) && postWalls(g, px, py) === 0) missing++;
  out.push({ rule: 'Au moins un mur sur chaque poteau', ok: missing === 0, detail: missing ? `${missing} poteau${missing > 1 ? 'x' : ''} sans mur` : 'OK' });
  const r = reachable(g);
  const unreachable = r.length - r.reduce((a, b) => a + b, 0);
  out.push({ rule: 'But atteignable depuis le départ', ok: goalCells(n).some((gc) => r[gc] === 1), detail: unreachable ? `${unreachable} cases isolées` : 'toutes les cases' });
  return out;
}
