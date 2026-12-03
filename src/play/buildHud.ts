// Interface de la séquence d'assemblage : fiche du composant courant (avec ligne de rappel vers la pièce 3D),
// « ticket » des coûts qui s'imprime au fil des ajouts, compteur du total qui défile, écran du total final.
// Aucune donnée en dur : tout vient de la nomenclature (modifiable dans la configuration).

import { h } from '../config/library.ts';
import { formatMoney, formatNumber, type BuildPlan } from '../core/bom.ts';

const COUNT_DUR = 1.1;

function easeOutCubic(x: number): number {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
}

/** Valeur affichée qui « défile » vers sa cible (compteur). */
class Counter {
  from = 0;
  to = 0;
  t = COUNT_DUR;
  shown = NaN;
  set(v: number, instant: boolean): void {
    if (instant) {
      this.from = this.to = v;
      this.t = COUNT_DUR;
      return;
    }
    this.from = this.value;
    this.to = v;
    this.t = 0;
  }
  get value(): number {
    return this.from + (this.to - this.from) * easeOutCubic(this.t / COUNT_DUR);
  }
  tick(dt: number): boolean {
    if (this.t >= COUNT_DUR) return false;
    this.t += dt;
    return true;
  }
}

function restart(el: HTMLElement, cls: string): void {
  el.classList.remove(cls);
  void el.offsetWidth; // relance l'animation CSS
  el.classList.add(cls);
}

export class BuildHud {
  readonly el: HTMLElement;
  private plan: BuildPlan;
  // fiche composant
  private card: HTMLElement;
  private cardCat: HTMLElement;
  private cardIdx: HTMLElement;
  private cardName: HTMLElement;
  private cardDetail: HTMLElement;
  private cardQty: HTMLElement;
  private cardPrice: HTMLElement;
  // ticket
  private ledger: HTMLElement;
  private rows: HTMLElement;
  private rowEls: HTMLElement[] = [];
  private subRobot: HTMLElement;
  private subMaze: HTMLElement;
  private barRobot: HTMLElement;
  private barMaze: HTMLElement;
  private totalEl: HTMLElement;
  private totalBox: HTMLElement;
  private delta: HTMLElement;
  // total final
  private final: HTMLElement;
  private finalTotal: HTMLElement;
  private finalSplit: HTMLElement;
  private finalRobot: HTMLElement;
  private finalMaze: HTMLElement;
  private finalBarR: HTMLElement;
  private finalBarM: HTMLElement;
  // progression et rappel
  private progress: HTMLElement;
  private progressBar: HTMLElement;
  private progressTimer: HTMLElement;
  private hint: HTMLElement;
  private svg: SVGSVGElement;
  private line: SVGPolylineElement;
  private dot: SVGCircleElement;
  private ring: SVGCircleElement;
  private cTotal = new Counter();
  private cRobot = new Counter();
  private cMaze = new Counter();
  private cFinal = new Counter();
  private step = -2;
  private opacity = -1;
  private leaderKey = '';
  private timerKey = '';

