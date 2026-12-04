// Réponse de POST /api/analyze, calculée sans serveur : port de `backend/app.py` (analyze_maze) et des fonctions
// de `backend/engine/maze_io.py` (parse_num_text, parse_txt_text, serialize_num, serialize_txt) de l'application
// de simulation de l'équipe. Le frontend de l'équipe (dossier equipe/, copié sans modification) envoie sa requête
// comme d'habitude ; src/equipe/navigateur.ts la reçoit et appelle analyzeRequest(), qui renvoie le même JSON que
// le serveur FastAPI (mêmes clés, mêmes valeurs, mêmes messages d'erreur ; seul time_ms, un temps mesuré, varie).
//
// Module pur : le décodage de l'image et l'image de contrôle sont fournis par l'appelant (navigateur ou tests).

import { benchmarkCsv, checkIeee2020Compliance, evaluateAll, ieeeGoals, teamTxt } from './analyze.ts';
import { convertGrayImage, type GrayImage, type ImageConversion } from './imageMaze.ts';
import { gHas, type Grid } from '../core/grid.ts';

export interface AnalyzeRequest {
  /** UploadFile.filename */
  fileName: string;
  bytes: Uint8Array;
  /** champs du formulaire, en texte comme dans le FormData (null = absent) */
  size: string | null;
  forwardCost: string | null;
  turnCost: string | null;
  exploration: string | null;
}

export interface AnalyzeResponse {
  status: number;
  /** corps JSON (ou texte pour l'erreur 500 de uvicorn) */
  body: unknown;
  text?: string;
}

export interface ImageTools {
  /** cv2.imdecode(…, IMREAD_GRAYSCALE) ; null si l'image ne se décode pas */
  decodeGray(bytes: Uint8Array, fileName: string): Promise<GrayImage | null>;
  /** image de contrôle encodée en PNG : « data:image/png;base64,… » */
  encodeDebugPng(img: { width: number; height: number; rgba: Uint8ClampedArray }): Promise<string>;
}

class PyError extends Error {}

// ---------------------------------------------------------------------------------------------- outils Python

const PY_SPACE = /[\t\n\v\f\r\x1c-\x1f \x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/;
const isSpace = (c: string) => PY_SPACE.test(c);

/** str.strip() sans argument. */
function pyStrip(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && isSpace(s[a])) a++;
  while (b > a && isSpace(s[b - 1])) b--;
  return s.slice(a, b);
}

/** str.split() sans argument. */
function pySplit(s: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (const c of s) {
    if (isSpace(c)) {
      if (cur) out.push(cur);
      cur = '';
    } else cur += c;
  }
  if (cur) out.push(cur);
  return out;
}

/** str.splitlines() : mêmes séparateurs que Python, pas de ligne vide finale. */
function pySplitlines(s: string): string[] {
  const parts = s.split(/\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/);
  if (parts.length && parts[parts.length - 1] === '') parts.pop();
  return parts;
}

/** Caractères que str.isprintable() refuse (repr() les écrit en \\x, \\u ou \\U). */
const NOT_PRINTABLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]/u;

/** repr() d'une chaîne. */
function pyRepr(s: string): string {
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  let out = '';
  for (const c of s) {
    const cp = c.codePointAt(0) as number;
    if (c === '\\') out += '\\\\';
    else if (c === q) out += '\\' + q;
    else if (c === '\n') out += '\\n';
    else if (c === '\r') out += '\\r';
    else if (c === '\t') out += '\\t';
    else if (c !== ' ' && NOT_PRINTABLE.test(c)) {
      out += cp <= 0xff ? '\\x' + cp.toString(16).padStart(2, '0') : cp <= 0xffff ? '\\u' + cp.toString(16).padStart(4, '0') : '\\U' + cp.toString(16).padStart(8, '0');
    } else out += c;
  }
  return q + out + q;
}

/** int(s) en base 10. */
function pyInt(s: string): number {
  const t = pyStrip(s);
  if (!/^[+-]?\d+(?:_\d+)*$/.test(t)) throw new PyError(`invalid literal for int() with base 10: ${pyRepr(s)}`);
  const v = Number(t.replace(/_/g, ''));
  return Object.is(v, -0) ? 0 : v;
}

