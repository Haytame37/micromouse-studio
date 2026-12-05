import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../src/core/project.ts';
import { dirBetween, hasWall, mulberry32 } from '../src/core/maze.ts';
import {
  Director, buildNavPlan, poseAt, poseOnSeg, headingOf, wrapAngle, cellX, cellZ, applyHit,
  SEG_ARC, WALL_FACE, ROBOT_L, ROBOT_W, EV_HIT, EV_CELEBRATE, BUILD_ZOOM_DUR, type Pose, type NavPlan,
} from '../src/core/nav.ts';
import { projectWith } from './helpers.ts';

const DT = 1 / 60;

function setup(M: number, cover = true, seed = 2026, opts: { maxStops?: number; maxPerStop?: number; hits?: boolean } = {}) {
  const { p, assets } = projectWith(M, { cover, seed, maxStops: opts.maxStops, maxPerStop: opts.maxPerStop });
  const plan = buildPlan(p, assets);
  const nav = buildNavPlan(plan, { seed: plan.search.mazeSeed, speedReactions: true, wallHits: opts.hits ?? true });
  return { plan, nav };
}

/** Avance jusqu'à l'état stable ; retourne la durée simulée. */
function settle(d: Director, maxSeconds = 120): number {
  let t = 0;
  while (!d.isIdle()) {
    d.step(DT);
    t += DT;
    if (t > maxSeconds) throw new Error(`jamais stable : ${d.stateName} pos=${d.pos} target=${d.target} s=${d.s} v=${d.v}`);
  }
  return t;
}

function checkPanelInvariant(d: Director, nav: NavPlan): void {
  const st = d.stateName;
  if (d.panel.visible && d.panel.opacity >= 1) {
    if (st === 'AT_STOP') assert.equal(d.panel.where, 'stop');
    if (st === 'AT_GOAL' || st === 'OVERVIEW') assert.equal(d.panel.where, 'goal');
  }
  if (st === 'COVER' || st === 'READY') assert.ok(!d.panel.visible || d.panel.opacity < 1, `panneau visible en ${st}`);
  assert.ok(d.pos >= 0 && d.pos < nav.positions.length);
}

test('trajectoire continue (position et cap) sur tous les segments', () => {
  for (const seed of [1, 2026, 77, 31337]) {
    const { nav } = setup(20, true, seed);
    const segs = nav.traj.segs;
    const a: Pose = { x: 0, z: 0, h: 0 };
    const b: Pose = { x: 0, z: 0, h: 0 };
    for (let i = 1; i < segs.length; i++) {
      poseOnSeg(segs[i - 1], segs[i - 1].s0 + segs[i - 1].len, a);
      poseOnSeg(segs[i], segs[i].s0, b);
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-6, `saut de position au segment ${i}`);
      assert.ok(Math.abs(wrapAngle(a.h - b.h)) < 1e-6, `saut de cap au segment ${i}`);
      assert.ok(Math.abs(segs[i].s0 - (segs[i - 1].s0 + segs[i - 1].len)) < 1e-6);
    }
  }
});

test('arrêts : robot au centre de la cellule de virage, face à un mur ; clôture au centre', () => {
  for (const seed of [3, 2026, 99]) {
    const { plan, nav } = setup(25, true, seed, { maxStops: 10 });
    const p: Pose = { x: 0, z: 0, h: 0 };
    const { maze, path } = plan.search;
    plan.stops.forEach((st, k) => {
      poseAt(nav.traj, nav.traj.stopS[k], p);
      assert.ok(Math.hypot(p.x - cellX(st.cell), p.z - cellZ(st.cell)) < 1e-6);
      const din = dirBetween(path[st.pathIndex - 1], st.cell);
      assert.ok(hasWall(maze, st.cell, din));
      assert.ok(Math.abs(wrapAngle(p.h - headingOf(din))) < 1e-6, 'le robot doit faire face au mur');
    });
    poseAt(nav.traj, nav.traj.goalS, p);
    assert.ok(Math.hypot(p.x, p.z) < 1e-6, 'arrivée au centre de la zone');
    assert.ok(Math.abs(wrapAngle(p.h - headingOf(maze.entranceDir))) < 1e-6);
  }
});

