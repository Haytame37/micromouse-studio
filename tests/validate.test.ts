import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate } from '../src/core/validate.ts';
import { buildPlan, sanitizeProject, majorityRatio } from '../src/core/project.ts';
import { projectWith, fakeAssets } from './helpers.ts';

const codes = (v: ReturnType<typeof validate>) => v.issues.map((i) => `${i.severity}:${i.code}`);

test('projet valide', () => {
  const { p, assets } = projectWith(8);
  const v = validate(p, buildPlan(p, assets), assets);
  assert.ok(v.ok, JSON.stringify(v.issues));
});

test('clôture obligatoire', () => {
  const { p, assets } = projectWith(3);
  p.closing = null;
  const v = validate(p, buildPlan(p, assets), assets);
  assert.equal(v.ok, false);
  assert.ok(codes(v).includes('error:closing'));
});

test('couverture activée sans slide', () => {
  const { p, assets } = projectWith(3);
  p.cover = null;
  const v = validate(p, buildPlan(p, assets), assets);
  assert.ok(codes(v).includes('error:cover'));
});

test('mode manuel : arrêt vide interdit', () => {
  const { p, assets } = projectWith(3, { stopsMode: 'manual', groups: [['s0'], [], ['s1', 's2']] });
  const v = validate(p, buildPlan(p, assets), assets);
  assert.equal(v.ok, false);
  assert.ok(codes(v).includes('error:emptyStop'));
});

test('mode manuel : K > capacité bloque', () => {
  const groups = Array.from({ length: 150 }, (_, i) => [`s${i}`]);
  const { p, assets } = projectWith(150, { stopsMode: 'manual', groups });
  const plan = buildPlan(p, assets);
  const v = validate(p, plan, assets);
  assert.ok(codes(v).includes('error:capacity'), JSON.stringify(codes(v)));
  assert.equal(v.ok, false);
});

test('plafond par arrêt impossible → bloque avec message précis', () => {
  const { p, assets } = projectWith(300, { maxPerStop: 1 });
  const plan = buildPlan(p, assets);
  const v = validate(p, plan, assets);
  assert.ok(codes(v).includes('error:perStop'));
  const msg = v.issues.find((i) => i.code === 'perStop')?.message ?? '';
  assert.match(msg, /300 slides/);
});

test('ratios mixtes → avertissement, ratio majoritaire retenu', () => {
  const { p } = projectWith(5);
  const assets = fakeAssets(7);
  assets.set('a2', { id: 'a2', name: 'x.png', width: 1024, height: 768 });
  const plan = buildPlan(p, assets);
  assert.ok(Math.abs(plan.panelRatio - 16 / 9) < 0.01);
  const v = validate(p, plan, assets);
  assert.ok(codes(v).includes('warning:ratios'));
  assert.ok(v.ok);
  assert.deepEqual(majorityRatio([]), { ratio: 16 / 9, mixed: false });
});

test('slide manquante → avertissement, pas d\'erreur', () => {
  const { p, assets } = projectWith(3);
  assets.delete('a1');
  const v = validate(p, buildPlan(p, assets), assets);
  assert.ok(codes(v).includes('warning:missing'));
  assert.ok(v.ok);
});

test('sanitizeProject tolère n\'importe quelle entrée', () => {
  for (const raw of [null, 3, 'x', {}, { seed: 'a', content: 'b', groups: [1, [2, 's']] }, { stopsMode: 'manual', content: [{ id: 'a', assetId: 'b' }], groups: [] }]) {
    const p = sanitizeProject(raw);
    assert.equal(p.version, 1);
    assert.ok(Array.isArray(p.content));
  }
  const p = sanitizeProject({ stopsMode: 'manual', content: [{ id: 'a', assetId: 'b' }, { id: 'c', assetId: 'd' }], groups: [['c']] });
  assert.deepEqual(p.groups, [['c', 'a']]);
  assert.deepEqual(p.content.map((r) => r.id), ['c', 'a']);
});
