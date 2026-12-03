// Outils partagés par les tests (aucune dépendance externe).
import { createProject, type AssetInfo, type Project, type SlideRef } from '../src/core/project.ts';

export function fakeAssets(n: number, ratio = 16 / 9): Map<string, AssetInfo> {
  const m = new Map<string, AssetInfo>();
  for (let i = 0; i < n; i++) {
    const h = 1080;
    m.set(`a${i}`, { id: `a${i}`, name: `Slide${i + 1}.png`, width: Math.round(h * ratio), height: h });
  }
  return m;
}

export function ref(i: number, assetIndex = i): SlideRef {
  return { id: `s${i}`, assetId: `a${assetIndex}`, label: `Slide ${i + 1}`, fit: 'contain', note: '', anim: 'inherit', steps: 'inherit' };
}

/** Projet avec M slides de contenu, une clôture et (option) une couverture. */
export function projectWith(M: number, opts: Omit<Partial<Project>, 'build'> & { cover?: boolean; build?: boolean } = {}): { p: Project; assets: Map<string, AssetInfo> } {
  const assets = fakeAssets(M + 2);
  const p = createProject(opts.seed ?? 2026);
  const useCover = opts.cover ?? true;
  p.useCover = useCover;
  p.cover = useCover ? { ...ref(1000, M), id: 'cover' } : null;
  p.content = Array.from({ length: M }, (_, i) => ref(i));
  p.closing = { ...ref(2000, M + 1), id: 'closing' };
  if (opts.maxStops !== undefined) p.maxStops = opts.maxStops;
  if (opts.maxPerStop !== undefined) p.maxPerStop = opts.maxPerStop;
  if (opts.stopsMode) p.stopsMode = opts.stopsMode;
  if (opts.groups) p.groups = opts.groups;
  // la séquence d'assemblage (coûts) est testée à part : désactivée par défaut ici
  p.build.enabled = opts.build ?? false;
  return { p, assets };
}
