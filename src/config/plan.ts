// Zone B : plan de la présentation (couverture, arrêts, clôture), mode auto / manuel, validation en ligne.

import {
  cleanLabel, labelFromName, legColor, makeRef, syncManual, toManual, LABEL_MAX, SLIDE_ANIMS,
  type PresentationPlan, type Project, type SlideAnimRef, type SlideRef, type StepsRef,
} from '../core/project.ts';
import { getBlocks } from '../storage/blocks.ts';
import type { Validation } from '../core/validate.ts';
import { library, projectStore } from '../storage/assets.ts';
import { DND_ASSETS, DND_REF, confirmDialog, h, pickAsset, popover, thumbImg } from './library.ts';

export interface Derived {
  plan: PresentationPlan;
  validation: Validation;
}

export interface PlanZone {
  el: HTMLElement;
  refresh(): void;
}

// ---------------------------------------------------------------------------
// Opérations sur le projet (toutes passent par projectStore.update → sauvegarde auto)
// ---------------------------------------------------------------------------

function refFor(assetId: string): SlideRef | null {
  const a = library.get(assetId);
  return a ? makeRef(a) : null;
}

function allRefs(p: Project): SlideRef[] {
  return [p.cover, ...p.content, p.closing].filter(Boolean) as SlideRef[];
}

export function usageCount(p: Project, assetId: string): number {
  let n = 0;
  for (const r of allRefs(p)) if (r.assetId === assetId) n++;
  return n;
}

/** Insère des slides de contenu (à un index du contenu, ou dans un arrêt en manuel). */
export function insertAssets(ids: string[], at: { index?: number; stop?: number; before?: string | null } = {}): void {
  const refs = ids.map(refFor).filter(Boolean) as SlideRef[];
  if (!refs.length) return;
  projectStore.update((p) => {
    if (p.stopsMode === 'manual') {
      p.content.push(...refs);
      if (p.groups.length === 0) p.groups.push([]);
      const k = at.stop ?? p.groups.length - 1;
      const g = p.groups[Math.min(k, p.groups.length - 1)];
      const pos = at.before ? g.indexOf(at.before) : -1;
      g.splice(pos >= 0 ? pos : g.length, 0, ...refs.map((r) => r.id));
      syncManual(p);
    } else {
      const idx = at.before ? p.content.findIndex((r) => r.id === at.before) : at.index ?? -1;
      p.content.splice(idx >= 0 ? idx : p.content.length, 0, ...refs);
    }
  });
}

/** Ajoute au plan toutes les slides de la bibliothèque non encore utilisées (garde, arrêts, clôture). */
export function addAllToPlan(): void {
  projectStore.update((p) => {
    const used = new Set(allRefs(p).map((r) => r.assetId));
    const fresh = library.all().filter((a) => !used.has(a.id));
    if (fresh.length === 0) return;
    if (p.useCover && !p.cover) p.cover = makeRef(fresh.shift() as (typeof fresh)[number]);
    if (!p.closing && fresh.length) p.closing = makeRef(fresh.pop() as (typeof fresh)[number]);
    const refs = fresh.map((a) => makeRef(a));
    p.content.push(...refs);
    if (p.stopsMode === 'manual') {
      if (p.groups.length === 0) p.groups.push([]);
      syncManual(p);
    }
  });
}

export function forgetAssets(ids: string[]): void {
  const set = new Set(ids);
  projectStore.update((p) => {
    if (p.cover && set.has(p.cover.assetId)) p.cover = null;
    if (p.closing && set.has(p.closing.assetId)) p.closing = null;
    p.content = p.content.filter((r) => !set.has(r.assetId));
    if (p.stopsMode === 'manual') syncManual(p);
  });
}

function removeRef(refId: string): void {
  projectStore.update((p) => {
    if (p.cover?.id === refId) p.cover = null;
    if (p.closing?.id === refId) p.closing = null;
    p.content = p.content.filter((r) => r.id !== refId);
    if (p.stopsMode === 'manual') syncManual(p);
  });
}

