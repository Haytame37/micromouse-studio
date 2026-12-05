// Chronométrage : barrières de départ et d'arrivée, temps de course affiché par le chronomètre 7 segments.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../src/core/project.ts';
import { CELL, ROBOT_L, buildNavPlan, cellX, cellZ, poseAt, V0, type Pose } from '../src/core/nav.ts';
import { SEG_BITS, chronoAt, chronoDigits, gateOn, runTiming } from '../src/core/timing.ts';
import { dirBetween, EAST, NORTH } from '../src/core/maze.ts';
import { projectWith } from './helpers.ts';

function setup(seed: number) {
  const { p, assets } = projectWith(6, { seed });
  const plan = buildPlan(p, assets);
  const nav = buildNavPlan(plan, { seed: plan.search.mazeSeed, speedReactions: true, wallHits: true });
  const rt = runTiming(plan.search.maze, plan.search.path, nav.traj);
  return { plan, nav, rt };
}

test('barrière : sur les deux poteaux d\'une ouverture, au milieu du bord de la case', () => {
  const g = gateOn(0, NORTH);
  assert.equal(g.x, cellX(0));
  assert.equal(g.z, cellZ(0) - CELL / 2); // nord = −z
  assert.equal(Math.hypot(g.bx - g.ax, g.bz - g.az), CELL);
  assert.deepEqual([g.nx, g.nz], [0, -1]);
  const e = gateOn(0, EAST);
  assert.equal(e.x, cellX(0) + CELL / 2);
  assert.equal(e.ax, e.bx); // poteaux sur le bord est
  assert.equal(Math.abs(e.bz - e.az), CELL);
});

for (const seed of [2616, 2026, 7]) {
  test(`départ, arrivée et temps de course cohérents (seed ${seed})`, () => {
    const { plan, nav, rt } = setup(seed);
    const { maze, path } = plan.search;
    // départ : sortie de la case de départ, dans le sens du premier déplacement
    assert.equal(rt.start.cell, path[0]);
    assert.equal(rt.start.dir, dirBetween(path[0], path[1]));
    // arrivée : l'unique entrée de la zone centrale
    assert.equal(rt.finish.cell, maze.entranceFrom);
    assert.equal(rt.finish.dir, maze.entranceDir);
    assert.ok(rt.sStart > 0 && rt.sStart < CELL, `sStart = ${rt.sStart}`);
    assert.ok(rt.sFinish > rt.sStart && rt.sFinish <= nav.traj.goalS, `sFinish = ${rt.sFinish}`);
    // au déclenchement, le nez du robot est sur le faisceau
    const p: Pose = { x: 0, z: 0, h: 0 };
    for (const [s, g] of [[rt.sStart, rt.start], [rt.sFinish, rt.finish]] as const) {
      poseAt(nav.traj, s, p);
      const nose = (p.x + Math.sin(p.h) * ROBOT_L / 2 - g.x) * g.nx + (p.z + Math.cos(p.h) * ROBOT_L / 2 - g.z) * g.nz;
      assert.ok(Math.abs(nose) < 1e-3, `nez à ${nose}`);
    }
    // chrono : 0 avant le départ, croissant, figé après l'arrivée
    assert.equal(chronoAt(rt, 0), 0);
    let prev = 0;
    for (let s = 0; s <= nav.traj.total; s += 0.25) {
      const c = chronoAt(rt, s);
      assert.ok(c >= prev - 1e-9, 'temps croissant');
      prev = c;
    }
    assert.equal(chronoAt(rt, nav.traj.goalS), rt.runTime);
    assert.equal(chronoAt(rt, rt.sFinish + 3), rt.runTime);
    // ordre de grandeur : entre la vitesse maximale (plafond × 2,2 × boost) et la vitesse des virages serrés
    const dist = rt.sFinish - rt.sStart;
    assert.ok(rt.runTime > dist / (V0 * 1.6 * 2.2) && rt.runTime < dist / (V0 * 0.3), `temps = ${rt.runTime}`);
  });
}

test('afficheur 4 chiffres : SS.cc sous 100 s, MM:SS au-delà', () => {
  assert.deepEqual(chronoDigits(0), { digits: '0000', dot: true, colon: false });
  assert.deepEqual(chronoDigits(12.345), { digits: '1234', dot: true, colon: false });
  assert.deepEqual(chronoDigits(7.1), { digits: '0710', dot: true, colon: false });
  assert.deepEqual(chronoDigits(99.999), { digits: '9999', dot: true, colon: false });
  assert.deepEqual(chronoDigits(125.4), { digits: '0205', dot: false, colon: true });
  assert.deepEqual(chronoDigits(1e9), { digits: '9959', dot: false, colon: true });
  assert.equal(SEG_BITS[8], 0x7f, '8 : les 7 segments');
  assert.equal(SEG_BITS[1], 0b0000110, '1 : segments b et c');
});
