// Zone C : paramètres, aperçu 2D en direct, raccourcis, export / import de la configuration.

import { buildNavPlan } from '../core/nav.ts';
import { clampInt, sanitizeProject, speedLabel, MAX_PER_STOP_LIMIT, SLIDE_ANIMS, SPEED_MAX, SPEED_MIN, type Project, type SlideAnimSetting } from '../core/project.ts';
import { ratioName } from '../core/validate.ts';
import { library, projectStore } from '../storage/assets.ts';
import { h } from './library.ts';
import type { Derived } from './plan.ts';
import { drawPreview } from './preview.ts';
import { mountBuildSection } from './bomEditor.ts';

export interface SettingsZone {
  el: HTMLElement;
  refresh(): void;
}

export const SHORTCUTS: Array<[string, string]> = [
  ['→ Espace PgDn Entrée, clic', 'Suivant (révèle d\'abord le bloc suivant de la slide)'],
  ['← PgUp', 'Précédent'],
  ['P', 'Assemblage : pause / reprise de l\'avancement automatique'],
  ['Début / Fin', 'Première / dernière slide'],
  ['Maj+Début', 'Rejouer la cinématique d\'immersion'],
  ['chiffres puis Entrée', 'Aller à la slide n'],
  ['+ / −', 'Vitesse du robot (en direct)'],
  ['V', 'Slides : plein écran ↔ sur le mur'],
  ['T', 'Timeline (ou survol du bord bas)'],
  ['O', 'Vue du dessus'],
  ['H', 'Afficher / masquer le HUD'],
  ['F', 'Plein écran'],
  ['Q', 'Qualité (auto → haute → basse)'],
  ['D', 'Mesures de performance'],
  ['C', 'Activer / désactiver « clic = suivant »'],
  ['. ou B', 'Écran noir'],
  ['Échap', 'Menu pause'],
];

export function keysTable(): HTMLTableElement {
  const t = h('table', { class: 'keys' });
  for (const [k, v] of SHORTCUTS) {
    const keys = h('td');
    k.split(' ').forEach((part, i) => {
      if (i) keys.append(' ');
      if (/^(puis|ou|\(ou|survol|du|bord|bas\)|clic|chiffres|\/)$/.test(part) || part.endsWith(',')) keys.append(h('span', { class: 'dim' }, part));
      else keys.append(h('kbd', {}, part));
    });
    t.append(h('tr', {}, keys, h('td', {}, v)));
  }
  return t;
}

