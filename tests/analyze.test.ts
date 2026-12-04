// Moteur IEEE de l'équipe : le port TypeScript doit donner exactement les résultats du moteur Python d'origine.
// tests/fixtures/moteur-equipe.json contient, pour 22 labyrinthes (14 de compétition + 8 du générateur du Studio),
// la sortie de evaluate_all (empreinte SHA-256 de tous les champs sauf time_ms) pour 3 pénalités de virage × 2 modes,
// et le rapport check_ieee_2020_compliance, calculés avec le code Python de l'équipe.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseTxt, type Grid } from '../src/core/grid.ts';
import { benchmarkCsv, checkIeee2020Compliance, evaluateAll, pyRound, teamTxt } from '../src/core/analyze.ts';
import {
  badgeText, buildTimeline, clampMaxSec, clampRuns, dashboardKpis, firstSpeedIndex, initialPlayback, intervalMs, tick,
  type TeamPlayback,
} from '../src/sim/teamPlayback.ts';

interface Fixture {
  mazes: Record<string, { size: number; walls: string; ieee: unknown; runs: Record<string, { sha256: string; mms: Record<string, number> }> }>;
}
const fixture = JSON.parse(readFileSync(new URL('./fixtures/moteur-equipe.json', import.meta.url), 'utf8')) as Fixture;
const gridOf = (name: string): Grid => {
  const m = fixture.mazes[name];
  return { name, size: m.size, walls: Uint8Array.from(Buffer.from(m.walls, 'hex')) };
};
const canon = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canon).join(',')}]`
    : v && typeof v === 'object' ? `{${Object.keys(v).filter((k) => k !== 'time_ms').sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`
      : JSON.stringify(v);

test('round() de Python : arrondi au pair', () => {
  assert.equal(pyRound(0.5), 0);
  assert.equal(pyRound(1.5), 2);
  assert.equal(pyRound(2.5), 2);
  assert.equal(pyRound(1872.5), 1872);
  assert.equal(pyRound(1873.5), 1874);
  assert.equal(pyRound(78.96, 1), 79);
});

test('moteur IEEE : résultats identiques au moteur Python (22 labyrinthes × 3 pénalités × 2 modes)', () => {
  const names = Object.keys(fixture.mazes);
  assert.equal(names.length, 22);
  let checked = 0;
  for (const name of names) {
    const g = gridOf(name);
    assert.deepEqual(checkIeee2020Compliance(g), fixture.mazes[name].ieee, `${name} : rapport IEEE`);
    for (const [key, want] of Object.entries(fixture.mazes[name].runs)) {
      const [tc, exp] = key.split(':');
      const got = evaluateAll(g, 1, Number(tc), exp === 'True');
      assert.deepEqual(Object.fromEntries(got.benchmarks.map((b) => [b.id, b.mms_score])), want.mms, `${name} ${key} : Score MMS`);
      assert.equal(createHash('sha256').update(canon(got)).digest('hex'), want.sha256, `${name} ${key} : chemins et métriques`);
      checked++;
    }
  }
  assert.equal(checked, 22 * 6);
});

test('moteur IEEE : propriétés (Dijkstra = A* en coût, BFS le plus court, exploration ≤ connaissance totale)', () => {
  for (const name of Object.keys(fixture.mazes)) {
    const g = gridOf(name);
    const full = evaluateAll(g, 1, 2, false);
    const by = Object.fromEntries(full.benchmarks.map((b) => [b.id, b]));
    assert.equal(by.astar.weighted_cost, by.dijkstra.weighted_cost, name);
    assert.ok(by.bfs.speed_steps <= by.astar.speed_steps, name);
    assert.equal(full.shortest_path.total_steps, by.bfs.speed_steps, name);
    const exp = evaluateAll(g, 1, 2, true);
    for (const b of exp.benchmarks) {
      if (!b.reached_goal) continue;
      assert.ok(b.mms_score <= by[b.id].mms_score, `${name} ${b.id} : l'exploration coûte des points`);
      assert.deepEqual(b.search_path[0], [0, 0]);
      assert.deepEqual(b.path[0], [0, 0]);
    }
  }
});