test('frappe de mur : contact sans interpénétration, au plus 1 trajet sur 4, jamais deux de suite', () => {
  let legs = 0;
  let hitsCount = 0;
  for (let seed = 0; seed < 60; seed++) {
    const { nav } = setup(20, true, seed * 7919 + 1);
    const hits = nav.traj.hits;
    legs += hits.length;
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      if (!h) continue;
      hitsCount++;
      assert.ok(!hits[i - 1], 'deux frappes consécutives');
      const g = nav.traj.segs[h.seg];
      assert.equal(g.kind, SEG_ARC);
      // contrôle : aucun coin au-delà du plan du mur extérieur sur toute la fenêtre
      const p: Pose = { x: 0, z: 0, h: 0 };
      const ccx = cellX(g.cell);
      const ccz = cellZ(g.cell);
      const nx = Math.sin(headingOf(g.din));
      const nz = Math.cos(headingOf(g.din));
      const pen = (q: Pose): number => {
        const fx = Math.sin(q.h);
        const fz = Math.cos(q.h);
        let m = -Infinity;
        for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const kx = q.x + fx * (ROBOT_L / 2) * a + fz * (ROBOT_W / 2) * b;
          const kz = q.z + fz * (ROBOT_L / 2) * a - fx * (ROBOT_W / 2) * b;
          m = Math.max(m, nx * (kx - ccx) + nz * (kz - ccz) - WALL_FACE);
        }
        return m;
      };
      // Pénétration ajoutée par la frappe (là où la pose nominale est déjà au-delà du plan, il n'y a pas de mur).
      let maxPen = -Infinity;
      let arcPen = -Infinity;
      for (let s = g.s0; s < h.endS; s += 0.01) {
        poseAt(nav.traj, s, p);
        const base = pen(p);
        applyHit(nav.traj, h, s, 1, p);
        const withHit = pen(p);
        const added = withHit - Math.max(0, base);
        if (added > maxPen) maxPen = added;
        if (s <= g.s0 + g.len && withHit > arcPen) arcPen = withHit;
      }
      assert.ok(maxPen <= 0.03, `interpénétration ${maxPen.toFixed(3)}`);
      assert.ok(arcPen > -0.08, `pas de contact (écart ${arcPen.toFixed(3)})`);
    }
  }
  assert.ok(hitsCount > 0, 'aucune frappe planifiée sur 60 seeds');
  assert.ok(hitsCount / legs <= 0.25, `trop de frappes : ${hitsCount}/${legs}`);
});

for (const S of [2, 3, 8, 25, 40, 60]) {
  for (const cover of [true, false]) {
    test(`parcours complet S = ${S} ${cover ? 'avec' : 'sans'} couverture`, () => {
      const M = S - 1 - (cover ? 1 : 0);
      const { plan, nav } = setup(M, cover);
      assert.equal(plan.S, S);
      const d = new Director(nav, { cinematic: true });
      const seen: number[] = [];
      let celebrations = 0;
      let hitsSeen = 0;
      const drain = () => {
        for (let e = d.pollEvent(); e; e = d.pollEvent()) {
          if (e === EV_CELEBRATE) celebrations++;
          if (e === EV_HIT) hitsSeen++;
        }
      };
      settle(d);
      for (let guard = 0; guard < 500; guard++) {
        const shown = d.displayedSlide();
        if (shown >= 0 && seen[seen.length - 1] !== shown) seen.push(shown);
        checkPanelInvariant(d, nav);
        if (d.stateName === 'OVERVIEW') break;
        d.next();
        settle(d);
        drain();
      }
      assert.deepEqual(seen, Array.from({ length: S }, (_, i) => i), 'ordre des slides');
      assert.equal(celebrations, 1, 'célébration jouée une fois en séquence');
      assert.ok(d.introPlayed);
      // retour arrière complet
      for (let guard = 0; guard < 500 && d.pos > 0; guard++) {
        d.prev();
        settle(d);
        checkPanelInvariant(d, nav);
      }
      assert.equal(d.pos, 0);
      assert.equal(d.stateName, cover ? 'COVER' : 'READY');
      drain();
      assert.ok(hitsSeen <= Math.ceil(nav.traj.hits.length / 2) + 1);
    });
  }
}

