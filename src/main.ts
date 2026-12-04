// Micromouse Studio — routeur : configuration (#/config) ↔ présentation (#/play?s=n) ↔ simulateur (#/sim).

import './config/styles.css';
import { buildPlan, makeRef, syncManual, type PresentationPlan } from './core/project.ts';
import { validate } from './core/validate.ts';
import { library, projectStore } from './storage/assets.ts';
import { h, mountLibrary } from './config/library.ts';
import { addAllToPlan, forgetAssets, insertAssets, mountPlan, usageCount, type Derived } from './config/plan.ts';
import { generateDemoSlides } from './storage/importers.ts';
import { mountSettings } from './config/settings.ts';
import type { Player, UrlPos } from './play/engine.ts';
import type { SimHandle } from './sim/index.ts';
import { isTeamAppOpen, openTeamApp } from './equipe/ouvrir.ts';

const app = document.getElementById('app') as HTMLElement;

// ---------------------------------------------------------------------------
// Plan dérivé (mis en cache tant que projet et bibliothèque ne changent pas)
// ---------------------------------------------------------------------------

let libVersion = 0;
library.onChange(() => libVersion++);
let cacheKey = '';
let cache: Derived | null = null;
function derived(): Derived {
  const key = `${projectStore.version}:${libVersion}`;
  if (cache && key === cacheKey) return cache;
  const p = projectStore.project;
  const assets = library.infoMap();
  const plan = buildPlan(p, assets);
  const validation = validate(p, plan, assets);
  cache = { plan, validation };
  cacheKey = key;
  return cache;
}

// ---------------------------------------------------------------------------
// Écran de configuration
// ---------------------------------------------------------------------------

let configEl: HTMLElement | null = null;
let refreshConfig: (() => void) | null = null;
let notice: HTMLElement | null = null;

function buildConfig(): HTMLElement {
  const launch = h('button', { class: 'primary launch', title: 'Entrée' }, 'Lancer la présentation ▶', h('kbd', {}, 'Entrée'));
  const pill = h('span', { class: 'issues-pill ok' });
  const save = h('span', { class: 'save-state' });
  notice = h('div', { class: 'msgs', style: 'margin:8px 14px 0' });
  const logo = h('span', { class: 'brand-logo', html: '<svg width="18" height="18" viewBox="0 0 32 32"><path d="M4 4h24v4H8v8h10v4H8v8H4z" fill="#e33"/><circle cx="23" cy="23" r="5" fill="#35d3c0"/></svg>' });
  const simBtn = h('button', { class: 'sim-open', title: 'Simuler les algorithmes sur le labyrinthe de la présentation (touche S pendant la présentation)' }, 'Simulateur');
  simBtn.onclick = () => {
    location.hash = '#/sim';
  };
  const teamBtn = h('button', { class: 'sim-open', title: 'Application de simulation de l\u2019équipe, telle quelle (touche M pendant la présentation, Échap pour revenir)' }, 'Application de l\u2019équipe');
  teamBtn.onclick = () => openTeamApp();
  const top = h('header', { class: 'topbar' },
    h('div', { class: 'brand' }, logo, h('span', {}, 'Micromouse Studio', h('br'), h('small', {}, 'présentation et simulation dans un labyrinthe 3D'))),
    h('span', { class: 'spacer' }), save, simBtn, teamBtn, pill, launch);

  const lib = mountLibrary({
    addToPlan: (ids) => insertAssets(ids),
    usage: (id) => usageCount(projectStore.project, id),
    forget: (ids) => forgetAssets(ids),
  });
  const plan = mountPlan(derived);
  const settings = mountSettings(derived);
  const tabs = h('nav', { class: 'tabs' });
  const zones = [lib.el, plan.el, settings.el];
  const names = ['Bibliothèque', 'Plan', 'Paramètres'];
  let active = 1;
  const tabBtns = names.map((n, i) => {
    const b = h('button', {}, n);
    b.onclick = () => setTab(i);
    tabs.append(b);
    return b;
  });
  const setTab = (i: number) => {
    active = i;
    zones.forEach((z, k) => z.classList.toggle('active', k === i));
    tabBtns.forEach((b, k) => b.classList.toggle('active', k === i));
    if (i === 2) settings.refresh();
  };
  setTab(active);
  const grid = h('main', { class: 'cfg-grid' }, ...zones);
  const root = h('div', { class: 'cfg' }, top, h('div', {}, tabs, notice), grid);

  launch.onclick = () => void startPresentation(null);
  pill.onclick = () => setTab(1);

  const refresh = () => {
    const { validation } = derived();
    const errors = validation.issues.filter((i) => i.severity === 'error').length;
    const warns = validation.issues.filter((i) => i.severity === 'warning').length;
    pill.className = `issues-pill${errors ? '' : ' ok'}`;
    pill.textContent = errors ? `${errors} erreur${errors > 1 ? 's' : ''} à corriger` : warns ? `Prêt · ${warns} avertissement${warns > 1 ? 's' : ''}` : 'Prêt';
    launch.toggleAttribute('disabled', !validation.ok);
    launch.title = validation.ok ? 'Entrée' : validation.issues.find((i) => i.severity === 'error')?.message ?? '';
    save.className = `save-state${projectStore.saveState === 'error' ? ' error' : ''}`;
    save.textContent = projectStore.saveState === 'saved' ? 'Sauvegardé ✓' : projectStore.saveState === 'pending' ? 'Sauvegarde…' : `⚠ ${projectStore.lastError}`;
    plan.refresh();
    settings.refresh();
    lib.refresh();
  };
  refreshConfig = refresh;
  projectStore.onChange(refresh);
  library.onChange(refresh);
  refresh();
  return root;
}