test('exports : .txt de l\'équipe relu à l\'identique, CSV « 2 modes inclus »', () => {
  const g = gridOf('AAMC23Maze.txt');
  const txt = teamTxt(g);
  assert.ok(txt.startsWith('+---+'));
  assert.deepEqual([...parseTxt(txt).walls], [...g.walls]);
  const csv = benchmarkCsv(evaluateAll(g, 1, 2, true), evaluateAll(g, 1, 2, false));
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines[0], 'Algorithme,Mode,But_Atteint,Score_MMS,Pas_Totaux,Pas_Exploration,Best_Run_Pas,Virages_90,Cases_Explorees,Cout_Pondere,Temps_ms');
  assert.equal(lines.length, 9);
  assert.match(lines[1], /^BFS \(Plus court chemin\),IEEE \(Exploration\),Oui,\d+,\d+,\d+,\d+,\d+,\d+,\d+\.\d,[\d.]+$/);
  assert.match(lines[5], /,Connaissance totale,/);
});

test('lecture animée : Runs, Temps max et enchaînement sur le Fast Run (logique de Maze3D.jsx)', () => {
  const g = gridOf('AAMC23Maze.txt');
  const bench = evaluateAll(g, 1, 2, true).benchmarks.find((b) => b.id === 'flood_fill')!;
  const one = buildTimeline(bench, g.size, 1);
  const three = buildTimeline(bench, g.size, 3);
  const nSearch = bench.search_path.length;
  assert.equal(one.length, nSearch + bench.path.length);
  assert.equal(three.length, 3 * nSearch + bench.path.length);
  assert.equal(three[nSearch].runNum, 2);
  assert.equal(firstSpeedIndex(three), 3 * nSearch);
  assert.equal(clampRuns(9), 5);
  assert.equal(clampRuns(0), 1);
  assert.equal(clampMaxSec(1), 3);
  assert.equal(intervalMs(1), 450);
  assert.equal(intervalMs(5), 90);
  assert.equal(intervalMs(10), 45);

  // sans limite de temps : on parcourt tout, puis on s'arrête sur le dernier pas
  let st: TeamPlayback = { ...initialPlayback(), playing: true };
  let guard = 0;
  while (st.playing && guard++ < 100000) st = tick(st, one, 10, 600);
  assert.equal(st.stepIdx, one.length - 1);
  assert.ok(!st.timedOutNoGoal);

  // temps max court, but déjà atteint : saut direct au Fast Run
  const goalIdx = one.findIndex((f) => f.reachedGoalOnce);
  const limit = Math.ceil((goalIdx + 3) * intervalMs(5)) / 1000;
  st = { ...initialPlayback(), playing: true };
  while (st.playing && st.stepIdx < firstSpeedIndex(one)) st = tick(st, one, 5, limit);
  assert.equal(st.stepIdx, firstSpeedIndex(one));
  assert.ok(st.playing);
  assert.equal(badgeText(one, st, limit)?.kind, 'teal');

  // temps max atteint avant le but : arrêt et badge rouge, mot pour mot
  st = { ...initialPlayback(), playing: true };
  while (st.playing) st = tick(st, one, 1, 3);
  assert.ok(st.timedOutNoGoal);
  assert.ok(st.stepIdx < goalIdx);
  assert.match(badgeText(one, st, 3)!.text, /^⏱ Temps max atteint \(\d+ cases explorées — centre non atteint\)$/);
  assert.match(badgeText(one, { ...initialPlayback(), stepIdx: 4, exploreElapsedSec: 0.36 }, 20)!.text, /^Exploration Run 1\/1 • \d+ cases \(0\.4s\/20s\)$/);

  // tableau de bord
  const view = evaluateAll(g, 1, 2, true);
  const k = dashboardKpis({ ...view, size: g.size });
  assert.ok(k.speedRatioPct > 0 && k.speedRatioPct <= 100);
  assert.ok(k.explorePct > 0 && k.explorePct <= 100);
});