test('200 goto aléatoires : slide affichée = slide demandée, un seul panneau', () => {
  for (const [M, cover] of [[25, true], [8, false], [60, true]] as const) {
    const { nav } = setup(M, cover);
    const d = new Director(nav, { cinematic: true });
    const rnd = mulberry32(1234 + M);
    settle(d);
    for (let i = 0; i < 200; i++) {
      const r = rnd();
      const slide = Math.floor(rnd() * nav.S);
      if (r < 0.45) d.gotoSlide(slide, false);
      else if (r < 0.65) d.gotoSlide(slide, true);
      else if (r < 0.8) for (let k = 0; k < 1 + Math.floor(rnd() * 4); k++) d.next();
      else if (r < 0.9) for (let k = 0; k < 1 + Math.floor(rnd() * 4); k++) d.prev();
      else {
        d.gotoSlide(slide, false);
        // entrées pendant la transition
        for (let k = 0; k < 5; k++) d.step(DT);
        d.gotoSlide(Math.floor(rnd() * nav.S), rnd() < 0.5);
      }
      // quelques pas intermédiaires : invariant toujours vrai
      for (let k = 0; k < 3; k++) {
        d.step(DT);
        checkPanelInvariant(d, nav);
      }
      settle(d);
      checkPanelInvariant(d, nav);
      const req = d.requestedSlide();
      const shown = d.displayedSlide();
      if (req >= 0) assert.equal(shown, req, `itération ${i} : affichée ${shown} ≠ demandée ${req} (${d.stateName})`);
      else assert.ok(d.stateName === 'READY', `départ attendu, état ${d.stateName}`);
    }
  }
});

test('saut timeline ≤ 300 ms, sans célébration à la clôture', () => {
  const { nav } = setup(25, true);
  const d = new Director(nav, { cinematic: true });
  settle(d);
  for (const slide of [10, 3, nav.S - 1, 0, 20, nav.S - 1]) {
    d.gotoSlide(slide);
    let t = 0;
    let celebrated = false;
    while (!d.isIdle()) {
      d.step(DT);
      t += DT;
      if (d.stateName === 'CELEBRATING') celebrated = true;
    }
    assert.ok(t <= 0.3 + 1e-9, `saut trop long : ${t.toFixed(3)} s`);
    assert.equal(d.displayedSlide(), slide);
    assert.equal(celebrated, false);
  }
});

test('appuis rapides : la cible se met à jour sans empilement', () => {
  const { nav } = setup(25, false);
  const d = new Director(nav, { cinematic: true });
  settle(d);
  for (let k = 0; k < 7; k++) d.next();
  d.step(DT);
  d.prev();
  d.prev();
  settle(d);
  assert.equal(d.displayedSlide(), nav.positions[d.target].slide);
  assert.equal(d.target, nav.startPos + 5);
});

test('cinématique : une seule fois, le retour à la couverture est un fondu', () => {
  const { nav } = setup(5, true);
  const d = new Director(nav, { cinematic: true });
  d.next();
  let sawIntro = false;
  for (let i = 0; i < 400; i++) {
    d.step(DT);
    if (d.stateName === 'INTRO') sawIntro = true;
  }
  assert.ok(sawIntro);
  assert.equal(d.stateName, 'READY');
  d.prev();
  settle(d);
  assert.equal(d.stateName, 'COVER');
  d.next();
  let intro2 = false;
  for (let i = 0; i < 60; i++) {
    d.step(DT);
    if (d.stateName === 'INTRO') intro2 = true;
  }
  assert.equal(intro2, false);
  settle(d);
  assert.equal(d.stateName, 'READY');
  d.replayIntro();
  let intro3 = false;
  for (let i = 0; i < 600; i++) {
    d.step(DT);
    if (d.stateName === 'INTRO') intro3 = true;
  }
  assert.ok(intro3, 'Maj+Début rejoue la cinématique');
});

test('menu : pause complète puis reprise', () => {
  const { nav } = setup(5, false);
  const d = new Director(nav, { cinematic: true });
  d.next();
  for (let i = 0; i < 10; i++) d.step(DT);
  const s = d.s;
  d.setMenu(true);
  assert.equal(d.stateName, 'MENU');
  for (let i = 0; i < 100; i++) d.step(DT);
  assert.equal(d.s, s);
  d.setMenu(false);
  settle(d);
  assert.equal(d.displayedSlide(), 0);
});

