// Assemblage et coûts : réglages de la séquence (avant l'entrée dans le labyrinthe) et éditeur de la
// nomenclature (composants, quantités, prix, ordre d'apparition, pièces 3D associées).

import {
  PART_KEYS, PART_INFO, DETAIL_MAX, MAX_LINES, NAME_MAX, STEP_DUR_MAX, STEP_DUR_MIN,
  bomTotals, cents, defaultBomLines, formatMoney, lineQty, lineTotal, mazeCounts, needsDecimals, newLineId,
  type BomLine, type MazeCounts, type PartKey,
} from '../core/bom.ts';
import { projectStore } from '../storage/assets.ts';
import { confirmDialog, h, popover } from './library.ts';
import type { Derived } from './plan.ts';

function num(v: string): number {
  const n = Number(v.replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

function countsOf(derived: () => Derived): MazeCounts {
  const { plan } = derived();
  return plan.build?.counts ?? mazeCounts(plan.search.maze);
}

function summaryText(lines: readonly BomLine[], counts: MazeCounts, currency: string): string {
  const t = bomTotals(lines, counts);
  const dec = needsDecimals(lines, counts);
  return `${lines.length} composant${lines.length > 1 ? 's' : ''} · Micromouse ${formatMoney(t.robot, currency, dec)} · Labyrinthe ${formatMoney(t.maze, currency, dec)} · Total ${formatMoney(t.total, currency, dec)}`;
}

export function mountBuildSection(derived: () => Derived): { el: HTMLElement; refresh(): void } {
  const enabled = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const advance = h('select', {}, h('option', { value: 'auto' }, 'Automatique'), h('option', { value: 'manual' }, 'Au clic (suivant)')) as HTMLSelectElement;
  const stepDur = h('input', { type: 'number', min: STEP_DUR_MIN, max: STEP_DUR_MAX, step: 0.5 }) as HTMLInputElement;
  const currency = h('input', { type: 'text', maxlength: 8, style: 'width:88px' }) as HTMLInputElement;
  const note = h('input', { type: 'text', maxlength: 120, placeholder: 'ex. Prix TTC relevés en décembre 2026' }) as HTMLInputElement;
  const summary = h('div', { class: 'build-summary' });
  const edit = h('button', { class: 'primary' }, 'Composants et prix…');
  const el = h('details', { class: 'section', open: true },
    h('summary', {}, 'Assemblage et coûts (avant le labyrinthe)'),
    h('div', {},
      h('div', { class: 'checks', style: 'margin-bottom:8px' }, h('label', {}, enabled, 'Montrer la construction du robot et du labyrinthe, composant par composant, avec les prix')),
      h('div', { class: 'form' },
        h('label', {}, 'Avancement'), advance,
        h('label', {}, 'Durée par composant (s)'), stepDur,
        h('label', {}, 'Devise'), currency,
        h('label', { class: 'full' }, 'Mention sous le total'), h('div', { class: 'full' }, note)),
      summary,
      h('div', { style: 'display:flex;gap:6px;margin-top:8px;align-items:center' }, edit,
        h('span', { class: 'dim', style: 'font-size:11.5px' }, 'P : pause pendant la présentation'))));
  note.style.width = '100%';
  const set = (fn: Parameters<typeof projectStore.update>[0]) => projectStore.update(fn);
  enabled.onchange = () => set((p) => (p.build.enabled = enabled.checked));
  advance.onchange = () => set((p) => (p.build.advance = advance.value === 'manual' ? 'manual' : 'auto'));
  stepDur.addEventListener('change', () => {
    const v = num(stepDur.value);
    set((p) => (p.build.stepDur = Number.isFinite(v) ? Math.round(Math.min(STEP_DUR_MAX, Math.max(STEP_DUR_MIN, v)) * 2) / 2 : 3));
  });
  currency.addEventListener('change', () => set((p) => (p.build.currency = currency.value.trim().slice(0, 8) || 'DH')));
  note.addEventListener('change', () => set((p) => (p.build.note = note.value.trim().slice(0, 120))));
  edit.onclick = () => openBomEditor(derived);
  const refresh = () => {
    const b = projectStore.project.build;
    enabled.checked = b.enabled;
    advance.value = b.advance;
    if (document.activeElement !== stepDur) stepDur.value = String(b.stepDur);
    if (document.activeElement !== currency) currency.value = b.currency;
    if (document.activeElement !== note) note.value = b.note;
    for (const x of [advance, stepDur, currency, note, edit]) (x as HTMLInputElement).disabled = !b.enabled;
    stepDur.disabled = !b.enabled || b.advance === 'manual';
    summary.textContent = b.lines.length ? summaryText(b.lines, countsOf(derived), b.currency) : 'Aucun composant : ajoute-les dans « Composants et prix… ».';
  };
  return { el, refresh };
}

// ---------------------------------------------------------------------------
// Éditeur de la nomenclature (boîte modale)
// ---------------------------------------------------------------------------

function partsLabel(parts: readonly PartKey[]): string {
  if (parts.length === 0) return 'aucune';
  if (parts.length === 1) return PART_INFO[parts[0]].label;
  return `${parts.length} pièces`;
}

export function openBomEditor(derived: () => Derived): void {
  const counts = countsOf(derived);
  const tbody = h('tbody');
  const totals = h('div', { class: 'bom-totals' });
  const add = h('button', {}, '+ Ajouter un composant');
  const reset = h('button', { class: 'ghost' }, 'Rétablir la liste par défaut');
  const close = h('button', { class: 'primary' }, 'Fermer');
  const box = h('div', { class: 'dialog bom-dialog', role: 'dialog', 'aria-label': 'Composants et prix' },
    h('div', {},
      h('div', { class: 'bom-head' },
        h('div', {}, h('h3', {}, 'Composants et prix'),
          h('div', { class: 'muted', style: 'font-size:12.5px' }, 'L\'ordre de la liste est l\'ordre d\'apparition pendant l\'assemblage. Les pièces 3D cochées apparaissent avec la ligne. Les quantités « auto » sont comptées sur le labyrinthe généré.')),
        close),
      h('div', { class: 'bom-scroll' },
        h('table', { class: 'bom' },
          h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, 'Catégorie'), h('th', {}, 'Composant'), h('th', {}, 'Quantité'), h('th', {}, 'Prix unitaire'), h('th', {}, 'Total'), h('th', {}, 'Pièces 3D'), h('th', {}, ''))),
          tbody)),
      h('div', { class: 'bom-foot' }, add, reset, h('span', { style: 'flex:1' }), totals)));
  document.body.append(box);

  const lines = () => projectStore.project.build.lines;
  const cur = () => projectStore.project.build.currency;
  const set = (fn: Parameters<typeof projectStore.update>[0]) => projectStore.update(fn);
  const totalCells = new Map<string, HTMLElement>();
  const qtyInputs = new Map<string, HTMLInputElement>();

  const updateTotals = () => {
    const ls = lines();
    const dec = needsDecimals(ls, counts);
    for (const l of ls) {
      const c = totalCells.get(l.id);
      if (c) c.textContent = formatMoney(lineTotal(l, counts), cur(), dec);
      const q = qtyInputs.get(l.id);
      if (q && l.auto) q.value = String(lineQty(l, counts));
    }
    const t = bomTotals(ls, counts);
    totals.textContent = '';
    totals.append(
      h('span', {}, h('i', { class: 'dot r' }), 'Micromouse ', h('b', {}, formatMoney(t.robot, cur(), dec))),
      h('span', {}, h('i', { class: 'dot m' }), 'Labyrinthe ', h('b', {}, formatMoney(t.maze, cur(), dec))),
      h('span', {}, 'Total ', h('b', { class: 'big' }, formatMoney(t.total, cur(), dec))));
    add.disabled = ls.length >= MAX_LINES;
  };

  const edit = (id: string, fn: (l: BomLine) => void) => {
    set((p) => {
      const l = p.build.lines.find((x) => x.id === id);
      if (l) fn(l);
    });
    updateTotals();
  };

  const move = (i: number, d: number) => {
    set((p) => {
      const ls = p.build.lines;
      const j = i + d;
      if (j < 0 || j >= ls.length) return;
      [ls[i], ls[j]] = [ls[j], ls[i]];
    });
    render();
  };

  const partsPicker = (anchor: HTMLElement, id: string, refreshBtn: () => void) => {
    const l = lines().find((x) => x.id === id);
    if (!l) return;
    const used = new Map<PartKey, number>();
    lines().forEach((x, i) => {
      if (x.id === id) return;
      for (const k of x.parts) if (!used.has(k)) used.set(k, i + 1);
    });
    const group = (cat: 'robot' | 'maze', title: string) => {
      const g = h('div', { class: 'bom-parts' }, h('div', { class: 'dim', style: 'font-size:11px;margin:6px 0 2px;text-transform:uppercase;letter-spacing:.8px' }, title));
      for (const k of PART_KEYS) {
        if (PART_INFO[k].cat !== cat) continue;
        const cb = h('input', { type: 'checkbox' }) as HTMLInputElement;
        cb.checked = l.parts.includes(k);
        cb.onchange = () => {
          edit(id, (x) => {
            x.parts = cb.checked ? [...new Set([...x.parts, k])] : x.parts.filter((p) => p !== k);
          });
          refreshBtn();
        };
        const u = used.get(k);
        g.append(h('label', {}, cb, PART_INFO[k].label, u ? h('span', { class: 'dim', style: 'font-size:11px' }, ` (aussi ligne ${u})`) : ''));
      }
      return g;
    };
    popover(anchor, h('div', {}, h('h4', {}, 'Pièces 3D qui apparaissent avec cette ligne'),
      h('div', { class: 'dim', style: 'font-size:11.5px' }, 'Une pièce citée par plusieurs lignes apparaît à la première. Une pièce citée nulle part est présente dès le début.'),
      group('robot', 'Micromouse'), group('maze', 'Labyrinthe')));
  };

  const render = () => {
    tbody.textContent = '';
    totalCells.clear();
    qtyInputs.clear();
    const ls = lines();
    ls.forEach((l, i) => {
      const cat = h('select', {}, h('option', { value: 'robot' }, 'Micromouse'), h('option', { value: 'maze' }, 'Labyrinthe')) as HTMLSelectElement;
      cat.value = l.cat;
      cat.onchange = () => {
        edit(l.id, (x) => (x.cat = cat.value === 'maze' ? 'maze' : 'robot'));
        tr.classList.toggle('m', cat.value === 'maze');
      };
      const name = h('input', { type: 'text', maxlength: NAME_MAX, class: 'bom-name', placeholder: 'Nom du composant' }) as HTMLInputElement;
      name.value = l.name;
      name.addEventListener('change', () => edit(l.id, (x) => (x.name = name.value.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) || 'Composant')));
      const detail = h('input', { type: 'text', maxlength: DETAIL_MAX, class: 'bom-detail', placeholder: 'Précision (référence, caractéristique…)' }) as HTMLInputElement;
      detail.value = l.detail;
      detail.addEventListener('change', () => edit(l.id, (x) => (x.detail = detail.value.replace(/\s+/g, ' ').trim().slice(0, DETAIL_MAX))));
      const qty = h('input', { type: 'text', inputmode: 'decimal', class: 'bom-num' }) as HTMLInputElement;
      qty.value = String(lineQty(l, counts));
      qty.disabled = !!l.auto;
      qtyInputs.set(l.id, qty);
      qty.addEventListener('change', () => {
        const v = num(qty.value);
        edit(l.id, (x) => (x.qty = Number.isFinite(v) ? Math.round(Math.min(100000, Math.max(0, v)) * 100) / 100 : x.qty));
        qty.value = String(lines().find((x) => x.id === l.id)?.qty ?? '');
      });
      const auto = h('select', { class: 'bom-auto', title: 'Quantité saisie, ou comptée sur le labyrinthe' },
        h('option', { value: '' }, 'saisie'), h('option', { value: 'walls' }, `= murs (${counts.walls})`), h('option', { value: 'posts' }, `= poteaux (${counts.posts})`)) as HTMLSelectElement;
      auto.value = l.auto ?? '';
      auto.onchange = () => {
        edit(l.id, (x) => {
          x.auto = auto.value === 'walls' || auto.value === 'posts' ? auto.value : null;
          if (x.auto) x.qty = counts[x.auto];
        });
        qty.disabled = auto.value !== '';
        qty.value = String(lineQty(lines().find((x) => x.id === l.id) as BomLine, counts));
      };
      const unit = h('input', { type: 'text', inputmode: 'decimal', class: 'bom-num' }) as HTMLInputElement;
      unit.value = String(l.unit).replace('.', ',');
      unit.addEventListener('change', () => {
        const v = num(unit.value);
        edit(l.id, (x) => (x.unit = Number.isFinite(v) ? cents(Math.min(10_000_000, Math.max(0, v))) : x.unit));
        unit.value = String(lines().find((x) => x.id === l.id)?.unit ?? 0).replace('.', ',');
      });
      const total = h('td', { class: 'bom-total' });
      totalCells.set(l.id, total);
      const partsBtn = h('button', { class: 'bom-partsbtn', title: 'Pièces 3D animées' }) as HTMLButtonElement;
      const refreshParts = () => {
        const ln = lines().find((x) => x.id === l.id);
        partsBtn.textContent = partsLabel(ln?.parts ?? []);
        partsBtn.title = (ln?.parts ?? []).map((k) => PART_INFO[k].label).join(', ') || 'Aucune pièce 3D (ligne de coût seulement)';
      };
      refreshParts();
      partsBtn.onclick = () => partsPicker(partsBtn, l.id, refreshParts);
      const up = h('button', { class: 'ghost', title: 'Monter', disabled: i === 0 }, '↑');
      const down = h('button', { class: 'ghost', title: 'Descendre', disabled: i === ls.length - 1 }, '↓');
      const del = h('button', { class: 'ghost', title: 'Supprimer' }, '✕');
      up.onclick = () => move(i, -1);
      down.onclick = () => move(i, 1);
      del.onclick = () => {
        set((p) => (p.build.lines = p.build.lines.filter((x) => x.id !== l.id)));
        render();
      };
      const tr = h('tr', { class: l.cat === 'maze' ? 'm' : '' },
        h('td', { class: 'bom-idx' }, String(i + 1)),
        h('td', {}, cat),
        h('td', { class: 'bom-namecell' }, name, detail),
        h('td', {}, h('div', { class: 'bom-qty' }, qty, auto)),
        h('td', {}, h('div', { class: 'bom-unit' }, unit, h('span', { class: 'dim' }, cur()))),
        total,
        h('td', {}, partsBtn),
        h('td', { class: 'bom-acts' }, up, down, del));
      tbody.append(tr);
    });
    updateTotals();
  };

  add.onclick = () => {
    const id = newLineId();
    set((p) => {
      if (p.build.lines.length >= MAX_LINES) return;
      p.build.lines.push({ id, name: 'Nouveau composant', detail: '', cat: 'robot', qty: 1, auto: null, unit: 0, parts: [] });
    });
    render();
    const input = tbody.querySelector<HTMLInputElement>('tr:last-child .bom-name');
    input?.focus();
    input?.select();
  };
  reset.onclick = async () => {
    if (!(await confirmDialog('Rétablir la liste par défaut ?', 'Tes composants et tes prix seront remplacés par la liste d\'exemple (prix indicatifs).', 'Rétablir'))) return;
    set((p) => (p.build.lines = defaultBomLines()));
    render();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !document.querySelector('.pop')) {
      e.preventDefault();
      done();
    }
  };
  const done = () => {
    window.removeEventListener('keydown', onKey);
    box.remove();
  };
  close.onclick = done;
  box.addEventListener('mousedown', (e) => {
    if (e.target === box) done();
  });
  window.addEventListener('keydown', onKey);
  render();
  close.focus();
}
