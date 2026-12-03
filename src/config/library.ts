// Zone A : bibliothèque de slides (import, vignettes paresseuses, sélection multiple) + utilitaires d'interface.

import { library } from '../storage/assets.ts';
import { filesFromDataTransfer, generateDemoSlides, importFiles, type ImportProgress, type ImportResult } from '../storage/importers.ts';
import { estimate } from '../storage/idb.ts';

// ---------------------------------------------------------------------------
// Utilitaires DOM partagés par l'écran de configuration
// ---------------------------------------------------------------------------

type Attrs = Record<string, string | number | boolean | null | undefined | EventListener>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Array<Node | string | null | undefined | false>): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') e.className = String(v);
    else if (k === 'text') e.textContent = String(v);
    else if (k === 'html') e.innerHTML = String(v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, String(v));
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    e.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return e;
}

export const DND_ASSETS = 'application/x-mms-assets';
export const DND_REF = 'application/x-mms-ref';

/** Observateur partagé : charge la miniature quand l'image devient visible. */
const io = typeof IntersectionObserver !== 'undefined'
  ? new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const img = en.target as HTMLImageElement;
      io?.unobserve(img);
      const id = img.dataset.asset;
      if (id) void library.thumbUrl(id).then((u) => { if (u && img.dataset.asset === id) img.src = u; });
    }
  }, { rootMargin: '300px' })
  : null;

/** <img> de miniature à chargement paresseux. */
export function thumbImg(assetId: string, cls = 'thumb'): HTMLImageElement {
  const img = h('img', { class: cls, alt: '', draggable: 'false', decoding: 'async' });
  img.dataset.asset = assetId;
  const known = library.thumbUrlSync(assetId);
  if (known) img.src = known;
  else if (io) io.observe(img);
  else void library.thumbUrl(assetId).then((u) => { if (u) img.src = u; });
  return img;
}

let popClose: (() => void) | null = null;

/** Popover positionné près d'un élément ; Échap ou clic extérieur ferme. */
export function popover(anchor: HTMLElement, content: HTMLElement, cls = ''): () => void {
  popClose?.();
  const back = h('div', { class: 'pop-back' });
  const pop = h('div', { class: `pop ${cls}` }, content);
  document.body.append(back, pop);
  const r = anchor.getBoundingClientRect();
  const pw = pop.offsetWidth;
  const ph = pop.offsetHeight;
  let x = Math.min(window.innerWidth - pw - 10, Math.max(10, r.left));
  let y = r.bottom + 6;
  if (y + ph > window.innerHeight - 10) y = Math.max(10, r.top - ph - 6);
  if (x < 10) x = 10;
  pop.style.left = `${x}px`;
  pop.style.top = `${y}px`;
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };
  const close = () => {
    back.remove();
    pop.remove();
    window.removeEventListener('keydown', onKey, true);
    if (popClose === close) popClose = null;
    anchor.focus?.();
  };
  back.addEventListener('mousedown', close);
  window.addEventListener('keydown', onKey, true);
  popClose = close;
  const first = pop.querySelector<HTMLElement>('input, select, textarea, button');
  first?.focus();
  return close;
}

/** Boîte de confirmation (promesse). */
export function confirmDialog(title: string, text: string, ok = 'Confirmer', danger = true): Promise<boolean> {
  return new Promise((resolve) => {
    const okBtn = h('button', { class: danger ? 'danger' : 'primary' }, ok);
    const cancel = h('button', {}, 'Annuler');
    const box = h('div', { class: 'dialog', role: 'dialog' }, h('div', {}, h('h3', {}, title), h('p', { class: 'muted' }, text), h('div', { class: 'foot' }, cancel, okBtn)));
    const done = (v: boolean) => {
      box.remove();
      window.removeEventListener('keydown', onKey, true);
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); done(false); }
      if (e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); done(true); }
    };
    okBtn.onclick = () => done(true);
    cancel.onclick = () => done(false);
    box.addEventListener('mousedown', (e) => { if (e.target === box) done(false); });
    window.addEventListener('keydown', onKey, true);
    document.body.append(box);
    cancel.focus();
  });
}