function showNotice(text: string, kind: 'error' | 'warning' | 'info' = 'warning'): void {
  if (!notice) return;
  const x = h('button', { class: 'ghost' }, '✕');
  const m = h('div', { class: `msg ${kind}` }, h('span', {}, text), x);
  x.onclick = () => m.remove();
  notice.append(m);
}

// ---------------------------------------------------------------------------
// Présentation
// ---------------------------------------------------------------------------

let player: Player | null = null;
let playerFailed = false;

async function getPlayer(): Promise<Player | null> {
  if (player) return player;
  if (playerFailed) return null;
  const mod = await import('./play/engine.ts');
  if (!mod.webgl2Available()) {
    playerFailed = true;
    showNotice('WebGL 2 n\'est pas disponible : la présentation 3D ne peut pas démarrer. Utilise Chrome ou Edge récents avec l\'accélération matérielle activée (Paramètres > Système), puis recharge la page.', 'error');
    return null;
  }
  try {
    player = new mod.Player(app, {
      exit: () => {
        location.hash = '#/config';
      },
      position: (q) => {
        const url = `#/play?${q}`;
        if (location.hash !== url) history.replaceState(null, '', url);
      },
      quality: (q) => projectStore.update((p) => (p.settings.quality = q)),
      settings: (patch) => projectStore.update((p) => Object.assign(p.settings, patch)),
    });
  } catch (e) {
    playerFailed = true;
    showNotice(`Impossible d'initialiser le rendu 3D (${(e as Error).message}). Vérifie que WebGL 2 est activé.`, 'error');
    return null;
  }
  return player;
}

async function startPresentation(s: UrlPos | null): Promise<void> {
  const { plan, validation } = derived();
  if (!validation.ok) {
    showNotice(`Lancement impossible : ${validation.issues.find((i) => i.severity === 'error')?.message ?? 'configuration invalide'}`, 'error');
    if (location.hash.startsWith('#/play')) history.replaceState(null, '', '#/config');
    showConfig();
    return;
  }
  await projectStore.flush();
  if (!location.hash.startsWith('#/play')) history.pushState(null, '', s ? `#/play?${s.kind}=${s.n}` : '#/play');
  await showPlay(plan, s);
}

async function showPlay(plan: PresentationPlan, s: UrlPos | null): Promise<void> {
  const p = await getPlayer();
  if (!p) {
    history.replaceState(null, '', '#/config');
    showConfig();
    return;
  }
  if (configEl) configEl.classList.add('hidden');
  try {
    await p.load(plan, JSON.parse(JSON.stringify(projectStore.project)), s);
  } catch (e) {
    console.error(e);
    p.suspend();
    showNotice(`Erreur au lancement de la présentation : ${(e as Error).message}`, 'error');
    history.replaceState(null, '', '#/config');
    showConfig();
  }
}

// ---------------------------------------------------------------------------
// Simulateur
// ---------------------------------------------------------------------------

let simHandle: SimHandle | null = null;
let simEl: HTMLElement | null = null;

async function showSim(): Promise<void> {
  player?.suspend();
  if (configEl) configEl.classList.add('hidden');
  if (simHandle) return;
  const { mountSimulation } = await import('./sim/index.ts');
  if (simHandle || parseHash().route !== 'sim') return;
  simEl = h('div', { class: 'sim-page' });
  app.append(simEl);
  try {
    simHandle = mountSimulation(simEl, derived().plan.search.maze, { onClose: () => (location.hash = '#/config'), closeLabel: 'Retour au Studio' });
  } catch (e) {
    closeSim();
    location.hash = '#/config';
    showNotice(`Impossible d'ouvrir le simulateur (${(e as Error).message}). Vérifie que WebGL est activé.`, 'error');
  }
}

function closeSim(): void {
  simHandle?.dispose();
  simHandle = null;
  simEl?.remove();
  simEl = null;
}

