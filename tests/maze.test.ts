import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SIZE, NORTH, EAST, SOUTH, WEST, DX, DY, idx, cx, cy, isCenter, hasWall, inBounds,
  generateMaze, solvePath, dirBetween, turnCandidates, stopCapacity, selectStops, findMaze,
  STOP_SPACING, mulberry32,
} from '../src/core/maze.ts';
import { checkRules, postWalls } from '../src/core/grid.ts';
import { wallFollowerReachesGoal } from '../src/core/solvers.ts';

test('Mulberry32 est déterministe', () => {
  const a = mulberry32(123);
  const b = mulberry32(123);
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
});

test('même seed = même labyrinthe ; seeds différentes = labyrinthes différents', () => {
  const m1 = generateMaze(42);
  const m2 = generateMaze(42);
  assert.deepEqual([...m1.walls], [...m2.walls]);
  assert.equal(m1.entranceCell, m2.entranceCell);
  const m3 = generateMaze(43);
  assert.notDeepEqual([...m1.walls], [...m3.walls]);
});

for (const seed of [0, 1, 7, 42, 2026, 99999, 4294967295]) {
  test(`labyrinthe de compétition, cohérent et à entrée unique (seed ${seed})`, () => {
    const m = generateMaze(seed);
    // murs symétriques et bord fermé
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const c = idx(x, y);
        for (let d = 0; d < 4; d++) {
          const nx = x + DX[d];
          const ny = y + DY[d];
          if (!inBounds(nx, ny)) {
            assert.ok(hasWall(m, c, d), `bord ouvert en ${x},${y}`);
            continue;
          }
          assert.equal(hasWall(m, c, d), hasWall(m, idx(nx, ny), (d + 2) & 3), `mur asymétrique ${x},${y},${d}`);
        }
      }
    }
    // départ : ouvert uniquement au nord
    const start = idx(0, 0);
    assert.ok(!hasWall(m, start, NORTH));
    assert.ok(hasWall(m, start, EAST) && hasWall(m, start, SOUTH) && hasWall(m, start, WEST));
    // une seule ouverture entre la zone centrale et l'extérieur
    let doors = 0;
    for (let y = 7; y <= 8; y++) {
      for (let x = 7; x <= 8; x++) {
        for (let d = 0; d < 4; d++) {
          const nx = x + DX[d];
          const ny = y + DY[d];
          if (!isCenter(nx, ny) && !hasWall(m, idx(x, y), d)) doors++;
        }
      }
    }
    assert.equal(doors, 1, 'la zone centrale doit avoir exactement une entrée');
    // des boucles : plus de passages qu'un arbre (253 nœuds, centre fusionné → 252 + 4 internes)
    let open = 0;
    for (let c = 0; c < SIZE * SIZE; c++) for (let d = 0; d < 4; d++) if (!hasWall(m, c, d)) open++;
    assert.ok(open / 2 > 252 + 4, 'le labyrinthe doit avoir des boucles');
    // règles IEEE : chaque poteau porte un mur (sauf celui du centre), départ et but conformes
    const g = { name: '', size: SIZE, walls: m.walls };
    for (const r of checkRules(g)) assert.ok(r.ok, `${r.rule} : ${r.detail}`);
    for (let px = 1; px < SIZE; px++) for (let py = 1; py < SIZE; py++) if (px !== 8 || py !== 8) assert.ok(postWalls(g, px, py) > 0);
    // le but est une « île » : les suiveurs de mur ne le trouvent pas
    assert.equal(wallFollowerReachesGoal(g, 'left'), false, 'main gauche');
    assert.equal(wallFollowerReachesGoal(g, 'right'), false, 'main droite');
    // connexité
    const seen = new Uint8Array(SIZE * SIZE);
    const q = [start];
    seen[start] = 1;
    while (q.length) {
      const c = q.pop() as number;
      for (let d = 0; d < 4; d++) {
        if (hasWall(m, c, d)) continue;
        const n = idx(cx(c) + DX[d], cy(c) + DY[d]);
        if (!seen[n]) {
          seen[n] = 1;
          q.push(n);
        }
      }
    }
    assert.equal(seen.reduce((a, b) => a + b, 0), SIZE * SIZE);
  });
}

test('trajet BFS valide du départ au centre', () => {
  for (let seed = 0; seed < 50; seed++) {
    const m = generateMaze(seed);
    const path = solvePath(m);
    assert.equal(path[0], idx(0, 0));
    const last = path[path.length - 1];
    assert.ok(isCenter(cx(last), cy(last)));
    assert.equal(last, m.entranceCell);
    for (let i = 1; i < path.length; i++) {
      const d = dirBetween(path[i - 1], path[i]);
      assert.ok(!hasWall(m, path[i - 1], d), 'le trajet traverse un mur');
      if (i < path.length - 1) assert.ok(!isCenter(cx(path[i]), cy(path[i])), 'le trajet entre dans le centre trop tôt');
    }
  }
});

test('candidats d\'arrêt : virage face à un mur, écart respecté', () => {
  for (let seed = 0; seed < 40; seed++) {
    const m = generateMaze(seed);
    const path = solvePath(m);
    const cands = turnCandidates(m, path);
    for (const i of cands) {
      const din = dirBetween(path[i - 1], path[i]);
      const dout = dirBetween(path[i], path[i + 1]);
      assert.notEqual(din, dout);
      assert.ok(hasWall(m, path[i], din));
      assert.ok(i >= STOP_SPACING && i <= path.length - 1 - STOP_SPACING);
    }
    const C = stopCapacity(cands);
    for (const K of [1, 3, 5, 10, 20, 50]) {
      const sel = selectStops(cands, path.length, K);
      assert.equal(sel.length, Math.min(K, C));
      for (let j = 1; j < sel.length; j++) assert.ok(sel[j] - sel[j - 1] >= STOP_SPACING);
      for (const s of sel) assert.ok(cands.includes(s));
    }
  }
});

test('recherche de seed : déterministe, première seed satisfaisante', () => {
  const a = findMaze(2026, 20);
  const b = findMaze(2026, 20);
  assert.equal(a.mazeSeed, b.mazeSeed);
  assert.equal(a.needed, 30);
  if (a.ok) assert.ok(a.capacity >= 30);
  for (let s = a.requestedSeed; s < a.mazeSeed; s++) {
    const m = generateMaze(s);
    assert.ok(stopCapacity(turnCandidates(m, solvePath(m))) < 30);
  }
  const small = findMaze(5, 3);
  assert.equal(small.needed, 12);
  // besoin impossible : on retombe sur la meilleure capacité, ok = false
  const huge = findMaze(1, 1000);
  assert.equal(huge.ok, false);
  assert.equal(huge.tried, 2000);
});

test('statistiques de capacité (information)', () => {
  const caps: number[] = [];
  const lens: number[] = [];
  for (let s = 0; s < 300; s++) {
    const m = generateMaze(s);
    const p = solvePath(m);
    lens.push(p.length);
    caps.push(stopCapacity(turnCandidates(m, p)));
  }
  caps.sort((a, b) => a - b);
  lens.sort((a, b) => a - b);
  const med = (a: number[]) => a[a.length >> 1];
  console.log(`  trajet : min ${lens[0]} / médiane ${med(lens)} / max ${lens[lens.length - 1]} cellules ; capacité : min ${caps[0]} / médiane ${med(caps)} / max ${caps[caps.length - 1]}`);
  assert.ok(caps[caps.length - 1] >= 12);
});