  constructor(root: HTMLElement, plan: BuildPlan) {
    this.plan = plan;
    const cur = plan.currency;
    // fiche
    this.cardCat = h('span', { class: 'bc-cat' });
    this.cardIdx = h('span', { class: 'bc-idx' });
    this.cardName = h('div', { class: 'bc-name' });
    this.cardDetail = h('div', { class: 'bc-detail' });
    this.cardQty = h('span', { class: 'bc-qty' });
    this.cardPrice = h('span', { class: 'bc-price' });
    this.card = h('div', { class: 'bc-card bp-glass' },
      h('div', { class: 'bc-top' }, this.cardCat, this.cardIdx),
      this.cardName, this.cardDetail,
      h('div', { class: 'bc-foot' }, this.cardQty, this.cardPrice));
    // ticket
    this.subRobot = h('b', {});
    this.subMaze = h('b', {});
    this.barRobot = h('i', { class: 'r' });
    this.barMaze = h('i', { class: 'm' });
    this.rows = h('div', { class: 'bl-rows' });
    this.totalEl = h('div', { class: 'bl-total-v' });
    this.delta = h('div', { class: 'bl-delta' });
    this.totalBox = h('div', { class: 'bl-total' }, h('span', {}, 'Total'), this.totalEl, this.delta);
    this.ledger = h('div', { class: 'bl-ledger bp-glass' },
      h('div', { class: 'bl-head' }, 'Coût du projet', h('small', {}, cur)),
      h('div', { class: 'bl-subs' },
        h('div', { class: 'bl-sub' }, h('span', { class: 'dot r' }), h('span', {}, 'Micromouse'), this.subRobot),
        h('div', { class: 'bl-sub' }, h('span', { class: 'dot m' }), h('span', {}, 'Labyrinthe'), this.subMaze),
        h('div', { class: 'bl-bar' }, this.barRobot, this.barMaze)),
      this.rows, this.totalBox);
    // total final
    this.finalTotal = h('div', { class: 'bf-total' });
    this.finalRobot = h('span', {});
    this.finalMaze = h('span', {});
    this.finalBarR = h('i', { class: 'r' });
    this.finalBarM = h('i', { class: 'm' });
    this.finalSplit = h('div', { class: 'bf-split' },
      h('div', { class: 'bf-bar' }, this.finalBarR, this.finalBarM),
      h('div', { class: 'bf-legend' },
        h('div', {}, h('span', { class: 'dot r' }), 'Micromouse ', this.finalRobot),
        h('div', {}, h('span', { class: 'dot m' }), 'Labyrinthe ', this.finalMaze)));
    this.final = h('div', { class: 'bf-final bp-glass' },
      h('div', { class: 'bf-kicker' }, 'Coût total du projet'),
      this.finalTotal, this.finalSplit,
      plan.note ? h('div', { class: 'bf-note' }, plan.note) : '',
      h('div', { class: 'bf-go' }, h('kbd', {}, '→'), ' mise sous tension du robot'));
    // progression
    this.progressBar = h('i', {});
    this.progressTimer = h('b', {});
    this.progress = h('div', { class: 'bp-progress' }, this.progressBar, this.progressTimer);
    this.hint = h('div', { class: 'bp-hint' });
    // ligne de rappel
    const NS = 'http://www.w3.org/2000/svg';
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('class', 'bp-leader');
    this.line = document.createElementNS(NS, 'polyline');
    this.dot = document.createElementNS(NS, 'circle');
    this.ring = document.createElementNS(NS, 'circle');
    this.dot.setAttribute('r', '4');
    this.ring.setAttribute('r', '13');
    this.ring.setAttribute('class', 'ring');
    this.svg.append(this.line, this.ring, this.dot);
    const scope = plan.hasRobot && plan.hasMaze ? 'Micromouse et labyrinthe' : plan.hasMaze ? 'Labyrinthe' : 'Micromouse';
    const title = h('div', { class: 'bp-title' }, h('small', {}, 'Assemblage en direct'), h('b', {}, `${scope} · coût en ${cur || 'devise'}`));
    this.el = h('div', { class: 'build-hud hidden' }, this.svg, this.progress, title, this.card, this.ledger, this.final, this.hint);
    root.append(this.el);
    this.updateTotals(true);
  }

  get n(): number {
    return this.plan.steps.length;
  }

  setOpacity(a: number): void {
    const v = Math.round(a * 100) / 100;
    if (v === this.opacity) return;
    this.opacity = v;
    this.el.classList.toggle('hidden', v <= 0);
    this.el.style.opacity = String(v);
  }

  /** Étape affichée : 0..n-1 composant, n = total final. instant = sans animation (saut, retour arrière). */
  setStep(step: number, instant: boolean): void {
    if (step === this.step) return;
    const prev = this.step;
    this.step = step;
    const n = this.n;
    const plan = this.plan;
    const cur = plan.currency;
    const dec = plan.decimals;
    const isFinal = step >= n;
    this.el.classList.toggle('final', isFinal);
    if (!isFinal) {
      const s = plan.steps[step];
      const l = s.line;
      this.cardCat.textContent = l.cat === 'maze' ? 'Labyrinthe' : 'Micromouse';
      this.cardCat.className = `bc-cat ${l.cat === 'maze' ? 'm' : 'r'}`;
      this.cardIdx.textContent = `Composant ${step + 1} / ${n}`;
      this.cardName.textContent = l.name;
      this.cardDetail.textContent = l.detail;
      this.cardDetail.classList.toggle('hidden', !l.detail);
      const qtyTxt = s.qty === 1 ? `1 × ${formatMoney(l.unit, cur, dec)}` : `${formatNumber(s.qty, s.qty % 1 !== 0)} × ${formatMoney(l.unit, cur, dec || l.unit % 1 !== 0)}`;
      this.cardQty.textContent = l.auto ? `${qtyTxt} · quantité calculée` : qtyTxt;
      this.cardPrice.textContent = formatMoney(s.total, cur, dec);
      if (!instant) restart(this.card, 'enter');
    }
    // lignes du ticket (composants déjà ajoutés)
    const want = Math.min(step + 1, n);
    while (this.rowEls.length > want) (this.rowEls.pop() as HTMLElement).remove();
    for (let i = this.rowEls.length; i < want; i++) {
      const s = plan.steps[i];
      const row = h('div', { class: `bl-row ${s.line.cat === 'maze' ? 'm' : 'r'}` },
        h('span', { class: 'n' }, s.line.name), h('span', { class: 'v' }, formatMoney(s.total, cur, dec)));
      if (!instant && i === want - 1 && prev === step - 1) row.classList.add('enter');
      this.rows.append(row);
      this.rowEls.push(row);
    }
    this.rows.scrollTop = this.rows.scrollHeight;
    this.updateTotals(instant || prev !== step - 1);
    // badge « + prix » à chaque ajout
    if (!isFinal && !instant && prev === step - 1) {
      this.delta.textContent = `+ ${formatMoney(plan.steps[step].total, cur, dec)}`;
      restart(this.delta, 'go');
      restart(this.totalBox, 'pulse');
    }
    if (isFinal) {
      const t = plan.totals;
      // le grand total défile depuis zéro
      this.cFinal.set(0, true);
      this.cFinal.set(t.total, instant);
      this.finalRobot.textContent = formatMoney(t.robot, cur, dec);
      this.finalMaze.textContent = formatMoney(t.maze, cur, dec);
      const pr = t.total > 0 ? (t.robot / t.total) * 100 : 50;
      this.finalBarR.style.width = `${pr.toFixed(2)}%`;
      this.finalBarM.style.width = `${(100 - pr).toFixed(2)}%`;
      this.finalSplit.classList.toggle('hidden', !(plan.hasRobot && plan.hasMaze));
      if (!instant) restart(this.final, 'enter');
    }
    if (instant || prev !== step - 1) {
      // saut : pas d'animation résiduelle d'un ajout précédent
      this.delta.classList.remove('go');
      this.totalBox.classList.remove('pulse');
    }
    this.hint.textContent = isFinal ? '' : plan.autoDur > 0 ? 'Avance automatique · P : pause · → : suivant' : '→ : composant suivant · ← : précédent';
    this.leaderKey = '';
    this.paint();
  }

