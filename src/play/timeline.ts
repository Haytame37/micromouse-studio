// Timeline : bandeau auto-masqué, miniatures groupées par arrêt (crochet + couleur du tronçon),
// slide courante surlignée, clic = saut direct, Maj+clic = trajet animé.

import { h, thumbImg } from '../config/library.ts';
import { legColor, type PresentationPlan } from '../core/project.ts';
import { formatMoney } from '../core/bom.ts';

export class Timeline {
  readonly el: HTMLElement;
  private hot: HTMLElement;
  private scroll: HTMLElement;
  private items: HTMLElement[] = [];
  private pinned = false;
  private hover = false;
  private current = -1;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;

  private buildItem: HTMLElement | null = null;

  constructor(container: HTMLElement, plan: PresentationPlan, onJump: (slide: number, animated: boolean) => void, onBuild?: () => void) {
    this.scroll = h('div', { class: 'tl-scroll' });
    this.el = h('div', { class: 'timeline', role: 'navigation', 'aria-label': 'Timeline des slides' }, this.scroll,
      h('div', { class: 'tl-help' }, 'Clic : saut direct · Maj+clic : trajet animé · T : épingler · chiffres + Entrée : aller à la slide'));
    this.hot = h('div', { class: 'timeline-hot' });
    container.append(this.hot, this.el);

    const group = (title: string, color: string, indices: number[]) => {
      const items = h('div', { class: 'tl-items' });
      for (const i of indices) {
        const s = plan.slides[i];
        const it = h('div', { class: 'tl-item', title: `${i + 1}. ${s.ref.label}${s.ref.note ? `\n📝 ${s.ref.note}` : ''}` },
          thumbImg(s.ref.assetId, ''), h('span', { class: 'n' }, String(i + 1)), h('div', { class: 't' }, s.ref.label || '—'));
        it.addEventListener('click', (e) => {
          e.stopPropagation();
          onJump(i, e.shiftKey);
        });
        this.items[i] = it;
        items.append(it);
      }
      const br = h('div', { class: 'bracket' });
      br.style.borderColor = color;
      const name = h('div', { class: 'gname' }, title);
      name.style.color = color;
      this.scroll.append(h('div', { class: 'tl-group' }, name, br, items));
    };
    const cover = plan.slides.find((s) => s.role === 'cover');
    if (cover) group('Garde', '#9aa6b4', [cover.index]);
    if (plan.build && onBuild) {
      // séquence d'assemblage et coûts
      const b = plan.build;
      const it = h('div', { class: 'tl-item tl-build', title: `Assemblage et coûts : ${b.steps.length} composants` },
        h('div', { class: 'tl-build-face' }, h('b', {}, formatMoney(b.totals.total, b.currency, b.decimals)), h('small', {}, `${b.steps.length} composants`)),
        h('div', { class: 't' }, 'Assemblage · coûts'));
      it.addEventListener('click', (e) => {
        e.stopPropagation();
        onBuild();
      });
      this.buildItem = it;
      const name = h('div', { class: 'gname' }, 'Assemblage');
      name.style.color = '#5fe6ff';
      const br = h('div', { class: 'bracket' });
      br.style.borderColor = '#5fe6ff';
      this.scroll.append(h('div', { class: 'tl-group' }, name, br, h('div', { class: 'tl-items' }, it)));
    }
    plan.stops.forEach((st, k) => group(`Arrêt ${k + 1}`, legColor(k), st.slides));
    const closing = plan.slides.find((s) => s.role === 'closing');
    if (closing) group('Centre', '#79dd6f', [closing.index]);

    for (const el of [this.el, this.hot]) {
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      el.addEventListener('click', (e) => e.stopPropagation());
    }
    this.hot.addEventListener('mouseenter', () => {
      this.hover = true;
      this.sync();
    });
    this.el.addEventListener('mouseenter', () => {
      this.hover = true;
      if (this.hideTimer) clearTimeout(this.hideTimer);
      this.sync();
    });
    this.el.addEventListener('mouseleave', () => {
      if (this.hideTimer) clearTimeout(this.hideTimer);
      this.hideTimer = setTimeout(() => {
        this.hover = false;
        this.sync();
      }, 350);
    });
    this.el.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        this.scroll.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    }, { passive: false });
  }

  private sync(): void {
    this.el.classList.toggle('open', this.pinned || this.hover);
  }

  get open(): boolean {
    return this.pinned || this.hover;
  }

  toggle(): boolean {
    this.pinned = !this.pinned;
    if (!this.pinned) this.hover = false;
    this.sync();
    return this.pinned;
  }

  /** i = indice de slide ; -2 = séquence d'assemblage. */
  setCurrent(i: number): void {
    this.buildItem?.classList.toggle('current', i === -2);
    if (i === this.current) return;
    this.items[this.current]?.classList.remove('current');
    this.current = i;
    const it = this.items[i];
    if (it) {
      it.classList.add('current');
      const r = it.getBoundingClientRect();
      const sr = this.scroll.getBoundingClientRect();
      if (r.left < sr.left + 40 || r.right > sr.right - 40) this.scroll.scrollLeft += r.left - sr.left - sr.width / 2 + r.width / 2;
    }
  }

  dispose(): void {
    this.el.remove();
    this.hot.remove();
  }
}
