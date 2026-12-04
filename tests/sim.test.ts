import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { generateMaze } from '../src/core/maze.ts';
import { checkRules, gHas, reachable, goalCells, isGoal, parseNum, parseTxt, toNum, toTxt, type Grid } from '../src/core/grid.ts';
import {
  DEFAULT_MODEL, explore, knownOpen, optimalRun, pathTurns, planPath, simulate, speedRunFrames, straightTime, trueOpen,
  type ExplorerId,
} from '../src/core/solvers.ts';

const MAZES = new URL('../src/sim/mazes/', import.meta.url);
const samples: Grid[] = readdirSync(MAZES).filter((f) => f.endsWith('.txt')).map((f) => parseTxt(readFileSync(new URL(f, MAZES), 'utf8'), f));
const ours = (seed: number): Grid => ({ name: `seed ${seed}`, size: 16, walls: generateMaze(seed).walls });

test('formats mms : lecture des labyrinthes de compétition et aller-retour .txt / .num', () => {
  assert.ok(samples.length >= 12);
  for (const g of samples) {
    assert.ok(g.size === 16 || g.size === 32, g.name);
    assert.deepEqual([...parseTxt(toTxt(g)).walls], [...g.walls], `${g.name} : aller-retour .txt`);
    assert.deepEqual([...parseNum(toNum(g)).walls], [...g.walls], `${g.name} : aller-retour .num`);
    if (g.size === 16) for (const r of checkRules(g)) assert.ok(r.ok, `${g.name} : ${r.rule} (${r.detail})`);
  }
  assert.throws(() => parseNum('0 0 1 1 1'), /invalide/);
  assert.throws(() => parseTxt('o---o\n|   |'), /invalide/);
});

test('floodfill et exploration complète atteignent le but et reviennent, partout', () => {
  const grids = [...samples, ...Array.from({ length: 40 }, (_, s) => ours(s))];
  for (const g of grids) {
    for (const e of ['flood', 'full'] as ExplorerId[]) {
      const ex = explore(g, e);
      assert.equal(ex.outcome, 'ok', `${g.name} ${e}`);
      assert.ok(ex.reachedGoal && ex.returned, `${g.name} ${e}`);
      // chaque déplacement franchit un passage réel entre cases voisines
      for (let i = 1; i < ex.frames.length; i++) {
        const a = ex.frames[i - 1].cell;
        const b = ex.frames[i].cell;
        const d = ex.frames[i].dir;
        assert.ok(!gHas(g, a, d), `${g.name} ${e} : traverse un mur`);
        assert.ok(ex.frames[i].t > ex.frames[i - 1].t);
        assert.equal(b, a + (d === 0 ? g.size : d === 2 ? -g.size : d === 1 ? 1 : -1));
      }
    }
    // exploration complète : toutes les cases atteignables (certains labyrinthes réels ont des cases fermées)
    assert.equal(explore(g, 'full').cells, reachable(g).reduce((a, b) => a + b, 0), g.name);
  }
});

test('suivi de mur : échoue sur nos labyrinthes (but en île), tourne en rond sans erreur', () => {
  for (let s = 0; s < 30; s++) {
    const g = ours(s);
    for (const hand of ['left', 'right'] as ExplorerId[]) {
      const sim = simulate(g, hand, 'astar');
      assert.equal(sim.exploration.reachedGoal, false);
      assert.equal(sim.exploration.outcome, 'loop');
      assert.equal(sim.score, Infinity);
      assert.equal(sim.speed, null);
    }
  }
  // sur au moins un vrai labyrinthe (UK 2017 finale), il réussit : ce n'est pas impossible, juste pas garanti
  const uk = samples.find((g) => g.name.startsWith('uk2017f')) as Grid;
  assert.equal(simulate(uk, 'left', 'astar').exploration.reachedGoal, true);
});

test('planificateurs : Dijkstra = A* en coût, A* développe moins, BFS = moins de cases', () => {
  let astarWins = 0;
  let differs = 0;
  for (const g of [...samples, ...Array.from({ length: 20 }, (_, s) => ours(s))]) {
    const open = trueOpen(g);
    const goals = goalCells(g.size);
    const b = planPath(g.size, open, 0, 0, goals, 'bfs', 2);
    const d = planPath(g.size, open, 0, 0, goals, 'dijkstra', 2);
    const a = planPath(g.size, open, 0, 0, goals, 'astar', 2);
    for (const p of [b, d, a]) {
      assert.equal(p.path[0], 0);
      assert.ok(isGoal(g.size, p.path[p.path.length - 1]));
      assert.equal(p.turns, pathTurns(g.size, p.path, 0));
    }
    assert.equal(a.cost, d.cost, g.name);
    assert.ok(d.cost <= b.cost, g.name);
    assert.ok(b.path.length <= a.path.length, g.name);
    assert.ok(a.expanded <= d.expanded, g.name);
    if (a.expanded < d.expanded) astarWins++;
    if (a.path.length !== b.path.length) differs++;
  }
  assert.ok(astarWins > 10);
  assert.ok(differs >= 3, 'le plus rapide n\'est pas toujours le plus court');
});

test('speed run : seulement sur la carte apprise, jamais meilleur que la carte complète', () => {
  for (const g of samples.slice(0, 6)) {
    const sim = simulate(g, 'flood', 'astar');
    assert.ok(sim.speed);
    const known = knownOpen(sim.exploration.know);
    for (let i = 1; i < sim.speed.plan.path.length; i++) {
      const a = sim.speed.plan.path[i - 1];
      const b = sim.speed.plan.path[i];
      const d = [0, 1, 2, 3].find((k) => b - a === (k === 0 ? g.size : k === 2 ? -g.size : k === 1 ? 1 : -1)) as number;
      assert.ok(known(a, d), 'passage non exploré');
    }
    const opt = optimalRun(g, 'astar');
    assert.ok(opt && opt.plan.cost <= sim.speed.plan.cost);
    // score APEC
    assert.ok(Math.abs(sim.scoreSpeed - (sim.speed.time + sim.exploration.tMaze / 30)) < 1e-9);
    assert.equal(sim.score, Math.min(sim.scoreSearch, sim.scoreSpeed));
  }
});

test('profil de vitesse : temps croissant, cohérent avec la cinématique', () => {
  const { vMax, accel } = DEFAULT_MODEL;
  // départ arrêté, longue ligne : accélération puis palier
  const L = 15 * 0.18;
  const tAll = straightTime(L, L, 0, vMax, vMax, accel);
  assert.ok(Math.abs(tAll - (vMax / accel + (L - (vMax * vMax) / (2 * accel)) / vMax)) < 1e-9);
  let prev = 0;
  for (let k = 1; k <= 15; k++) {
    const t = straightTime(k * 0.18, L, 0, 0.5, vMax, accel);
    assert.ok(t > prev);
    prev = t;
  }
  // une case de l'arrêt à l'arrêt (profil triangulaire) : t = 2 √(L/a)
  assert.ok(Math.abs(straightTime(0.18, 0.18, 0, 0, vMax, accel) - 2 * Math.sqrt(0.18 / accel)) < 1e-9);
  const g = samples[0];
  const opt = optimalRun(g) as NonNullable<ReturnType<typeof optimalRun>>;
  const sr = speedRunFrames(g.size, opt.plan.path, 0, DEFAULT_MODEL);
  assert.equal(sr.frames.length, opt.plan.path.length);
  for (let i = 1; i < sr.frames.length; i++) assert.ok(sr.frames[i].t > sr.frames[i - 1].t);
  assert.ok(Math.abs(sr.frames[sr.frames.length - 1].t - sr.time) < 1e-9);
});
