import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bomTotals, buildPlanOf, defaultBuild, formatMoney, lineTotal, mazeCounts, partIndex, partTargets, sanitizeBuild,
  PART_KEYS, type BomLine,
} from '../src/core/bom.ts';
import { generateMaze } from '../src/core/maze.ts';
import { buildPlan, sanitizeProject } from '../src/core/project.ts';
import { projectWith } from './helpers.ts';

test('nombre de murs et de poteaux calculé sur le labyrinthe', () => {
  const maze = generateMaze(2026);
  const c = mazeCounts(maze);
  assert.equal(c.posts, 17 * 17 - 1);
  // 544 murs possibles − 255 ouvertures d'un labyrinthe parfait − centre − boucles de compétition (10 à 16 + île)
  assert.ok(c.walls >= 255 && c.walls <= 285, `murs = ${c.walls}`);
});

test('totaux : robot, labyrinthe, total au centime près', () => {
  const lines: BomLine[] = [
    { id: 'a', name: 'A', detail: '', cat: 'robot', qty: 3, auto: null, unit: 0.1, parts: [] },
    { id: 'b', name: 'B', detail: '', cat: 'robot', qty: 1, auto: null, unit: 0.2, parts: [] },
    { id: 'c', name: 'C', detail: '', cat: 'maze', qty: 0, auto: 'walls', unit: 2.5, parts: ['walls'] },
  ];
  const t = bomTotals(lines, { walls: 100, posts: 288 });
  assert.equal(t.robot, 0.5);
  assert.equal(t.maze, 250);
  assert.equal(t.total, 250.5);
  assert.equal(lineTotal(lines[2], null), 0, 'sans labyrinthe, la quantité saisie est utilisée');
});

test('format : milliers séparés, virgule décimale, devise', () => {
  assert.equal(formatMoney(3867, 'DH', false), '3 867 DH');
  assert.equal(formatMoney(1455.5, 'DH', true), '1 455,50 DH');
  assert.equal(formatMoney(0.999, 'DH', true), '1,00 DH');
  assert.equal(formatMoney(12, '', false), '12');
});

test('nettoyage : valeurs hors bornes, pièces inconnues, ids en double', () => {
  const b = sanitizeBuild({
    enabled: true, advance: 'manual', stepDur: 99, currency: '  MAD ', lines: [
      { id: 'x', name: '  Moteur   N20 ', qty: '2,5', unit: -4, parts: ['motors', 'motors', 'laser'], cat: 'robot' },
      { id: 'x', name: '', qty: 1, unit: 10, parts: [], cat: 'maze', auto: 'walls' },
      null,
    ],
  });
  assert.equal(b.advance, 'manual');
  assert.equal(b.stepDur, 15);
  assert.equal(b.currency, 'MAD');
  assert.equal(b.lines.length, 2);
  assert.equal(b.lines[0].name, 'Moteur N20');
  assert.equal(b.lines[0].qty, 2.5);
  assert.equal(b.lines[0].unit, 0);
  assert.deepEqual(b.lines[0].parts, ['motors']);
  assert.notEqual(b.lines[0].id, b.lines[1].id);
  assert.equal(b.lines[1].name, 'Composant');
  assert.equal(b.lines[1].auto, 'walls');
});

test('un ancien projet (sans coûts) reçoit la liste par défaut', () => {
  const p = sanitizeProject({ seed: 5, content: [] });
  assert.equal(p.build.enabled, true);
  assert.ok(p.build.lines.length >= 10);
  assert.ok(p.build.lines.some((l) => l.cat === 'maze') && p.build.lines.some((l) => l.cat === 'robot'));
});

