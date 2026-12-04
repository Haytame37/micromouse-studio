// Lecture animée du moteur IEEE de l'équipe : même logique que le composant Maze3D.jsx d'origine
// (frontend/src/components/Maze3D.jsx de l'application de simulation de l'équipe).
//
// Ligne de temps = [Runs × exploration] + [Fast Run]. Pendant l'exploration, chaque pas ajoute la durée d'un pas
// d'animation au compteur ; quand il atteint « Temps max (s) » : si le but a déjà été atteint, on enchaîne
// directement sur le Fast Run, sinon on s'arrête avec « Temps max atteint ». Logique pure, testée sous Node.

import { ieeeGoals, type Benchmark, type Coord } from '../core/analyze.ts';

export interface TeamFrame {
  pt: Coord;
  phase: 'exploration' | 'speed';
  runNum: number;
  totalRuns: number;
  reachedGoalOnce: boolean;
  phaseIdx: number;
  phaseTotal: number;
}

export interface TeamPlayback {
  stepIdx: number;
  playing: boolean;
  exploreElapsedSec: number;
  timedOutNoGoal: boolean;
}

export const TEAM_DEFAULTS = { numRuns: 1, maxExploreSec: 20, speed: 5 } as const;

/** Bornes des champs, comme dans l'interface d'origine. */
export const clampRuns = (v: number): number => Math.max(1, Math.min(5, Math.trunc(Number(v)) || 1));
export const clampMaxSec = (v: number): number => Math.max(3, Number(v) || 20);

/** Durée d'un pas d'animation (ms) pour la vitesse 1× à 10×. */
export const intervalMs = (speed: number): number => Math.max(25, Math.round(450 / speed));

export function buildTimeline(bench: Benchmark, size: number, numRuns: number): TeamFrame[] {
  const frames: TeamFrame[] = [];
  const search = bench.search_path ?? [];
  const speedPath = bench.path ?? [];
  const goals = new Set(ieeeGoals(size).map(([x, y]) => `${x}_${y}`));
  let reachedGoalOnce = false;
  if (search.length > 0) {
    const runs = clampRuns(numRuns);
    for (let r = 1; r <= runs; r++) {
      search.forEach((pt, i) => {
        if (goals.has(`${pt[0]}_${pt[1]}`)) reachedGoalOnce = true;
        frames.push({ pt, phase: 'exploration', runNum: r, totalRuns: runs, reachedGoalOnce, phaseIdx: i, phaseTotal: Math.max(0, search.length - 1) });
      });
    }
  }
  speedPath.forEach((pt, i) => {
    frames.push({ pt, phase: 'speed', runNum: 0, totalRuns: 0, reachedGoalOnce: true, phaseIdx: i, phaseTotal: Math.max(0, speedPath.length - 1) });
  });
  return frames;
}

export const firstSpeedIndex = (timeline: readonly TeamFrame[]): number => timeline.findIndex((f) => f.phase === 'speed');

export const initialPlayback = (): TeamPlayback => ({ stepIdx: 0, playing: false, exploreElapsedSec: 0, timedOutNoGoal: false });

/** Un pas d'animation (un « tic » du minuteur de l'original). */
export function tick(st: TeamPlayback, timeline: readonly TeamFrame[], speed: number, maxExploreSec: number): TeamPlayback {
  if (!st.playing || !timeline.length) return st;
  const prev = st.stepIdx;
  if (prev >= timeline.length - 1) return { ...st, playing: false };
  const cur = timeline[prev];
  if (cur.phase === 'exploration') {
    const nextSec = st.exploreElapsedSec + intervalMs(speed) / 1000;
    if (nextSec >= maxExploreSec) {
      const fs = firstSpeedIndex(timeline);
      if (cur.reachedGoalOnce && fs >= 0) return { ...st, exploreElapsedSec: nextSec, stepIdx: fs };
      return { ...st, exploreElapsedSec: nextSec, timedOutNoGoal: true, playing: false };
    }
    return { ...st, exploreElapsedSec: nextSec, stepIdx: prev + 1 };
  }
  return { ...st, stepIdx: prev + 1 };
}

/** Nombre de cases distinctes explorées jusqu'au pas courant (compteur du badge). */
export function liveExploredCount(timeline: readonly TeamFrame[], stepIdx: number): number {
  const seen = new Set<string>();
  const limit = Math.min(stepIdx, timeline.length - 1);
  for (let i = 0; i <= limit; i++) if (timeline[i].phase === 'exploration') seen.add(`${timeline[i].pt[0]}_${timeline[i].pt[1]}`);
  return seen.size;
}

/** Texte du badge d'état, mot pour mot celui de l'interface d'origine. */
export function badgeText(timeline: readonly TeamFrame[], st: TeamPlayback, maxExploreSec: number): { text: string; kind: 'yellow' | 'teal' | 'red' } | null {
  const n = liveExploredCount(timeline, st.stepIdx);
  if (st.timedOutNoGoal) return { text: `⏱ Temps max atteint (${n} cases explorées — centre non atteint)`, kind: 'red' };
  const f = timeline[Math.min(st.stepIdx, Math.max(0, timeline.length - 1))];
  if (!f) return null;
  return f.phase === 'exploration'
    ? { text: `Exploration Run ${f.runNum}/${f.totalRuns} • ${n} cases (${st.exploreElapsedSec.toFixed(1)}s/${maxExploreSec}s)`, kind: 'yellow' }
    : { text: `Fast Run : ${f.phaseIdx}/${f.phaseTotal} pas (${n} cases explorées)`, kind: 'teal' };
}

/** KPI du tableau de bord (App.jsx d'origine). */
export function dashboardKpis(view: { size: number; exploration_enabled: boolean; fastest_path: { total_steps: number; turns_90: number }; shortest_path: { total_steps: number; turns_90: number }; benchmarks: Benchmark[] }) {
  const astar = view.benchmarks.find((b) => b.id === 'astar');
  const speedRatioPct = astar && astar.speed_steps > 0 ? Math.min(100, Math.round((view.fastest_path.total_steps / astar.speed_steps) * 100)) : 0;
  const n2 = view.size * view.size;
  const explorePct = astar ? Math.min(100, Math.round(((view.exploration_enabled ? astar.cells_explored : n2) / n2) * 100)) : 0;
  const turnSaved = view.shortest_path.turns_90 - view.fastest_path.turns_90;
  return { astar, speedRatioPct, explorePct, turnSaved };
}
