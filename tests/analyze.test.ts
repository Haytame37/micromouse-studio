// Moteur IEEE de l'équipe (utilisé par src/equipe/api.ts, à la place de son serveur) : le port TypeScript doit donner
// exactement les résultats du moteur Python d'origine.
// tests/fixtures/moteur-equipe.json contient, pour 22 labyrinthes (14 de compétition + 8 du générateur du Studio),
// la sortie de evaluate_all (empreinte SHA-256 de tous les champs sauf time_ms) pour 3 pénalités de virage × 2 modes,
// et le rapport check_ieee_2020_compliance, calculés avec le code Python de l'équipe.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseTxt, type Grid } from '../src/core/grid.ts';
import { benchmarkCsv, checkIeee2020Compliance, evaluateAll, pyRound, teamTxt } from '../src/equipe/analyze.ts';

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