test('vitesse : même trajet, durée divisée par le facteur, arrivée exacte', () => {
  const { nav } = setup(8, false, 2026, { hits: false });
  const run = (speed: number) => {
    const d = new Director(nav, { cinematic: true, speed });
    settle(d);
    d.next();
    const t = settle(d);
    return { t, shown: d.displayedSlide(), s: d.s };
  };
  const slow = run(0.5);
  const normal = run(1);
  const fast = run(2);
  assert.equal(slow.shown, 0);
  assert.equal(fast.shown, 0);
  assert.ok(Math.abs(slow.s - fast.s) < 1e-9);
  assert.ok(slow.t > normal.t * 1.6, `lente ${slow.t.toFixed(2)} vs normale ${normal.t.toFixed(2)}`);
  assert.ok(fast.t < normal.t * 0.7, `rapide ${fast.t.toFixed(2)} vs normale ${normal.t.toFixed(2)}`);
  // réglage en direct pendant un trajet
  const d = new Director(nav, { cinematic: true });
  settle(d);
  d.next();
  for (let i = 0; i < 20; i++) d.step(DT);
  d.speedScale = 2.5;
  settle(d);
  assert.equal(d.displayedSlide(), 0);
});

// ---------------------------------------------------------------------------
// Séquence d'assemblage (coûts)
// ---------------------------------------------------------------------------

test('assemblage : couverture → composants → total → immersion → départ, et retour arrière', () => {
  const { p, assets } = projectWith(6, { build: true });
  const plan = buildPlan(p, assets);
  assert.ok(plan.build, 'plan d\'assemblage attendu');
  const n = (plan.build as NonNullable<typeof plan.build>).steps.length;
  const nav = buildNavPlan(plan, { seed: plan.search.mazeSeed, speedReactions: true, wallHits: true });
  assert.equal(nav.buildPos, nav.coverPos + 1);
  assert.equal(nav.buildCount, n + 1);
  assert.equal(nav.startPos, nav.buildPos + n + 1);
  const d = new Director(nav, { cinematic: true });
  assert.equal(d.stateName, 'COVER');
  d.next();
  for (let i = 0; i < 60; i++) d.step(1 / 60);
  assert.equal(d.stateName, 'BUILD');
  assert.equal(d.buildStep(), 0);
  // avancement au clic (pas d'auto) : rien ne bouge tout seul
  for (let i = 0; i < 600; i++) d.step(1 / 60);
  assert.equal(d.buildStep(), 0);
  for (let k = 1; k <= n; k++) {
    d.next();
    d.step(1 / 60);
    assert.equal(d.buildStep(), k);
  }
  assert.equal(d.pos, d.buildEnd);
  // retour d'un composant
  d.prev();
  d.step(1 / 60);
  assert.equal(d.buildStep(), n - 1);
  d.next();
  d.step(1 / 60);
  // total → immersion → départ
  d.next();
  d.step(1 / 60);
  assert.equal(d.stateName, 'INTRO');
  for (let i = 0; i < 400 && d.stateName !== 'READY'; i++) d.step(1 / 60);
  assert.equal(d.stateName, 'READY');
  assert.equal(d.pos, nav.startPos);
  // précédent depuis le départ : retour à l'écran du total
  d.prev();
  for (let i = 0; i < 60; i++) d.step(1 / 60);
  assert.equal(d.stateName, 'BUILD');
  assert.equal(d.pos, d.buildEnd);
  // précédent depuis le premier composant : couverture
  d.gotoPos(nav.buildPos);
  for (let i = 0; i < 60; i++) d.step(1 / 60);
  assert.equal(d.buildStep(), 0);
  d.prev();
  for (let i = 0; i < 60; i++) d.step(1 / 60);
  assert.equal(d.stateName, 'COVER');
});