/** bytes.decode('utf-8') strict, avec le message d'erreur de Python. */
function pyDecodeUtf8(b: Uint8Array): string {
  const hex = (v: number) => '0x' + v.toString(16).padStart(2, '0');
  let i = 0;
  while (i < b.length) {
    const c = b[i];
    if (c < 0x80) { i++; continue; }
    let need = 0;
    let lo = 0x80;
    let hi = 0xbf;
    if (c >= 0xc2 && c <= 0xdf) need = 1;
    else if (c >= 0xe0 && c <= 0xef) { need = 2; if (c === 0xe0) lo = 0xa0; if (c === 0xed) hi = 0x9f; }
    else if (c >= 0xf0 && c <= 0xf4) { need = 3; if (c === 0xf0) lo = 0x90; if (c === 0xf4) hi = 0x8f; }
    else throw new PyError(`'utf-8' codec can't decode byte ${hex(c)} in position ${i}: invalid start byte`);
    for (let k = 1; k <= need; k++) {
      if (i + k >= b.length) {
        const end = b.length - 1;
        throw new PyError(end > i
          ? `'utf-8' codec can't decode bytes in position ${i}-${end}: unexpected end of data`
          : `'utf-8' codec can't decode byte ${hex(c)} in position ${i}: unexpected end of data`);
      }
      const cc = b[i + k];
      const okRange = k === 1 ? cc >= lo && cc <= hi : cc >= 0x80 && cc <= 0xbf;
      if (!okRange) {
        throw new PyError(k === 1
          ? `'utf-8' codec can't decode byte ${hex(c)} in position ${i}: invalid continuation byte`
          : `'utf-8' codec can't decode bytes in position ${i}-${i + k - 1}: invalid continuation byte`);
      }
    }
    i += need + 1;
  }
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(b);
}

/** Path(nom).suffix et Path(nom).stem. */
function pathParts(fileName: string): { stem: string; suffix: string } {
  const name = fileName.split('/').pop() as string;
  const i = name.lastIndexOf('.');
  return i > 0 && i < name.length - 1 ? { stem: name.slice(0, i), suffix: name.slice(i) } : { stem: name, suffix: '' };
}

// ---------------------------------------------------------------------------------------------- maze_io.py

type Walls = [number, number, number, number];

/** enforce_consistency : bordures fermées, murs symétriques entre cases voisines → Grid (bits N E S O). */
function enforceConsistency(size: number, grid: Map<string, Walls>, name: string): Grid {
  const mut: Walls[][] = [];
  for (let x = 0; x < size; x++) {
    mut.push([]);
    for (let y = 0; y < size; y++) mut[x].push([...(grid.get(`${x},${y}`) ?? [0, 0, 0, 0])] as Walls);
  }
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      if (y === size - 1) mut[x][y][0] = 1;
      if (x === size - 1) mut[x][y][1] = 1;
      if (y === 0) mut[x][y][2] = 1;
      if (x === 0) mut[x][y][3] = 1;
      if (x + 1 < size) {
        const ew = mut[x][y][1] || mut[x + 1][y][3] ? 1 : 0;
        mut[x][y][1] = ew;
        mut[x + 1][y][3] = ew;
      }
      if (y + 1 < size) {
        const ns = mut[x][y][0] || mut[x][y + 1][2] ? 1 : 0;
        mut[x][y][0] = ns;
        mut[x][y + 1][2] = ns;
      }
    }
  }
  const walls = new Uint8Array(size * size);
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) walls[y * size + x] = mut[x][y].reduce((m, v, d) => m | (v ? 1 << d : 0), 0);
  }
  return { name, size, walls };
}

export function parseNumText(content: string, name: string): Grid {
  const grid = new Map<string, Walls>();
  for (const raw of pySplitlines(content)) {
    const line = pyStrip(raw);
    if (!line) continue;
    const toks = pySplit(line);
    const vals: number[] = [];
    for (let k = 0; k < toks.length && k < 7; k++) vals.push(pyInt(toks[k])); // le dépaquetage lit au plus 7 valeurs
    if (vals.length < 6) throw new PyError(`not enough values to unpack (expected 6, got ${vals.length})`);
    if (vals.length > 6) throw new PyError('too many values to unpack (expected 6)');
    const [x, y, n, e, s, w] = vals;
    grid.set(`${x},${y}`, [n, e, s, w]);
  }
  const size = Math.floor(Math.sqrt(grid.size));
  if (size * size !== grid.size || size === 0) throw new PyError('Format .num invalide : grille carrée attendue.');
  return enforceConsistency(size, grid, name);
}

