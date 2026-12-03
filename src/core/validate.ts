// Validation du projet avant lancement — messages en français, jamais d'exception.

import { effectiveMaxPerStop, type AssetInfo, type PresentationPlan, type Project } from './project.ts';

export type Severity = 'error' | 'warning' | 'info';

export interface Issue {
  severity: Severity;
  code: string;
  message: string;
}

export interface Validation {
  ok: boolean;
  issues: Issue[];
}

export function validate(p: Project, plan: PresentationPlan | null, assets: ReadonlyMap<string, AssetInfo>): Validation {
  const issues: Issue[] = [];
  const err = (code: string, message: string) => issues.push({ severity: 'error', code, message });
  const warn = (code: string, message: string) => issues.push({ severity: 'warning', code, message });
  const info = (code: string, message: string) => issues.push({ severity: 'info', code, message });

  if (!p.closing) err('closing', 'Une slide de clôture est obligatoire (elle s\'affiche au centre du labyrinthe).');
  if (p.useCover && !p.cover) err('cover', 'La slide de garde est activée mais aucune slide n\'est choisie (ou décoche l\'option).');

  if (p.stopsMode === 'manual') {
    const empty = p.groups.map((g, i) => (g.length === 0 ? i + 1 : 0)).filter((i) => i > 0);
    if (empty.length) err('emptyStop', `Arrêt${empty.length > 1 ? 's' : ''} vide${empty.length > 1 ? 's' : ''} : ${empty.join(', ')}. Ajoute des slides ou supprime-${empty.length > 1 ? 'les' : 'le'}.`);
    const per = effectiveMaxPerStop(p);
    const over = p.groups.map((g, i) => (g.length > per ? i + 1 : 0)).filter((i) => i > 0);
    if (over.length && !p.settings.multiPerWall) {
      err('onePerWall', `L'option « plusieurs slides sur le même mur » est désactivée, mais l'arrêt ${over.join(', ')} contient plusieurs slides. Active l'option ou scinde ces arrêts.`);
    } else if (over.length) warn('overPerStop', `Plus de ${per} slides sur l'arrêt ${over.join(', ')} (plafond « slides par mur »).`);
  }

  if (plan) {
    const C = plan.search.capacity;
    if (p.stopsMode === 'manual' && p.groups.length > C) {
      err('capacity', `${p.groups.length} arrêts demandés mais ce labyrinthe n'en permet que ${C}. Fusionne des arrêts ou change de seed.`);
    }
    if (plan.perStopImpossible && !p.settings.multiPerWall) {
      err('perStop', `Une slide par mur : ${plan.M} slides de contenu, mais ce labyrinthe n'offre que ${C} arrêts. Active « plusieurs slides sur le même mur » ou change de seed.`);
    } else if (plan.perStopImpossible) {
      err('perStop', `Impossible de placer ${plan.M} slides avec au plus ${p.maxPerStop} par arrêt : il faudrait ${Math.ceil(plan.M / Math.max(1, p.maxPerStop))} arrêts, le labyrinthe n'en offre que ${C}. Augmente « slides par arrêt ».`);
    }
    if (plan.reducedK && p.stopsMode === 'auto' && !plan.perStopImpossible && plan.M > 0) {
      warn('reduced', `Aucune seed proche n'offre assez de virages : ${plan.K} arrêts utilisés au lieu de ${plan.wantedK}.`);
    }
    if (plan.raisedK && p.settings.multiPerWall) {
      info('raised', `${plan.K} arrêts (au-delà du maximum de ${p.maxStops}) pour respecter ${p.maxPerStop} slides par arrêt.`);
    }
    if (plan.search.mazeSeed !== plan.search.requestedSeed) {
      info('seed', `Seed ${plan.search.requestedSeed} : pas assez de virages, labyrinthe de la seed ${plan.search.mazeSeed} utilisé.`);
    }
    if (plan.mixedRatios) {
      warn('ratios', `Formats de slides mélangés : les panneaux utilisent le format majoritaire (${ratioName(plan.panelRatio)}), les autres slides sont adaptées selon leur ajustement (contenir / remplir).`);
    }
    if (plan.M === 0 && p.closing) info('noContent', 'Aucune slide de contenu : le robot ira directement au centre.');
  }

  if (p.build.enabled) {
    if (p.build.lines.length === 0) info('buildEmpty', 'Assemblage et coûts : aucun composant dans la liste, la séquence est ignorée.');
    const free = p.build.lines.filter((l) => l.unit <= 0).map((l) => l.name);
    if (free.length) warn('buildPrice', `Assemblage et coûts : prix à 0 pour ${free.slice(0, 3).join(', ')}${free.length > 3 ? ` et ${free.length - 3} autre(s)` : ''}.`);
  }

  const missing = new Set<string>();
  const refs = [p.cover, p.closing, ...p.content];
  for (const r of refs) if (r && !assets.has(r.assetId)) missing.add(r.label || r.assetId);
  if (missing.size) warn('missing', `${missing.size} slide${missing.size > 1 ? 's' : ''} introuvable${missing.size > 1 ? 's' : ''} dans la bibliothèque (remplacée${missing.size > 1 ? 's' : ''} par une image d'avertissement) : ${[...missing].slice(0, 4).join(', ')}${missing.size > 4 ? '…' : ''}`);

  return { ok: !issues.some((i) => i.severity === 'error'), issues };
}

export function ratioName(r: number): string {
  const known: Array<[number, string]> = [[16 / 9, '16:9'], [4 / 3, '4:3'], [16 / 10, '16:10'], [1, '1:1'], [3 / 2, '3:2'], [21 / 9, '21:9'], [9 / 16, '9:16'], [1 / Math.SQRT2, 'A4 portrait'], [Math.SQRT2, 'A4 paysage']];
  for (const [v, n] of known) if (Math.abs(v - r) < 0.02) return n;
  return r.toFixed(2).replace('.', ',') + ':1';
}