/** Retire une ref de partout et la renvoie (pour un déplacement). */
function takeRef(p: Project, refId: string): SlideRef | null {
  let r: SlideRef | null = null;
  if (p.cover?.id === refId) {
    r = p.cover;
    p.cover = null;
  } else if (p.closing?.id === refId) {
    r = p.closing;
    p.closing = null;
  } else {
    const i = p.content.findIndex((x) => x.id === refId);
    if (i >= 0) r = p.content.splice(i, 1)[0];
    for (const g of p.groups) {
      const j = g.indexOf(refId);
      if (j >= 0) g.splice(j, 1);
    }
  }
  return r;
}

function moveRef(refId: string, at: { before?: string | null; stop?: number }): void {
  projectStore.update((p) => {
    if (at.before === refId) return;
    const r = takeRef(p, refId);
    if (!r) return;
    if (p.stopsMode === 'manual') {
      p.content.push(r);
      let k = at.stop ?? -1;
      if (at.before) k = p.groups.findIndex((g) => g.includes(at.before as string));
      if (k < 0) k = p.groups.length - 1;
      if (p.groups.length === 0) p.groups.push([]);
      const g = p.groups[Math.min(Math.max(0, k), p.groups.length - 1)];
      const pos = at.before ? g.indexOf(at.before) : -1;
      g.splice(pos >= 0 ? pos : g.length, 0, r.id);
      syncManual(p);
    } else {
      const idx = at.before ? p.content.findIndex((x) => x.id === at.before) : -1;
      p.content.splice(idx >= 0 ? idx : p.content.length, 0, r);
    }
  });
}

function shiftRef(refId: string, delta: number): void {
  projectStore.update((p) => {
    if (p.stopsMode === 'manual') {
      // déplacement dans la liste globale : peut franchir la frontière d'un arrêt
      const flat = p.groups.flatMap((g, k) => g.map((id) => ({ id, k })));
      const i = flat.findIndex((x) => x.id === refId);
      if (i < 0) return;
      const g = p.groups[flat[i].k];
      const j = g.indexOf(refId);
      if (delta < 0) {
        if (j > 0) [g[j - 1], g[j]] = [g[j], g[j - 1]];
        else if (flat[i].k > 0) {
          g.splice(j, 1);
          p.groups[flat[i].k - 1].push(refId);
        }
      } else if (j < g.length - 1) [g[j + 1], g[j]] = [g[j], g[j + 1]];
      else if (flat[i].k < p.groups.length - 1) {
        g.splice(j, 1);
        p.groups[flat[i].k + 1].unshift(refId);
      }
      syncManual(p);
      return;
    }
    const i = p.content.findIndex((r) => r.id === refId);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= p.content.length) return;
    [p.content[i], p.content[j]] = [p.content[j], p.content[i]];
  });
}

function setSlot(which: 'cover' | 'closing', assetId: string | null, fromRef?: string): void {
  projectStore.update((p) => {
    let r: SlideRef | null = null;
    if (fromRef) r = takeRef(p, fromRef);
    else if (assetId) r = refFor(assetId);
    if (which === 'cover') {
      p.cover = r;
      if (r) p.useCover = true;
    } else p.closing = r;
    if (p.stopsMode === 'manual') syncManual(p);
  });
}

function ensureManual(plan: PresentationPlan): void {
  const p = projectStore.project;
  if (p.stopsMode !== 'manual') {
    projectStore.update((q) => toManual(q, plan.groups));
  }
}

// ---------------------------------------------------------------------------
// Rendu
// ---------------------------------------------------------------------------