/** Sélecteur de slide (liste déroulante avec vignettes). */
export function pickAsset(anchor: HTMLElement, title: string, onPick: (assetId: string) => void): void {
  const filter = h('input', { type: 'text', placeholder: 'Filtrer par nom…' });
  const grid = h('div', { class: 'picker-grid' });
  const fill = () => {
    grid.textContent = '';
    const q = filter.value.trim().toLowerCase();
    const items = library.all().filter((a) => !q || a.name.toLowerCase().includes(q));
    if (items.length === 0) grid.append(h('div', { class: 'empty' }, library.all().length ? 'Aucun résultat.' : 'Bibliothèque vide : importe des slides d\'abord.'));
    for (const a of items) {
      const t = h('div', { class: 'tile', tabindex: 0, title: a.name },
        thumbImg(a.id),
        h('div', { class: 'meta' }, h('div', { class: 'name' }, a.name)));
      const choose = () => {
        close();
        onPick(a.id);
      };
      t.addEventListener('click', choose);
      t.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); choose(); } });
      grid.append(t);
    }
  };
  filter.addEventListener('input', fill);
  const close = popover(anchor, h('div', {}, h('h4', {}, title), filter, grid), 'picker');
  fill();
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} Ko`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2).replace('.', ',')} Go`;
}

// ---------------------------------------------------------------------------
// Zone bibliothèque
// ---------------------------------------------------------------------------

export interface LibraryCtx {
  /** Ajoute des assets au plan (dans l'ordre). */
  addToPlan(ids: string[]): void;
  /** Nombre d'utilisations d'une asset dans le plan. */
  usage(assetId: string): number;
  /** Retire du plan les références aux assets supprimées. */
  forget(ids: string[]): void;
}

export interface LibraryZone {
  el: HTMLElement;
  refresh(): void;
  selectAll(): void;
  importFiles(files: File[]): void;
}