export function parseTxtText(content: string, name: string): Grid {
  const lines = pySplitlines(content).filter((ln) => pyStrip(ln)).map((ln) => Array.from(ln));
  const size = Math.floor((lines.length - 1) / 2);
  if (size <= 0 || lines.length !== 2 * size + 1) throw new PyError('Format .txt invalide : dimensions ASCII incorrectes.');
  const at = (line: string[], i: number): string => {
    if (i >= line.length) throw new PyError('string index out of range');
    return line[i];
  };
  const dash = (line: string[], x: number) => (line.slice(1 + 4 * x, 4 + 4 * x).includes('-') ? 1 : 0);
  const grid = new Map<string, Walls>();
  for (let y = 0; y < size; y++) {
    const top = lines[2 * (size - 1 - y)];
    const mid = lines[2 * (size - 1 - y) + 1];
    const bot = lines[2 * (size - 1 - y) + 2];
    for (let x = 0; x < size; x++) {
      const n = dash(top, x);
      const e = at(mid, 4 * (x + 1)) === '|' ? 1 : 0;
      const s = dash(bot, x);
      const w = at(mid, 4 * x) === '|' ? 1 : 0;
      grid.set(`${x},${y}`, [n, e, s, w]);
    }
  }
  return enforceConsistency(size, grid, name);
}

const wallBits = (g: Grid, x: number, y: number): Walls =>
  [0, 1, 2, 3].map((d) => (gHas(g, y * g.size + x, d) ? 1 : 0)) as Walls;

export function serializeNum(g: Grid): string {
  const lines: string[] = [];
  for (let x = 0; x < g.size; x++) for (let y = 0; y < g.size; y++) lines.push(`${x} ${y} ${wallBits(g, x, y).join(' ')}`);
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------------------------- formulaire

/**
 * Conversions des champs Form() de FastAPI (int, float, bool). Un champ absent ou vide prend sa valeur par défaut ;
 * une valeur invalide donne une erreur, et FastAPI les renvoie toutes ensemble (422).
 */
interface FormIssue { type: string; loc: [string, string]; msg: string; input: string }
class FormIssues {
  readonly list: FormIssue[] = [];
  add(field: string, type: string, msg: string, input: string): void {
    this.list.push({ type, loc: ['body', field], msg, input });
  }
}
function formInt(v: string | null, field: string, def: number, issues: FormIssues): number {
  if (v === null || v === '') return def;
  const t = v.trim();
  if (/^[+-]?\d+(?:_\d+)*$/.test(t)) return Number(t.replace(/_/g, ''));
  if (/^[+-]?\d+\.0*$/.test(t)) return Number(t);
  issues.add(field, 'int_parsing', 'Input should be a valid integer, unable to parse string as an integer', v);
  return def;
}
function formFloat(v: string | null, field: string, def: number, issues: FormIssues): number {
  if (v === null || v === '') return def;
  const t = v.trim().toLowerCase();
  const num = /^[+-]?(\d+(_\d+)*)?(\.(\d+(_\d+)*)?)?(e[+-]?\d+)?$/.test(t) && /\d/.test(t) ? Number(t.replace(/_/g, '')) : NaN;
  if (Number.isFinite(num)) return num;
  if (/^[+-]?(inf|infinity)$/.test(t)) return t.startsWith('-') ? -Infinity : Infinity;
  if (/^[+-]?nan$/.test(t)) return NaN;
  issues.add(field, 'float_parsing', 'Input should be a valid number, unable to parse string as a number', v);
  return def;
}
function formBool(v: string | null, field: string, def: boolean, issues: FormIssues): boolean {
  if (v === null || v === '') return def;
  const t = v.trim().toLowerCase();
  if (['1', 'on', 't', 'true', 'y', 'yes'].includes(t)) return true;
  if (['0', 'off', 'f', 'false', 'n', 'no'].includes(t)) return false;
  issues.add(field, 'bool_parsing', 'Input should be a valid boolean, unable to interpret input', v);
  return def;
}

// ---------------------------------------------------------------------------------------------- app.py

/** Image de contrôle : image redressée en couleur + murs détectés, cv2.line(…, (60, 200, 80) BGR, épaisseur 2). */
export function debugOverlayRgba(conv: ImageConversion): { width: number; height: number; rgba: Uint8ClampedArray } {
  const { warped, size } = conv;
  const W = warped.width;
  const H = warped.height;
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const v = warped.data[i];
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = v;
    rgba[i * 4 + 3] = 255;
  }
  const fill = (xa: number, xb: number, ya: number, yb: number) => {
    const x0 = Math.max(0, xa);
    const x1 = Math.min(W - 1, xb);
    const y0 = Math.max(0, ya);
    const y1 = Math.min(H - 1, yb);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const o = (y * W + x) * 4;
        rgba[o] = 80;
        rgba[o + 1] = 200;
        rgba[o + 2] = 60;
      }
    }
  };
  // tracé de cv2.line d'épaisseur 2 pour un segment horizontal ou vertical (vérifié pixel à pixel contre OpenCV) :
  // bande de 3 px centrée sur le segment, plus 1 px au-delà de chaque extrémité
  const line = (xa: number, ya: number, xb: number, yb: number) => {
    if (ya === yb) {
      const a = Math.min(xa, xb);
      const b = Math.max(xa, xb);
      fill(a, b, ya - 1, ya + 1);
      fill(a - 1, a - 1, ya, ya);
      fill(b + 1, b + 1, ya, ya);
    } else {
      const a = Math.min(ya, yb);
      const b = Math.max(ya, yb);
      fill(xa - 1, xa + 1, a, b);
      fill(xa, xa, a - 1, a - 1);
      fill(xa, xa, b + 1, b + 1);
    }
  };
  const cell = W / size;
  const rnd = (v: number) => {
    const f = Math.floor(v);
    const d = v - f;
    return d > 0.5 || (d === 0.5 && f % 2 !== 0) ? f + 1 : f; // round() de Python
  };
  const g = conv.grid;
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const [n, e, s, w] = wallBits(g, x, y);
      const r = size - 1 - y;
      const x0 = rnd(x * cell);
      const x1 = rnd((x + 1) * cell);
      const y0 = rnd(r * cell);
      const y1 = rnd((r + 1) * cell);
      if (n) line(x0, y0, x1, y0);
      if (e) line(x1, y0, x1, y1);
      if (s) line(x0, y1, x1, y1);
      if (w) line(x0, y0, x0, y1);
    }
  }
  return { width: W, height: H, rgba };
}