test('assemblage : avancement automatique, pause, et saut direct vers une slide', () => {
  const { p, assets } = projectWith(4, { build: true, cover: false });
  const plan = buildPlan(p, assets);
  const nav = buildNavPlan(plan, { seed: plan.search.mazeSeed, speedReactions: true, wallHits: true });
  const d = new Director(nav, { cinematic: true, buildAuto: 2 });
  assert.equal(d.stateName, 'BUILD');
  assert.equal(d.buildStep(), 0);
  for (let i = 0; i < 125; i++) d.step(1 / 60);
  assert.equal(d.buildStep(), 1);
  d.buildPaused = true;
  for (let i = 0; i < 400; i++) d.step(1 / 60);
  assert.equal(d.buildStep(), 1);
  d.buildPaused = false;
  // l'automatique s'arrête sur l'écran du total (le présentateur commente)
  for (let i = 0; i < 60 * 2.1 * nav.buildCount; i++) d.step(1 / 60);
  assert.equal(d.pos, d.buildEnd);
  assert.equal(d.stateName, 'BUILD');
  // saut vers la 2e slide de contenu : téléportation, plus d'assemblage
  d.gotoSlide(1);
  for (let i = 0; i < 60; i++) d.step(1 / 60);
  assert.equal(d.stateName, 'AT_STOP');
  assert.equal(d.buildStep(), -1);
});

test('animations : durées d\'apparition et de transition propres à chaque slide', () => {
  const { nav } = setup(6, false, 2026, { maxStops: 2, maxPerStop: 3 });
  const durs = new Map<number, number>();
  const d = new Director(nav, {
    cinematic: false,
    panelDur: (slide, kind) => {
      const v = kind === 'reveal' ? 1.2 : 0.9;
      durs.set(slide, v);
      return v;
    },
  });
  d.next();
  // arrivée au premier arrêt : apparition en 1,2 s (et non 0,7 s par défaut)
  let t = 0;
  while (!(d.stateName === 'AT_STOP' && d.panel.reveal >= 1)) {
    d.step(DT);
    t += DT;
    if (t > 60) throw new Error('arrêt jamais atteint');
  }
  assert.ok(durs.size > 0, 'durée demandée au moteur');
  // transition vers la slide suivante du même mur : 0,9 s
  const s0 = d.panel.slide;
  d.next();
  let n = 0;
  d.step(DT);
  while (d.panel.mix < 1) {
    d.step(DT);
    n++;
    if (n > 600) throw new Error('transition infinie');
  }
  assert.equal(d.panel.slide, s0 + 1);
  assert.ok(Math.abs((n + 1) * DT - 0.9) < 0.1, `durée de transition ${(n + 1) * DT}`);
});

test('couverture « vitrine » : zoom continu vers l\'assemblage (sans fondu), « suivant » attend la fin du zoom', () => {
  const { p, assets } = projectWith(6, { build: true });
  const plan = buildPlan(p, assets);
  const nav = buildNavPlan(plan, { seed: plan.search.mazeSeed, speedReactions: true, wallHits: true });
  const d = new Director(nav, { cinematic: true, coverZoom: true });
  assert.equal(d.stateName, 'COVER');
  d.next();
  d.step(DT);
  assert.equal(d.stateName, 'BUILD');
  assert.equal(d.fadeActive, false, 'pas de fondu au noir');
  assert.equal(d.buildStep(), 0);
  const zoomOf = () => (d.state.name === 'BUILD' ? d.state.zoom : -1);
  assert.ok((zoomOf() ?? -1) >= 0);
  // « suivant » pendant le zoom : retenu, appliqué à la fin du zoom
  d.next();
  for (let t = 0; t < BUILD_ZOOM_DUR - 0.3; t += DT) d.step(DT);
  assert.equal(d.buildStep(), 0);
  for (let i = 0; i < 40; i++) d.step(DT);
  assert.equal(zoomOf(), undefined);
  assert.equal(d.buildStep(), 1);
  // précédent jusqu'à la couverture : fondu, retour à la vitrine
  d.prev();
  d.step(DT);
  assert.equal(d.buildStep(), 0);
  d.prev();
  for (let i = 0; i < 60; i++) d.step(DT);
  assert.equal(d.stateName, 'COVER');
  // l'avancement automatique ne démarre qu'après le zoom
  const a = new Director(nav, { cinematic: true, coverZoom: true, buildAuto: 1 });
  a.next();
  for (let t = 0; t < BUILD_ZOOM_DUR + 0.5; t += DT) a.step(DT);
  assert.equal(a.buildStep(), 0);
  for (let i = 0; i < 40; i++) a.step(DT);
  assert.equal(a.buildStep(), 1);
});