export function mountLibrary(ctx: LibraryCtx): LibraryZone {
  const selection = new Set<string>();
  let anchorIndex = -1;
  let busy: AbortController | null = null;
  const messages: Array<{ kind: 'error' | 'warning' | 'info' | 'ok'; text: string }> = [];

  const fileInput = h('input', { type: 'file', multiple: true, accept: '.png,.jpg,.jpeg,.webp,.pdf,.pptx,.ppt,image/png,image/jpeg,image/webp,application/pdf', class: 'hidden' });
  const dirInput = h('input', { type: 'file', multiple: true, class: 'hidden' });
  dirInput.setAttribute('webkitdirectory', '');
  const demoCount = h('input', { type: 'number', min: 2, max: 60, value: 12, title: 'Nombre de slides de démonstration (2 à 60)', style: 'width:64px' });
  const btnFiles = h('button', { class: 'primary', title: 'PNG, JPG, WebP ou PDF (une slide par page)' }, 'Importer…');
  const btnDir = h('button', { title: 'Importer un dossier entier (tri naturel des noms)' }, 'Dossier…');
  const btnDemo = h('button', { title: 'Génère des slides propres pour tester sans fichiers' }, 'Slides de démonstration');
  const toolbar = h('div', { class: 'toolbar' }, btnFiles, btnDir, h('span', { class: 'grow' }), btnDemo, demoCount, fileInput, dirInput);

  const progress = h('div', { class: 'progress hidden' });
  const msgs = h('div', { class: 'msgs' });
  const selBar = h('div', { class: 'toolbar' });
  const grid = h('div', { class: 'lib-grid', tabindex: 0, 'aria-label': 'Bibliothèque de slides' });
  const storage = h('div', { class: 'dim', style: 'font-size:11.5px;padding:8px 2px 0' });
  const body = h('div', { class: 'zone-body dropzone' }, grid, storage);
  const count = h('span', { class: 'dim', style: 'font-size:12px' });
  const el = h('section', { class: 'zone', id: 'zone-library' },
    h('div', { class: 'zone-head' }, h('h2', {}, 'Bibliothèque'), count),
    toolbar, progress, msgs, selBar, body);

  const tiles = new Map<string, HTMLElement>();

  const renderMsgs = () => {
    msgs.textContent = '';
    messages.slice(-6).forEach((m, i, arr) => {
      const x = h('button', { class: 'ghost', title: 'Masquer' }, '✕');
      x.onclick = () => {
        messages.splice(messages.length - arr.length + i, 1);
        renderMsgs();
      };
      msgs.append(h('div', { class: `msg ${m.kind}` }, h('span', {}, m.text), x));
    });
    if (messages.length > 6) msgs.append(h('div', { class: 'dim', style: 'font-size:11px' }, `… ${messages.length - 6} message(s) plus ancien(s)`));
  };

  const report = (r: ImportResult, what: string) => {
    if (r.added) messages.push({ kind: 'ok', text: `${r.added} slide${r.added > 1 ? 's' : ''} ${what}${r.cancelled ? ' (import annulé en cours de route)' : ''}.` });
    else if (r.cancelled) messages.push({ kind: 'info', text: 'Import annulé.' });
    for (const e of r.errors) messages.push({ kind: e.includes('PowerPoint') ? 'warning' : 'error', text: e });
    renderMsgs();
  };

  const showProgress = (p: ImportProgress | null) => {
    if (!p) {
      progress.classList.add('hidden');
      return;
    }
    progress.classList.remove('hidden');
    progress.textContent = '';
    const cancel = h('button', { class: 'ghost', style: 'float:right;padding:0 8px' }, 'Annuler');
    cancel.onclick = () => busy?.abort();
    const pct = p.total ? Math.min(100, (p.done / p.total) * 100) : 0;
    const bar = h('i');
    bar.style.width = `${pct}%`;
    progress.append(cancel, h('div', {}, `Import : ${p.label}`), h('div', { class: 'bar' }, bar));
  };

  const run = async (job: (signal: AbortSignal) => Promise<ImportResult>, what: string) => {
    if (busy) {
      messages.push({ kind: 'info', text: 'Un import est déjà en cours.' });
      renderMsgs();
      return;
    }
    busy = new AbortController();
    btnFiles.disabled = btnDir.disabled = btnDemo.disabled = true;
    try {
      report(await job(busy.signal), what);
    } catch (e) {
      messages.push({ kind: 'error', text: (e as Error).message || String(e) });
      renderMsgs();
    } finally {
      busy = null;
      btnFiles.disabled = btnDir.disabled = btnDemo.disabled = false;
      showProgress(null);
      void refreshStorage();
    }
  };

  const doImport = (files: File[]) => {
    if (files.length === 0) return;
    void run((signal) => importFiles(files, showProgress, signal), 'importée(s)');
  };

  btnFiles.onclick = () => fileInput.click();
  btnDir.onclick = () => dirInput.click();
  fileInput.onchange = () => {
    doImport(Array.from(fileInput.files ?? []));
    fileInput.value = '';
  };
  dirInput.onchange = () => {
    doImport(Array.from(dirInput.files ?? []));
    dirInput.value = '';
  };
  btnDemo.onclick = () => {
    const n = Math.max(2, Math.min(60, Number(demoCount.value) || 12));
    demoCount.value = String(n);
    void run((signal) => generateDemoSlides(n, showProgress, signal), 'de démonstration générée(s)');
  };

  // Glisser-déposer de fichiers (sur toute la zone).
  let dragDepth = 0;
  const isFileDrag = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
  el.addEventListener('dragenter', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepth++;
    body.classList.add('drag-over');
  });
  el.addEventListener('dragover', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  el.addEventListener('dragleave', (e) => {
    if (!isFileDrag(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) body.classList.remove('drag-over');
  });
  el.addEventListener('drop', (e) => {
    if (!isFileDrag(e) || !e.dataTransfer) return;
    e.preventDefault();
    dragDepth = 0;
    body.classList.remove('drag-over');
    void filesFromDataTransfer(e.dataTransfer).then(doImport);
  });

  const order = () => library.all().map((a) => a.id);

  const updateTileState = () => {
    for (const [id, t] of tiles) {
      t.classList.toggle('selected', selection.has(id));
      const n = ctx.usage(id);
      const b = t.querySelector('.badge') as HTMLElement;
      b.textContent = n ? (n > 1 ? `×${n}` : 'dans le plan') : '';
      b.classList.toggle('hidden', n === 0);
    }
    renderSelBar();
  };

  const renderSelBar = () => {
    selBar.textContent = '';
    const n = selection.size;
    const total = library.all().length;
    count.textContent = total ? `${total} slide${total > 1 ? 's' : ''}` : '';
    if (total === 0) return;
    const add = h('button', { class: n ? 'primary' : '', disabled: n === 0 }, n > 1 ? `Ajouter les ${n} à la présentation` : 'Ajouter à la présentation');
    add.onclick = () => {
      ctx.addToPlan(order().filter((id) => selection.has(id)));
    };
    const all = h('button', { class: 'ghost', title: 'Ctrl+A' }, n === total ? 'Tout désélectionner' : 'Tout sélectionner');
    all.onclick = () => {
      if (selection.size === total) selection.clear();
      else for (const id of order()) selection.add(id);
      updateTileState();
    };
    const del = h('button', { class: 'danger', disabled: n === 0, title: 'Suppr' }, 'Supprimer');
    del.onclick = () => void removeSelected();
    selBar.append(add, all, h('span', { class: 'grow' }), h('span', { class: 'dim', style: 'font-size:12px' }, n ? `${n} sélectionnée${n > 1 ? 's' : ''}` : ''), del);
  };

  const removeSelected = async () => {
    const ids = order().filter((id) => selection.has(id));
    if (!ids.length) return;
    const used = ids.filter((id) => ctx.usage(id) > 0).length;
    const ok = await confirmDialog(
      `Supprimer ${ids.length} slide${ids.length > 1 ? 's' : ''} de la bibliothèque ?`,
      `Cette action est définitive.${used ? ` ${used} d'entre elles sont utilisées dans le plan : elles en seront retirées.` : ''}`,
      'Supprimer',
    );
    if (!ok) return;
    try {
      ctx.forget(ids);
      await library.remove(ids);
      for (const id of ids) selection.delete(id);
    } catch (e) {
      messages.push({ kind: 'error', text: (e as Error).message });
      renderMsgs();
    }
    void refreshStorage();
  };

  const onTileClick = (id: string, e: MouseEvent) => {
    const ids = order();
    const i = ids.indexOf(id);
    if (e.shiftKey && anchorIndex >= 0) {
      const [a, b] = anchorIndex < i ? [anchorIndex, i] : [i, anchorIndex];
      if (!(e.ctrlKey || e.metaKey)) selection.clear();
      for (let k = a; k <= b; k++) selection.add(ids[k]);
    } else if (e.ctrlKey || e.metaKey) {
      if (selection.has(id)) selection.delete(id);
      else selection.add(id);
      anchorIndex = i;
    } else {
      const only = selection.size === 1 && selection.has(id);
      selection.clear();
      if (!only) selection.add(id);
      anchorIndex = i;
    }
    updateTileState();
  };

  const makeTile = (id: string): HTMLElement => {
    const a = library.get(id);
    const name = a?.name ?? id;
    const t = h('div', { class: 'tile', draggable: 'true', title: `${name}\nDouble-clic : ajouter à la présentation\nGlisser vers le plan` },
      thumbImg(id),
      h('span', { class: 'check' }, '✓'),
      h('span', { class: 'badge hidden' }),
      h('div', { class: 'meta' }, h('div', { class: 'name' }, name), h('div', { class: 'dims' }, a ? `${a.width} × ${a.height}${a.source ? ` · ${a.source}` : ''}` : '')));
    t.addEventListener('click', (e) => onTileClick(id, e));
    t.addEventListener('dblclick', () => ctx.addToPlan([id]));
    t.addEventListener('dragstart', (e) => {
      if (!selection.has(id)) {
        selection.clear();
        selection.add(id);
        updateTileState();
      }
      const ids = order().filter((x) => selection.has(x));
      e.dataTransfer?.setData(DND_ASSETS, JSON.stringify(ids));
      e.dataTransfer?.setData('text/plain', ids.join(','));
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
    });
    return t;
  };

  const refresh = () => {
    const ids = order();
    const keep = new Set(ids);
    for (const [id, t] of tiles) {
      if (!keep.has(id)) {
        t.remove();
        tiles.delete(id);
        selection.delete(id);
      }
    }
    // Réutilise les tuiles existantes, insère les nouvelles à leur place.
    let prev: HTMLElement | null = null;
    for (const id of ids) {
      let t = tiles.get(id);
      if (!t) {
        t = makeTile(id);
        tiles.set(id, t);
      }
      const expectedNext: ChildNode | null = prev ? prev.nextSibling : grid.firstChild;
      if (expectedNext !== t) grid.insertBefore(t, expectedNext);
      prev = t;
    }
    const emptyEl = grid.querySelector('.empty');
    if (ids.length === 0 && !emptyEl) {
      grid.append(h('div', { class: 'empty', style: 'grid-column:1/-1' },
        h('strong', {}, 'Aucune slide pour l\'instant.'), h('br'),
        'Glisse ici des PNG, JPG, WebP ou PDF (une slide par page), un dossier entier, ou clique « Slides de démonstration ».', h('br'), h('br'),
        h('span', { class: 'dim' }, 'PowerPoint ? Fichier > Exporter > PDF (ou PNG), puis importe le résultat.')));
    } else if (ids.length && emptyEl) emptyEl.remove();
    updateTileState();
  };

  const refreshStorage = async () => {
    const e = await estimate();
    storage.textContent = e && e.quota ? `Stockage local : ${formatBytes(e.usage)} utilisés sur ${formatBytes(e.quota)} disponibles.` : '';
  };

  grid.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      for (const id of order()) selection.add(id);
      updateTileState();
    } else if (e.key === 'Delete') {
      e.preventDefault();
      void removeSelected();
    }
  });

  library.onChange(refresh);
  refresh();
  void refreshStorage();

  return {
    el,
    refresh: updateTileState,
    selectAll: () => {
      for (const id of order()) selection.add(id);
      updateTileState();
    },
    importFiles: doImport,
  };
}