/** analyze_maze de app.py. */
export async function analyzeRequest(req: AnalyzeRequest, tools: ImageTools | null): Promise<AnalyzeResponse> {
  const issues = new FormIssues();
  const size = formInt(req.size, 'size', 0, issues);
  const forwardCost = formFloat(req.forwardCost, 'forward_cost', 1.0, issues);
  const turnCost = formFloat(req.turnCost, 'turn_cost', 2.0, issues);
  const exploration = formBool(req.exploration, 'exploration', true, issues);
  if (issues.list.length) return { status: 422, body: { detail: issues.list } };

  const filename = req.fileName || 'maze';
  const { stem, suffix } = pathParts(filename);
  const ext = suffix.toLowerCase();

  let grid: Grid;
  let debugImage: string | null = null;
  try {
    if (ext === '.num') grid = parseNumText(pyDecodeUtf8(req.bytes), stem);
    else if (ext === '.txt') grid = parseTxtText(pyDecodeUtf8(req.bytes), stem);
    else {
      const gray = tools ? await tools.decodeGray(req.bytes, filename) : null;
      if (!gray) throw new PyError("Impossible de décoder l'image fournie.");
      const conv = convertGrayImage(gray, size, stem);
      grid = conv.grid;
      if (tools) debugImage = await tools.encodeDebugPng(debugOverlayRgba(conv));
    }
  } catch (exc) {
    if (exc instanceof PyError || exc instanceof Error) return { status: 400, body: { detail: exc.message } };
    throw exc;
  }

  try {
    const n = grid.size;
    const evalExp = evaluateAll(grid, forwardCost, turnCost, true);
    const evalFull = evaluateAll(grid, forwardCost, turnCost, false);
    const active = exploration ? evalExp : evalFull;
    const ieee = checkIeee2020Compliance(grid);
    const goals = ieeeGoals(n).map(([x, y]) => [x, y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cells: number[][] = [];
    for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) cells.push([x, y, ...wallBits(grid, x, y)]);
    return {
      status: 200,
      body: {
        maze_name: stem,
        size: n,
        ieee_entrances: ieee.entrances,
        ieee_compliant_goal: ieee.entrances === 1,
        ieee_report: ieee,
        goals,
        cells,
        debug_image: debugImage,
        num_content: serializeNum(grid),
        txt_content: teamTxt(grid),
        csv_content: benchmarkCsv(evalExp, evalFull),
        with_exploration: evalExp,
        without_exploration: evalFull,
        ...active,
      },
    };
  } catch {
    // exception hors du try de app.py : uvicorn répond « Internal Server Error » en texte
    return { status: 500, body: null, text: 'Internal Server Error' };
  }
}
