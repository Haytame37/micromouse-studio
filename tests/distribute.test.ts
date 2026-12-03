import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupSizes, autoStopCount, autoGroups, wantedStops } from '../src/core/distribute.ts';
import { buildPlan } from '../src/core/project.ts';
import { buildNavPlan } from '../src/core/nav.ts';
import { projectWith } from './helpers.ts';

test('exemple du cahier des charges : M = 25, K = 10 → 5 groupes de 3 et 5 de 2, alternés', () => {
  const g = groupSizes(25, 10);
  assert.equal(g.length, 10);
  assert.equal(g.filter((n) => n === 3).length, 5);
  assert.equal(g.filter((n) => n === 2).length, 5);
  assert.deepEqual(g, [3, 2, 3, 2, 3, 2, 3, 2, 3, 2]);
});

test('groupSizes : somme = M, écart ≤ 1, gros groupes répartis uniformément', () => {
  for (let M = 0; M <= 120; M++) {
    for (let K = 1; K <= 40; K++) {
      const g = groupSizes(M, K);
      if (M === 0) {
        assert.equal(g.length, 0);
        continue;
      }
      assert.equal(g.length, K);
      assert.equal(g.reduce((a, b) => a + b, 0), M);
      assert.ok(Math.max(...g) - Math.min(...g) <= 1);
      // uniformité : sur tout préfixe, le nombre de gros groupes s'écarte d'au plus 1 de la proportion idéale
      const big = Math.ceil(M / K);
      const extra = M % K;
      if (extra === 0) continue;
      let count = 0;
      for (let j = 0; j < K; j++) {
        if (g[j] === big) count++;
        assert.ok(Math.abs(count - ((j + 1) * extra) / K) <= 1, `M=${M} K=${K}`);
      }
    }
  }
});

test('autoStopCount : K = min(M, maxStops, C), relevé si maxPerStop l\'exige', () => {
  assert.deepEqual(autoStopCount(0, 10, 30, 3), { K: 0, ok: true, raised: false });
  assert.equal(autoStopCount(25, 10, 30, 3).K, 10);
  assert.equal(autoStopCount(5, 10, 30, 3).K, 5);
  assert.equal(autoStopCount(25, 40, 12, 3).K, 12);
  const r = autoStopCount(40, 10, 30, 2);
  assert.equal(r.K, 20);
  assert.ok(r.raised && r.ok);
  const imp = autoStopCount(100, 10, 20, 2);
  assert.equal(imp.ok, false);
  assert.equal(imp.K, 20);
  assert.equal(wantedStops(40, 10, 2), 20);
});

test('autoGroups conserve l\'ordre', () => {
  const items = Array.from({ length: 23 }, (_, i) => i);
  const g = autoGroups(items, 7);
  assert.deepEqual(g.flat(), items);
});

const MS = [0, 1, 2, 3, 8, 25, 40, 60, 300];
for (const M of MS) {
  test(`plan complet : M = ${M} × maxStops × maxPerStop`, () => {
    for (const maxStops of [1, 5, 10, 20]) {
      for (const maxPerStop of [1, 2, 4, 12]) {
        for (const cover of [true, false]) {
          const { p, assets } = projectWith(M, { maxStops, maxPerStop, cover });
          const plan = buildPlan(p, assets);
          const C = plan.search.capacity;
          // numérotation : couverture, contenu, clôture
          assert.equal(plan.S, M + 1 + (cover ? 1 : 0));
          if (cover) assert.equal(plan.slides[0].role, 'cover');
          const last = plan.slides[plan.S - 1];
          assert.equal(last.role, 'closing');
          assert.ok(plan.K <= C);
          if (plan.perStopImpossible) {
            assert.ok(Math.ceil(M / Math.min(C, M)) > maxPerStop);
            continue;
          }
          // ordre conservé et toutes les slides placées
          const placed = plan.stops.flatMap((s) => s.slides.map((i) => plan.slides[i].ref.id));
          assert.deepEqual(placed, p.content.map((r) => r.id));
          const sizes = plan.stops.map((s) => s.slides.length);
          if (M > 0) {
            assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, 'groupes déséquilibrés');
            assert.ok(Math.max(...sizes) <= maxPerStop, 'plafond maxPerStop dépassé');
            assert.ok(sizes.every((n) => n > 0), 'arrêt vide');
            const expected = Math.min(C, Math.max(Math.min(M, maxStops), Math.ceil(M / maxPerStop)));
            assert.equal(plan.K, expected);
          } else {
            assert.equal(plan.K, 0);
          }
          // la clôture est au centre ; la dernière slide de contenu est sur le dernier arrêt-mur
          const nav = buildNavPlan(plan, { seed: plan.search.mazeSeed, speedReactions: true, wallHits: true });
          const goal = nav.positions[nav.goalPos];
          assert.equal(goal.kind, 'goal');
          assert.equal(goal.slide, last.index);
          assert.equal(goal.s, nav.traj.goalS);
          if (M > 0) {
            const lastContent = plan.slides[plan.S - 2];
            assert.equal(lastContent.stop, plan.K - 1);
            assert.equal(nav.positions[nav.slideToPos[lastContent.index]].kind, 'stop');
          }
        }
      }
    }
  });
}

test('critère : M = 25, maxStops = 10 → 10 arrêts de 2 ou 3 slides, ordre conservé', () => {
  const { p, assets } = projectWith(25, { maxStops: 10, maxPerStop: 4 });
  const plan = buildPlan(p, assets);
  assert.equal(plan.K, 10);
  const sizes = plan.stops.map((s) => s.slides.length);
  assert.ok(sizes.every((n) => n === 2 || n === 3));
  assert.equal(sizes.reduce((a, b) => a + b, 0), 25);
});

test('critère : M ≤ capacité et maxStops ≥ M → une slide par arrêt', () => {
  for (const M of [1, 2, 5, 8, 12]) {
    const { p, assets } = projectWith(M, { maxStops: 20 });
    const plan = buildPlan(p, assets);
    assert.equal(plan.K, M);
    assert.ok(plan.stops.every((s) => s.slides.length === 1));
  }
});

test('mode manuel : groupes respectés, ids inconnus ignorés', () => {
  const { p, assets } = projectWith(6, {
    stopsMode: 'manual',
    groups: [['s0', 's1', 's2'], ['s3'], ['s4', 's5', 'inconnu']],
  });
  const plan = buildPlan(p, assets);
  assert.equal(plan.K, 3);
  assert.deepEqual(plan.stops.map((s) => s.slides.length), [3, 1, 2]);
});

test('option « une slide par mur » : K = M, sinon erreur explicite', async () => {
  const { validate } = await import('../src/core/validate.ts');
  const { p, assets } = projectWith(15, { maxStops: 5, maxPerStop: 4 });
  p.settings.multiPerWall = false;
  const plan = buildPlan(p, assets);
  assert.equal(plan.K, 15);
  assert.ok(plan.stops.every((s) => s.slides.length === 1));
  const big = projectWith(200, {});
  big.p.settings.multiPerWall = false;
  const plan2 = buildPlan(big.p, big.assets);
  const v = validate(big.p, plan2, big.assets);
  assert.equal(v.ok, false);
  assert.match(v.issues.find((i) => i.code === 'perStop')?.message ?? '', /Une slide par mur/);
  // mode manuel incompatible
  const man = projectWith(4, { stopsMode: 'manual', groups: [['s0', 's1'], ['s2', 's3']] });
  man.p.settings.multiPerWall = false;
  const v2 = validate(man.p, buildPlan(man.p, man.assets), man.assets);
  assert.ok(v2.issues.some((i) => i.code === 'onePerWall'));
});