export function mountSettings(derived: () => Derived): SettingsZone {
  const canvas = h('canvas', { width: 600, height: 600, 'aria-label': 'Aperçu du labyrinthe' });
  const stats = h('div', { class: 'preview-stats' });
  const seed = h('input', { type: 'number', min: 0, step: 1 }) as HTMLInputElement;
  const rnd = h('button', { title: 'Nouvelle seed aléatoire' }, 'Aléatoire');
  const maxStops = h('input', { type: 'number', min: 1, max: 256 }) as HTMLInputElement;
  const capHint = h('span', { class: 'dim', style: 'font-size:11px' });
  const maxPer = h('input', { type: 'number', min: 1, max: MAX_PER_STOP_LIMIT }) as HTMLInputElement;
  const quality = h('select', {}, h('option', { value: 'auto' }, 'Auto (adaptative)'), h('option', { value: 'high' }, 'Haute'), h('option', { value: 'low' }, 'Basse')) as HTMLSelectElement;
  const rSpeed = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const rHit = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const cine = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const speed = h('input', { type: 'range', min: SPEED_MIN, max: SPEED_MAX, step: 0.25, style: 'width:140px' }) as HTMLInputElement;
  const speedOut = h('span', { class: 'dim', style: 'font-size:12px;min-width:96px;display:inline-block' });
  const view = h('select', {}, h('option', { value: 'fullscreen' }, 'Plein écran (net)'), h('option', { value: 'wall' }, 'Sur le mur (3D)')) as HTMLSelectElement;
  const multi = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const layout = h('select', {}, h('option', { value: 'sequence' }, 'Une à la fois (fondu)'), h('option', { value: 'mosaic' }, 'Côte à côte (mosaïque)')) as HTMLSelectElement;
  const multiHint = h('div', { class: 'full dim', style: 'font-size:11.5px;margin-top:-2px' });
  const anim = h('select', {}, ...SLIDE_ANIMS.map(([v, label]) => h('option', { value: v }, label))) as HTMLSelectElement;
  const steps = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const build = mountBuildSection(derived);
  const exportBtn = h('button', {}, 'Exporter (JSON)');
  const importBtn = h('button', {}, 'Importer…');
  const importInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'hidden' }) as HTMLInputElement;
  const ioMsg = h('div', { class: 'dim', style: 'font-size:11.5px;margin-top:6px' });

  const body = h('div', { class: 'zone-body' },
    h('div', { class: 'preview-wrap' }, canvas, stats),
    h('details', { class: 'section', open: true },
      h('summary', {}, 'Paramètres'),
      h('div', {},
        h('div', { class: 'form' },
          h('label', {}, 'Seed du labyrinthe'), h('div', { class: 'seed-row' }, seed, rnd),
          h('label', {}, 'Nombre maximal d\'arrêts ', capHint), maxStops,
          h('label', {}, 'Vitesse du robot'), h('div', { style: 'display:flex;gap:8px;align-items:center' }, speed, speedOut),
          h('label', {}, 'Affichage des slides aux arrêts'), view,
          h('div', { class: 'full checks', style: 'margin-top:4px' }, h('label', {}, multi, 'Plusieurs slides sur le même mur')),
          h('label', {}, 'Slides maximum par mur'), maxPer,
          h('label', {}, 'Disposition sur le mur'), layout,
          multiHint,
          h('label', {}, 'Animation des slides'), anim,
          h('div', { class: 'full checks' }, h('label', {}, steps, 'Révéler le contenu bloc par bloc (« suivant » fait apparaître le bloc suivant)')),
          h('label', {}, 'Qualité graphique'), quality,
          h('div', { class: 'full checks', style: 'margin-top:6px' },
            h('label', {}, rSpeed, 'Réactions du robot : accélérations, ralentissements, scan'),
            h('label', {}, rHit, 'Réactions du robot : frappe de mur (1 trajet sur 4 au plus)'),
            h('label', {}, cine, 'Cinématique d\'immersion (couverture → labyrinthe)'))))),
    build.el,
    h('details', { class: 'section' }, h('summary', {}, 'Raccourcis clavier'), h('div', {}, keysTable())),
    h('details', { class: 'section' }, h('summary', {}, 'Export / import de la configuration'),
      h('div', {}, h('div', { class: 'muted', style: 'font-size:12px;margin-bottom:8px' }, 'Structure seulement (ordre, arrêts, options). À l\'import, les slides sont rapprochées par nom de fichier dans la bibliothèque.'),
        h('div', { style: 'display:flex;gap:6px' }, exportBtn, importBtn, importInput), ioMsg)));
  const el = h('section', { class: 'zone', id: 'zone-settings' }, h('div', { class: 'zone-head' }, h('h2', {}, 'Paramètres et aperçu')), body);

  const set = (fn: (p: Project) => void) => projectStore.update(fn);
  seed.addEventListener('change', () => set((p) => (p.seed = clampInt(Number(seed.value), 0, 4294967295))));
  rnd.onclick = () => set((p) => (p.seed = Math.floor(Math.random() * 1_000_000)));
  maxStops.addEventListener('change', () => set((p) => (p.maxStops = clampInt(Number(maxStops.value), 1, 256))));
  maxPer.addEventListener('change', () => set((p) => (p.maxPerStop = clampInt(Number(maxPer.value), 1, MAX_PER_STOP_LIMIT))));
  quality.onchange = () => set((p) => (p.settings.quality = quality.value === 'high' || quality.value === 'low' ? quality.value : 'auto'));
  rSpeed.onchange = () => set((p) => (p.settings.reactions.speed = rSpeed.checked));
  rHit.onchange = () => set((p) => (p.settings.reactions.wallHit = rHit.checked));
  cine.onchange = () => set((p) => (p.settings.cinematic = cine.checked));
  const showSpeed = () => {
    const v = Number(speed.value);
    speedOut.textContent = `×${v.toFixed(2).replace(/0$/, '').replace('.', ',')} · ${speedLabel(v)}`;
  };
  speed.addEventListener('input', showSpeed);
  speed.addEventListener('change', () => set((p) => (p.settings.speed = Math.min(SPEED_MAX, Math.max(SPEED_MIN, Number(speed.value))))));
  view.onchange = () => set((p) => (p.settings.slideView = view.value === 'wall' ? 'wall' : 'fullscreen'));
  multi.onchange = () => set((p) => (p.settings.multiPerWall = multi.checked));
  layout.onchange = () => set((p) => (p.settings.wallLayout = layout.value === 'mosaic' ? 'mosaic' : 'sequence'));
  anim.onchange = () => set((p) => (p.settings.slideAnim = anim.value as SlideAnimSetting));
  steps.onchange = () => set((p) => (p.settings.revealSteps = steps.checked));

  exportBtn.onclick = () => {
    const p = projectStore.project;
    const names: Record<string, string> = {};
    for (const r of [p.cover, p.closing, ...p.content]) if (r) names[r.assetId] = library.get(r.assetId)?.name ?? '';
    const data = { format: 'micromouseSlides', version: 1, exportedAt: new Date().toISOString(), project: p, assetNames: names };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `micromouse-studio-config-${p.seed}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    ioMsg.textContent = 'Configuration exportée.';
  };
  importBtn.onclick = () => importInput.click();
  importInput.onchange = async () => {
    const f = importInput.files?.[0];
    importInput.value = '';
    if (!f) return;
    try {
      const raw = JSON.parse(await f.text()) as { format?: string; project?: unknown; assetNames?: Record<string, string> };
      if (raw.format !== 'micromouseSlides' || !raw.project) throw new Error('fichier non reconnu');
      const p = sanitizeProject(raw.project);
      const byName = new Map(library.all().map((a) => [a.name, a.id] as const));
      let matched = 0;
      let missing = 0;
      for (const r of [p.cover, p.closing, ...p.content]) {
        if (!r) continue;
        if (library.get(r.assetId)) {
          matched++;
          continue;
        }
        const name = raw.assetNames?.[r.assetId];
        const id = name ? byName.get(name) : undefined;
        if (id) {
          r.assetId = id;
          matched++;
        } else missing++;
      }
      projectStore.replace(p);
      ioMsg.textContent = `Configuration importée : ${matched} slide(s) retrouvée(s)${missing ? `, ${missing} introuvable(s) (importe-les puis réessaie)` : ''}.`;
    } catch (e) {
      ioMsg.textContent = `Import impossible : ${(e as Error).message}.`;
    }
  };

  let lastKey = '';
  const refresh = () => {
    const { plan } = derived();
    const p = projectStore.project;
    if (document.activeElement !== seed) seed.value = String(p.seed);
    if (document.activeElement !== maxStops) maxStops.value = String(p.maxStops);
    if (document.activeElement !== maxPer) maxPer.value = String(p.maxPerStop);
    quality.value = p.settings.quality;
    rSpeed.checked = p.settings.reactions.speed;
    rHit.checked = p.settings.reactions.wallHit;
    cine.checked = p.settings.cinematic;
    if (document.activeElement !== speed) speed.value = String(p.settings.speed);
    showSpeed();
    view.value = p.settings.slideView;
    multi.checked = p.settings.multiPerWall;
    layout.value = p.settings.wallLayout;
    anim.value = p.settings.slideAnim;
    steps.checked = p.settings.revealSteps;
    build.refresh();
    maxPer.disabled = !p.settings.multiPerWall;
    layout.disabled = !p.settings.multiPerWall;
    maxStops.disabled = !p.settings.multiPerWall && p.stopsMode === 'auto';
    multiHint.textContent = p.settings.multiPerWall
      ? (p.settings.wallLayout === 'mosaic'
        ? 'Mosaïque : toutes les slides de l\'arrêt apparaissent ensemble sur le mur, la courante est mise en avant ; « suivant » passe à la suivante.'
        : 'Une à la fois : « suivant » change la slide sur le même mur, le robot ne bouge pas.')
      : 'Une slide par arrêt : autant d\'arrêts que de slides (dans la limite du labyrinthe).';
    const C = plan.search.capacity;
    capHint.textContent = `(défaut min(capacité, 20) = ${Math.min(C, 20)})`;
    stats.textContent = '';
    stats.append(
      h('span', {}, h('b', {}, `${plan.K} arrêt${plan.K > 1 ? 's' : ''}`), ` utilisés sur ${C} possibles`),
      h('span', {}, 'Trajet : ', h('b', {}, `${plan.search.path.length} cellules`)),
      h('span', {}, 'Labyrinthe : ', h('b', {}, `seed ${plan.search.mazeSeed}`), plan.search.mazeSeed !== plan.search.requestedSeed ? ` (demandée ${plan.search.requestedSeed})` : ''),
      h('span', {}, 'Panneaux : ', h('b', {}, ratioName(plan.panelRatio))),
    );
    const key = `${plan.search.mazeSeed}|${plan.stops.map((s) => s.pathIndex).join(',')}|${canvas.clientWidth}`;
    if (key !== lastKey) {
      lastKey = key;
      const nav = buildNavPlan(plan, { seed: plan.search.mazeSeed, speedReactions: false, wallHits: false });
      drawPreview(canvas, plan, nav);
    }
  };
  new ResizeObserver(() => {
    lastKey = '';
    refresh();
  }).observe(canvas);
  return { el, refresh };
}