test('plan d\'assemblage : cumuls croissants, apparition des pièces à la bonne étape', () => {
  const { p, assets } = projectWith(5, { build: true });
  const plan = buildPlan(p, assets);
  const bp = plan.build;
  assert.ok(bp);
  if (!bp) return;
  assert.equal(bp.steps.length, p.build.lines.length);
  let prev = 0;
  for (const s of bp.steps) {
    assert.ok(s.cumTotal >= prev);
    prev = s.cumTotal;
  }
  assert.equal(bp.steps[bp.steps.length - 1].cumTotal, bp.totals.total);
  assert.equal(bp.totals.total, bomTotals(p.build.lines, bp.counts).total);
  // les murs (quantité automatique) suivent le labyrinthe réellement utilisé
  const walls = bp.steps.find((s) => s.line.auto === 'walls');
  assert.equal(walls?.qty, mazeCounts(plan.search.maze).walls);
  const t = new Float32Array(PART_KEYS.length);
  partTargets(bp, -1, t);
  assert.equal(t[partIndex('chassis')], 0);
  partTargets(bp, 0, t);
  assert.equal(t[partIndex('chassis')], 1);
  assert.equal(t[partIndex('battery')], 0);
  partTargets(bp, bp.steps.length, t);
  assert.ok(Array.from(t).every((v) => v === 1), 'tout est posé à l\'écran du total');
});

test('pièce non citée : présente d\'emblée ; séquence désactivée ou vide : pas de plan', () => {
  const b = defaultBuild();
  b.lines = b.lines.filter((l) => !l.parts.includes('paint'));
  const bp = buildPlanOf(b, generateMaze(7));
  assert.ok(bp);
  if (bp) assert.equal(bp.firstStep[partIndex('paint')], -1);
  b.enabled = false;
  assert.equal(buildPlanOf(b, generateMaze(7)), null);
  b.enabled = true;
  b.lines = [];
  assert.equal(buildPlanOf(b, generateMaze(7)), null);
});

test('chronométrage : barrières de départ et d\'arrivée + chronomètre 7 segments, budget inchangé', () => {
  const lines = defaultBuild().lines;
  for (const k of ['startGate', 'finishGate', 'chrono'] as const) {
    const l = lines.filter((x) => x.parts.includes(k));
    assert.equal(l.length, 1, `une ligne pour ${k}`);
    assert.equal(l[0].cat, 'maze');
  }
  // labyrinthe de la présentation (seed 2616 : 274 murs) : 1 552 + 3 609,40 = 5 161,40 DH, comme avant
  const t = bomTotals(lines, { walls: 274, posts: 288 });
  assert.deepEqual(t, { robot: 1552, maze: 3609.4, total: 5161.4 });
  // les barrières et le chronomètre arrivent après la peinture (sur les poteaux, sur le plateau)
  const at = (k: string) => lines.findIndex((x) => x.parts.includes(k as never));
  assert.ok(at('paint') < at('startGate') && at('startGate') < at('finishGate') && at('finishGate') < at('chrono'));
});

test('projet enregistré avant le chronométrage 3D : la ligne « Chronomètre » est détaillée ou équipée', () => {
  const old = defaultBuild();
  const i = old.lines.findIndex((l) => l.parts.includes('startGate'));
  // ancienne liste : une seule ligne « Chronomètre » à 280 DH, sans pièce 3D
  const legacy = old.lines.filter((l) => !l.parts.some((p) => p === 'startGate' || p === 'finishGate' || p === 'chrono'));
  legacy.splice(i, 0, { id: 'chr', name: 'Chronomètre', detail: 'Barrières infrarouges départ et arrivée, Arduino, écran LCD 16 × 2, bip', cat: 'maze', qty: 1, auto: null, unit: 280, parts: [] });
  const counts = { walls: 274, posts: 288 };
  const before = bomTotals(legacy, counts).total;
  const b = sanitizeBuild({ ...old, lines: legacy });
  assert.equal(b.lines.length, legacy.length + 2);
  assert.ok(b.lines.some((l) => l.parts.includes('startGate')) && b.lines.some((l) => l.parts.includes('chrono')));
  assert.ok(!b.lines.some((l) => l.name === 'Chronomètre'));
  assert.equal(bomTotals(b.lines, counts).total, before, 'même total');
  // idempotent
  assert.equal(sanitizeBuild(b).lines.length, b.lines.length);
  // ligne modifiée par l'utilisateur (autre prix) : conservée telle quelle, avec les pièces du chronométrage
  legacy[i] = { ...legacy[i], unit: 300 };
  const c = sanitizeBuild({ ...old, lines: legacy });
  assert.equal(c.lines.length, legacy.length);
  assert.deepEqual(c.lines[i].parts, ['startGate', 'finishGate', 'chrono']);
  assert.equal(c.lines[i].unit, 300);
});