function showConfig(): void {
  closeSim();
  player?.suspend();
  if (!configEl) {
    configEl = buildConfig();
    app.append(configEl);
  }
  configEl.classList.remove('hidden');
  refreshConfig?.();
}

function parseHash(): { route: 'config' | 'play' | 'sim'; s: UrlPos | null } {
  const hsh = location.hash || '#/config';
  if (hsh.startsWith('#/sim')) return { route: 'sim', s: null };
  const m = /^#\/play(?:\?([sb])=(\d+))?/.exec(hsh);
  if (m) return { route: 'play', s: m[1] !== undefined ? { kind: m[1] as 's' | 'b', n: parseInt(m[2], 10) } : null };
  return { route: 'config', s: null };
}

async function route(): Promise<void> {
  const r = parseHash();
  if (r.route === 'sim') {
    await showSim();
    return;
  }
  closeSim();
  if (r.route === 'play') {
    const { plan, validation } = derived();
    if (!validation.ok) {
      history.replaceState(null, '', '#/config');
      showConfig();
      showNotice('La configuration n\'est pas valide : corrige les erreurs avant de lancer la présentation.', 'error');
      return;
    }
    await showPlay(plan, r.s);
  } else showConfig();
}

// Entrée = lancer (depuis l'écran de configuration, hors champ de saisie)
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.ctrlKey || e.altKey || e.metaKey || isTeamAppOpen()) return;
  if (parseHash().route !== 'config' || !configEl || configEl.classList.contains('hidden')) return;
  const t = e.target as HTMLElement | null;
  if (t && t.closest('input, textarea, select, [contenteditable], .pop, .dialog')) return;
  // un bouton / une ligne focalisé(e) AU CLAVIER garde son comportement ; après un clic souris, Entrée lance
  if (t && t.closest('button, a, .row, .tile') && t.matches(':focus-visible')) return;
  e.preventDefault();
  void startPresentation(null);
});

// ---------------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------------

async function boot(): Promise<void> {
  const params = new URLSearchParams(location.search);
  if (params.has('debug') && params.has('closeup')) {
    const p = await getPlayer();
    p?.startCloseup();
    return;
  }
  const status = h('div', {}, 'Chargement…');
  const loading = h('div', { class: 'loading' }, h('div', {}, h('div', { class: 'spin' }), status));
  app.append(loading);
  let storageError = '';
  try {
    await library.load();
  } catch (e) {
    storageError = (e as Error).message;
  }
  try {
    await projectStore.load();
  } catch (e) {
    storageError = storageError || (e as Error).message;
  }
  let seeded = false;
  if (!storageError && !params.has('nodemo')) {
    try {
      seeded = await seedDemo((t) => (status.textContent = t));
    } catch (e) {
      console.warn('démo non générée', e);
    }
  }
  loading.remove();
  window.addEventListener('hashchange', () => void route());
  window.addEventListener('popstate', () => void route());
  await route();
  if (seeded) showNotice('Bienvenue ! Une présentation de démonstration est prête : clique « Lancer la présentation » (ou Entrée). Tu peux ensuite importer tes propres slides (PDF ou images) : tout reste dans ton navigateur.', 'info');
  if (storageError) showNotice(`${storageError} Les modifications ne seront pas conservées.`, 'error');
  window.addEventListener('beforeunload', () => void projectStore.flush());
}

const SEEDED_KEY = 'micromouse-studio:demo-seeded';

/**
 * Première visite : bibliothèque et plan vides → génère les slides de démonstration et remplit le plan,
 * pour qu'un visiteur puisse lancer la présentation immédiatement. Une seule fois par navigateur
 * (si l'utilisateur vide ensuite sa bibliothèque, on ne la remplit pas à nouveau).
 */
async function seedDemo(onStatus: (t: string) => void): Promise<boolean> {
  let done = false;
  try {
    done = localStorage.getItem(SEEDED_KEY) === '1';
  } catch {
    /* stockage indisponible : on tente quand même */
  }
  const p = projectStore.project;
  if (done || library.all().length > 0 || p.cover || p.closing || p.content.length > 0) return false;
  const res = await generateDemoSlides(12, (pr) => onStatus(`Préparation de la démonstration… ${pr.done}/${pr.total}`), new AbortController().signal);
  if (res.added < 2) return false;
  addAllToPlan();
  await projectStore.flush();
  try {
    localStorage.setItem(SEEDED_KEY, '1');
  } catch {
    /* ignoré */
  }
  return true;
}

void boot();

// Utilitaires exposés pour les tests automatisés (mode ?debug uniquement).
if (new URLSearchParams(location.search).has('debug')) {
  (window as unknown as Record<string, unknown>).__mmsApp = { library, projectStore, derived, insertAssets, makeRef, syncManual };
}