  private updateTotals(instant: boolean): void {
    const plan = this.plan;
    const step = this.step;
    const done = step >= this.n;
    const s = step >= 0 && !done ? plan.steps[step] : null;
    const robot = done ? plan.totals.robot : s ? s.cumRobot : 0;
    const maze = done ? plan.totals.maze : s ? s.cumMaze : 0;
    this.cTotal.set(robot + maze, instant);
    this.cRobot.set(robot, instant);
    this.cMaze.set(maze, instant);
    const max = Math.max(1e-6, plan.totals.total);
    this.barRobot.style.width = `${((robot / max) * 100).toFixed(2)}%`;
    this.barMaze.style.width = `${((maze / max) * 100).toFixed(2)}%`;
    this.paint();
  }

  private paint(): void {
    const plan = this.plan;
    const cur = plan.currency;
    const dec = plan.decimals;
    const t = formatMoney(this.cTotal.value, cur, dec);
    if (this.totalEl.textContent !== t) this.totalEl.textContent = t;
    const r = formatMoney(this.cRobot.value, cur, dec);
    if (this.subRobot.textContent !== r) this.subRobot.textContent = r;
    const m = formatMoney(this.cMaze.value, cur, dec);
    if (this.subMaze.textContent !== m) this.subMaze.textContent = m;
    const f = formatMoney(this.cFinal.value, cur, dec);
    if (this.finalTotal.textContent !== f) this.finalTotal.textContent = f;
  }

  /** Compteurs qui défilent ; pause de l'avancement automatique. */
  update(dt: number, paused: boolean): void {
    let changed = false;
    for (const c of [this.cTotal, this.cRobot, this.cMaze, this.cFinal]) changed = c.tick(dt) || changed;
    if (changed) this.paint();
    const n = this.n;
    const k = Math.min(this.step, n);
    // barre : part des composants déjà posés
    const frac = n > 0 ? Math.min(1, (Math.max(0, k) + 1) / n) : 1;
    const w = `${(frac * 100).toFixed(1)}%`;
    if (this.progressBar.style.width !== w) this.progressBar.style.width = w;
    const key = this.plan.autoDur > 0 && k < n ? (paused ? 'Pause (P)' : '') : '';
    if (key !== this.timerKey) {
      this.timerKey = key;
      this.progressTimer.textContent = key;
      this.progress.classList.toggle('paused', paused && this.plan.autoDur > 0 && k < n);
    }
  }

  /**
   * Ligne de rappel entre la fiche et la pièce (coordonnées écran CSS). visible = false : masquée.
   */
  setLeader(x: number, y: number, visible: boolean): void {
    const on = visible && this.step >= 0 && this.step < this.n;
    const key = on ? `${Math.round(x)},${Math.round(y)}` : '-';
    if (key === this.leaderKey) return;
    this.leaderKey = key;
    this.svg.classList.toggle('off', !on);
    if (!on) return;
    const r = this.card.getBoundingClientRect();
    const host = this.el.getBoundingClientRect();
    const ax = r.left - host.left + Math.min(56, r.width * 0.2);
    const ay = r.top - host.top;
    const ex = ax;
    const ey = Math.min(ay - 18, y);
    this.line.setAttribute('points', `${ax.toFixed(1)},${ay.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)} ${x.toFixed(1)},${y.toFixed(1)}`);
    this.dot.setAttribute('cx', x.toFixed(1));
    this.dot.setAttribute('cy', y.toFixed(1));
    this.ring.setAttribute('cx', x.toFixed(1));
    this.ring.setAttribute('cy', y.toFixed(1));
  }

  dispose(): void {
    this.el.remove();
  }
}