export function mountPlan(derived: () => Derived): PlanZone {
  const head = h('div', { class: 'zone-head' }, h('h2', {}, 'Plan de la présentation'));
  const summary = h('span', { class: 'dim', style: 'font-size:12px' });
  head.append(summary);
  const btnAll = h('button', { title: 'Ajoute toutes les slides de la bibliothèque non encore utilisées, dans l\'ordre' }, 'Tout ajouter dans l\'ordre');
  const btnAuto = h('button', { title: 'Recalcule la répartition des slides par arrêt' }, 'Répartir automatiquement');
  const btnClear = h('button', { class: 'danger' }, 'Vider le plan');
  const modeAuto = h('button', {}, 'Auto');
  const modeManual = h('button', {}, 'Manuel');
  const toolbar = h('div', { class: 'toolbar' }, btnAll, btnAuto, h('span', { class: 'grow' }), h('div', { class: 'seg', title: 'Répartition des slides par arrêt' }, modeAuto, modeManual), btnClear);
  const body = h('div', { class: 'zone-body' });
  const el = h('section', { class: 'zone', id: 'zone-plan' }, head, toolbar, body);

  btnAll.onclick = () => addAllToPlan();
  btnAuto.onclick = () => projectStore.update((p) => {
    p.stopsMode = 'auto';
    p.groups = [];
  });
  btnClear.onclick = async () => {
    if (!(await confirmDialog('Vider le plan ?', 'Les slides restent dans la bibliothèque.', 'Vider'))) return;
    projectStore.update((p) => {
      p.cover = null;
      p.content = [];
      p.closing = null;
      p.groups = [];
      p.stopsMode = 'auto';
    });
  };
  modeAuto.onclick = () => btnAuto.click();
  modeManual.onclick = () => ensureManual(derived().plan);

  const numberOf = new Map<string, number>();
  const stopOf = new Map<string, { stop: number; sub: number; count: number }>();

  const optionsPopover = (anchor: HTMLElement, r: SlideRef) => {
    const label = h('input', { type: 'text', maxlength: LABEL_MAX, value: r.label });
    const fit = h('select', {}, h('option', { value: 'contain' }, 'Contenir (slide entière, bandes si besoin)'), h('option', { value: 'cover' }, 'Remplir (recadrée au format du panneau)'));
    fit.value = r.fit;
    const note = h('textarea', { placeholder: 'Note personnelle (non affichée dans la slide)' });
    note.value = r.note;
    const counter = h('span', { class: 'dim', style: 'font-size:11px' });
    const upd = () => (counter.textContent = `${label.value.length}/${LABEL_MAX}`);
    label.addEventListener('input', upd);
    upd();
    const ok = h('button', { class: 'primary' }, 'OK');
    const proj = projectStore.project;
    const role = proj.cover?.id === r.id ? 'cover' : proj.closing?.id === r.id ? 'closing' : 'content';
    const globalAnim = SLIDE_ANIMS.find((a) => a[0] === proj.settings.slideAnim)?.[1] ?? '';
    const anim = h('select', {}, h('option', { value: 'inherit' }, `Comme le réglage global (${globalAnim.toLowerCase()})`),
      ...SLIDE_ANIMS.map(([v, l]) => h('option', { value: v }, l)));
    anim.value = r.anim;
    const steps = h('select', {}, h('option', { value: 'inherit' }, `Comme le réglage global (${proj.settings.revealSteps ? 'oui' : 'non'})`),
      h('option', { value: 'on' }, 'Oui : bloc par bloc'), h('option', { value: 'off' }, 'Non : slide entière'));
    steps.value = r.steps;
    const preview = h('div', { class: 'blk-preview' }, thumbImg(r.assetId, ''));
    const blkInfo = h('div', { class: 'dim', style: 'font-size:11.5px;margin-top:4px' }, 'Détection des blocs…');
    void getBlocks(r.assetId).then((bl) => {
      bl.forEach((b, i) => {
        const box = h('div', { class: 'blk' }, h('b', {}, String(i + 1)));
        box.style.left = `${b.x0 * 100}%`;
        box.style.top = `${b.y0 * 100}%`;
        box.style.width = `${(b.x1 - b.x0) * 100}%`;
        box.style.height = `${(b.y1 - b.y0) * 100}%`;
        preview.append(box);
      });
      blkInfo.textContent = bl.length
        ? `${bl.length} bloc${bl.length > 1 ? 's' : ''} détecté${bl.length > 1 ? 's' : ''} : le titre s'affiche d'abord, puis un bloc à chaque « suivant ».`
        : 'Aucun bloc détecté (photo, slide très chargée ou un seul bloc) : la slide s\'affiche en entier.';
    });
    const content = h('div', {},
      h('h4', {}, 'Options de la slide'),
      h('label', {}, 'Label (timeline) ', counter), label,
      h('label', {}, 'Ajustement sur le panneau'), fit,
      role !== 'cover' ? h('label', {}, 'Animation d\'apparition') : '', role !== 'cover' ? anim : '',
      role === 'content' ? h('label', {}, 'Révélation du contenu') : '', role === 'content' ? steps : '',
      role === 'content' ? preview : '', role === 'content' ? blkInfo : '',
      h('label', {}, 'Note'), note,
      h('div', { class: 'foot' }, ok));
    const close = popover(anchor, content);
    const apply = () => {
      projectStore.update((p) => {
        const t = allRefs(p).find((x) => x.id === r.id);
        if (!t) return;
        t.label = cleanLabel(label.value) || labelFromName(library.get(t.assetId)?.name ?? '');
        t.fit = fit.value === 'cover' ? 'cover' : 'contain';
        t.note = note.value;
        t.anim = anim.value as SlideAnimRef;
        t.steps = steps.value as StepsRef;
      });
      close();
    };
    ok.onclick = apply;
    label.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
  };

  const accepts = (e: DragEvent) => {
    const t = Array.from(e.dataTransfer?.types ?? []);
    return t.includes(DND_ASSETS) || t.includes(DND_REF);
  };
  const readDrop = (e: DragEvent): { assets: string[]; ref: string | null } => {
    const a = e.dataTransfer?.getData(DND_ASSETS);
    const r = e.dataTransfer?.getData(DND_REF);
    let assets: string[] = [];
    try {
      assets = a ? (JSON.parse(a) as string[]) : [];
    } catch {
      assets = [];
    }
    return { assets, ref: r || null };
  };
  const dropTarget = (node: HTMLElement, cls: string, onDrop: (d: { assets: string[]; ref: string | null }) => void) => {
    node.addEventListener('dragover', (e) => {
      if (!accepts(e)) return;
      e.preventDefault();
      e.stopPropagation();
      node.classList.add(cls);
    });
    node.addEventListener('dragleave', () => node.classList.remove(cls));
    node.addEventListener('drop', (e) => {
      if (!accepts(e)) return;
      e.preventDefault();
      e.stopPropagation();
      node.classList.remove(cls);
      onDrop(readDrop(e));
    });
  };

  const slotBlock = (which: 'cover' | 'closing', r: SlideRef | null, enabled: boolean): HTMLElement => {
    const slot = h('div', { class: `slot${r ? ' filled' : ''}` });
    if (r) {
      const a = library.get(r.assetId);
      const opts = h('button', { class: 'icon ghost', title: 'Options (label, ajustement, note)' }, '⚙');
      opts.onclick = () => optionsPopover(opts, r);
      const change = h('button', { class: 'icon ghost', title: 'Choisir une autre slide' }, '⇄');
      change.onclick = () => pickAsset(change, 'Choisir la slide', (id) => setSlot(which, id));
      const rm = h('button', { class: 'icon ghost', title: 'Retirer (reste dans la bibliothèque)' }, '✕');
      rm.onclick = () => setSlot(which, null);
      slot.append(thumbImg(r.assetId, ''), h('div', { class: 'slot-label' }, h('b', {}, r.label || '(sans label)'), h('small', { class: 'dim' }, a ? `${a.width} × ${a.height} · ${r.fit === 'cover' ? 'remplir' : 'contenir'}` : '⚠ slide introuvable')), opts, change, rm);
    } else {
      const choose = h('button', {}, 'Choisir…');
      choose.onclick = () => pickAsset(choose, which === 'cover' ? 'Slide de garde' : 'Slide de clôture', (id) => setSlot(which, id));
      slot.append(h('div', { class: 'slot-label dim' }, 'Glisse une slide ici depuis la bibliothèque ou'), choose);
    }
    if (!enabled) slot.style.opacity = '.45';
    dropTarget(slot, 'drag-over', (d) => {
      if (d.ref) setSlot(which, null, d.ref);
      else if (d.assets[0]) setSlot(which, d.assets[0]);
    });
    return slot;
  };

  const rowFor = (r: SlideRef): HTMLElement => {
    const so = stopOf.get(r.id);
    const color = so ? legColor(so.stop) : '#555';
    const up = h('button', { title: 'Monter (Alt+↑)' }, '↑');
    const down = h('button', { title: 'Descendre (Alt+↓)' }, '↓');
    const opts = h('button', { title: 'Options : label, ajustement, note' }, '⚙');
    const change = h('button', { title: 'Remplacer par une autre slide' }, '⇄');
    const rm = h('button', { title: 'Retirer du plan (Suppr)' }, '✕');
    const a = library.get(r.assetId);
    const row = h('div', { class: 'row', tabindex: 0, draggable: 'true' },
      h('span', { class: 'handle', title: 'Glisser pour réordonner' }, '⠿'),
      h('span', { class: 'num' }, String(numberOf.get(r.id) ?? '')),
      thumbImg(r.assetId, ''),
      h('div', { class: 'lbl' }, h('b', {}, r.label || '(sans label)'),
        h('small', {}, so ? `Arrêt ${so.stop + 1}${so.count > 1 ? ` · ${so.sub + 1}/${so.count}` : ''}${a ? '' : ' · ⚠ introuvable'}${r.fit === 'cover' ? ' · remplir' : ''}${r.note ? ' · 📝' : ''}` : (a ? 'non placée (capacité dépassée)' : '⚠ introuvable'))),
      h('div', { class: 'acts' }, up, down, opts, change, rm));
    row.style.borderLeftColor = color;
    up.onclick = () => shiftRef(r.id, -1);
    down.onclick = () => shiftRef(r.id, 1);
    opts.onclick = () => optionsPopover(opts, r);
    change.onclick = () => pickAsset(change, 'Remplacer par…', (id) => projectStore.update((p) => {
      const t = p.content.find((x) => x.id === r.id);
      const asset = library.get(id);
      if (t && asset) {
        t.assetId = id;
        t.label = labelFromName(asset.name);
      }
    }));
    rm.onclick = () => removeRef(r.id);
    row.addEventListener('keydown', (e) => {
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        shiftRef(r.id, e.key === 'ArrowUp' ? -1 : 1);
        requestAnimationFrame(() => (body.querySelector(`[data-ref="${r.id}"]`) as HTMLElement | null)?.focus());
      } else if (e.key === 'Delete') {
        e.preventDefault();
        removeRef(r.id);
      }
    });
    row.dataset.ref = r.id;
    row.addEventListener('dragstart', (e) => {
      e.dataTransfer?.setData(DND_REF, r.id);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      row.classList.add('dragging');
    });
    row.addEventListener('dragend', () => row.classList.remove('dragging'));
    dropTarget(row, 'drag-over-before', (d) => {
      if (d.ref) moveRef(d.ref, { before: r.id });
      else insertAssets(d.assets, { before: r.id });
    });
    return row;
  };

  const refresh = () => {
    const { plan, validation } = derived();
    const p = projectStore.project;
    const manual = p.stopsMode === 'manual';
    modeAuto.classList.toggle('on', !manual);
    modeManual.classList.toggle('on', manual);
    numberOf.clear();
    stopOf.clear();
    for (const s of plan.slides) {
      numberOf.set(s.ref.id, s.index + 1);
      if (s.role === 'content') stopOf.set(s.ref.id, { stop: s.stop, sub: s.sub, count: s.subCount });
    }
    summary.textContent = `${plan.S} slide${plan.S > 1 ? 's' : ''} · ${plan.K} arrêt${plan.K > 1 ? 's' : ''}`;
    const scroll = body.scrollTop;
    body.textContent = '';

    // Validation en ligne
    const issues = h('div', { class: 'msgs', style: 'margin:0 0 10px' });
    if (validation.issues.length === 0) issues.append(h('div', { class: 'msg ok' }, h('span', {}, '✓ Prêt : lance la présentation avec Entrée.')));
    for (const i of validation.issues) issues.append(h('div', { class: `msg ${i.severity}` }, h('span', {}, `${i.severity === 'error' ? '⛔' : i.severity === 'warning' ? '⚠' : 'ℹ'} ${i.message}`)));
    body.append(issues);

    // Slide de garde
    const useCover = h('input', { type: 'checkbox' }) as HTMLInputElement;
    useCover.checked = p.useCover;
    useCover.onchange = () => projectStore.update((q) => (q.useCover = useCover.checked));
    body.append(h('div', { class: 'block' },
      h('div', { class: 'block-head' }, h('h3', {}, 'Slide de garde'), h('label', { style: 'font-size:12px;display:flex;gap:6px;align-items:center;cursor:pointer' }, useCover, 'Utiliser')),
      h('div', { class: 'block-body' }, slotBlock('cover', p.cover, p.useCover),
        h('div', { class: 'dim', style: 'font-size:11.5px;margin-top:6px' }, 'Affichée en plein écran, le labyrinthe 3D en incrustation ; le premier « suivant » lance la cinématique d\'immersion.'))));

    // Arrêts
    const stopsBody = h('div', { class: 'block-body' });
    const addStopBtn = h('button', { class: 'ghost', title: 'Ajouter un arrêt vide (passe en mode manuel)' }, '+ Arrêt');
    addStopBtn.onclick = () => {
      ensureManual(derived().plan);
      projectStore.update((q) => q.groups.push([]));
    };
    body.append(h('div', { class: 'block' },
      h('div', { class: 'block-head' }, h('h3', {}, `Arrêts (${plan.K})`), h('span', { class: 'dim', style: 'font-size:11.5px' }, manual ? 'mode manuel' : 'répartition automatique'), addStopBtn),
      stopsBody));
    if (p.content.length === 0 && !manual) {
      stopsBody.append(h('div', { class: 'empty' }, 'Aucune slide de contenu. Sélectionne des slides dans la bibliothèque puis « Ajouter à la présentation », ou glisse-les ici.'));
    }
    if (!manual) {
      const rows = h('div', { class: 'rows' });
      let lastStop = -2;
      for (const r of p.content) {
        const so = stopOf.get(r.id);
        const k = so ? so.stop : -1;
        if (k !== lastStop) {
          const split = h('button', { class: 'ghost', title: 'Passer en manuel et scinder cet arrêt' }, 'scinder');
          const merge = h('button', { class: 'ghost', title: 'Passer en manuel et fusionner avec l\'arrêt précédent' }, 'fusionner ↑');
          const kk = k;
          split.onclick = () => {
            ensureManual(derived().plan);
            splitStop(kk);
          };
          merge.onclick = () => {
            ensureManual(derived().plan);
            mergeStop(kk);
          };
          const sep = h('div', { class: 'stop-sep' }, h('span', { class: 'dot' }), k >= 0 ? `Arrêt ${k + 1}` : 'Hors capacité');
          (sep.firstChild as HTMLElement).style.background = k >= 0 ? legColor(k) : '#555';
          if (k >= 0 && (so?.count ?? 0) > 1) sep.append(split);
          if (k > 0) sep.append(merge);
          rows.append(sep);
          lastStop = k;
        }
        rows.append(rowFor(r));
      }
      stopsBody.append(rows);
      const end = h('div', { class: 'end-drop' }, 'Glisse ici pour ajouter à la fin');
      dropTarget(end, 'drag-over', (d) => {
        if (d.ref) moveRef(d.ref, { before: null });
        else insertAssets(d.assets);
      });
      stopsBody.append(end);
    } else {
      const byId = new Map(p.content.map((r) => [r.id, r] as const));
      p.groups.forEach((g, k) => {
        const merge = h('button', { class: 'ghost', disabled: k === 0, title: 'Fusionner avec l\'arrêt précédent' }, 'Fusionner ↑');
        const split = h('button', { class: 'ghost', disabled: g.length < 2, title: 'Scinder en deux arrêts' }, 'Scinder');
        const del = h('button', { class: 'ghost', title: g.length ? 'Supprimer l\'arrêt (ses slides rejoignent l\'arrêt précédent)' : 'Supprimer cet arrêt vide' }, '✕');
        merge.onclick = () => mergeStop(k);
        split.onclick = () => splitStop(k);
        del.onclick = () => deleteStop(k);
        const rows = h('div', { class: 'rows' });
        for (const id of g) {
          const r = byId.get(id);
          if (r) rows.append(rowFor(r));
        }
        const card = h('div', { class: 'stop-card' },
          h('div', { class: 'stop-card-head' }, h('span', { class: 'dot' }), `Arrêt ${k + 1}`, h('span', { class: 'dim', style: 'font-weight:400' }, `· ${g.length} slide${g.length > 1 ? 's' : ''}${g.length > p.maxPerStop ? ` (max ${p.maxPerStop})` : ''}`), h('span', { class: 'grow' }), merge, split, del),
          rows);
        card.style.borderTopColor = legColor(k);
        (card.querySelector('.dot') as HTMLElement).style.background = legColor(k);
        dropTarget(card, 'drag-over', (d) => {
          if (d.ref) moveRef(d.ref, { stop: k });
          else insertAssets(d.assets, { stop: k });
        });
        stopsBody.append(card);
      });
      const add = h('button', {}, '+ Ajouter un arrêt');
      add.onclick = () => projectStore.update((q) => q.groups.push([]));
      stopsBody.append(add);
    }

    // Clôture
    body.append(h('div', { class: 'block' },
      h('div', { class: 'block-head' }, h('h3', {}, 'Slide de clôture'), h('span', { class: 'req' }, 'obligatoire')),
      h('div', { class: 'block-body' }, slotBlock('closing', p.closing, true),
        h('div', { class: 'dim', style: 'font-size:11.5px;margin-top:6px' }, 'Toujours projetée sur le grand panneau au centre du labyrinthe.'))));
    body.scrollTop = scroll;
  };

  return { el, refresh };
}

function splitStop(k: number): void {
  projectStore.update((p) => {
    const g = p.groups[k];
    if (!g || g.length < 2) return;
    const cut = Math.ceil(g.length / 2);
    p.groups.splice(k, 1, g.slice(0, cut), g.slice(cut));
    syncManual(p);
  });
}

function mergeStop(k: number): void {
  projectStore.update((p) => {
    if (k <= 0 || !p.groups[k]) return;
    p.groups[k - 1].push(...p.groups[k]);
    p.groups.splice(k, 1);
    syncManual(p);
  });
}

function deleteStop(k: number): void {
  projectStore.update((p) => {
    const g = p.groups[k];
    if (!g) return;
    if (g.length && k > 0) p.groups[k - 1].push(...g);
    else if (g.length && p.groups[k + 1]) p.groups[k + 1].unshift(...g);
    else if (g.length) return;
    p.groups.splice(k, 1);
    syncManual(p);
  });
}
