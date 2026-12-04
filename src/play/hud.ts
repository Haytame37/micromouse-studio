// Interface de présentation (DOM) : couverture 2D, fondus, écran noir, HUD, saisie de numéro,
// menu pause, marqueurs de la vue d'ensemble, vignette de clôture, messages.

import { h } from '../config/library.ts';
import { library } from '../storage/assets.ts';
import type { Fit, PresentationPlan, Quality, SlideAnim } from '../core/project.ts';
import type { RevealBlock } from '../core/reveal.ts';

function hash2(x: number, y: number): number {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/** Rectangle affiché d'une image (ratio a) dans une boîte W × H selon l'ajustement. */
function fitRect(a: number, W: number, H: number, fit: Fit): { x: number; y: number; w: number; h: number } {
  const contain = fit === 'contain';
  const wide = a > W / H;
  const w = contain === wide ? W : H * a;
  const h = contain === wide ? W / a : H;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

/**
 * Images HD des slides pour l'affichage plein écran (URL d'objets), fenêtre glissante :
 * seules les slides précédente / courante / suivante restent en mémoire. La miniature sert en attendant.
 */
export class SlideImages {
  private hd = new Map<number, string>();
  private loading = new Set<number>();
  private alive = new Set<number>();
  private plan: PresentationPlan;
  onReady: (() => void) | null = null;

  constructor(plan: PresentationPlan) {
    this.plan = plan;
  }

  /** URL HD si prête, sinon miniature (si disponible), sinon null. */
  get(i: number): string | null {
    if (i < 0 || i >= this.plan.slides.length) return null;
    const u = this.hd.get(i);
    if (u) return u;
    const id = this.plan.slides[i].ref.assetId;
    if (!this.loading.has(i)) {
      this.loading.add(i);
      void library.blob(id).then((b) => {
        this.loading.delete(i);
        if (!b || !this.alive.has(i)) return;
        this.hd.set(i, URL.createObjectURL(b));
        this.onReady?.();
      });
      void library.thumbUrl(id).then(() => this.onReady?.());
    }
    return library.thumbUrlSync(id);
  }

  keep(set: ReadonlySet<number>): void {
    this.alive.clear();
    for (const i of set) this.alive.add(i);
    for (const [i, u] of this.hd) {
      if (!set.has(i)) {
        URL.revokeObjectURL(u);
        this.hd.delete(i);
      }
    }
  }

  dispose(): void {
    this.keep(new Set());
  }
}

export interface HudCallbacks {
  openMenu(): void;
  resume(): void;
  exit(): void;
  fullscreen(): void;
  cycleQuality(): void;
  gotoStop(stop: number): void;
  gotoClosing(): void;
  simulation(): void;
  teamApp(): void;
}

export class Hud {
  readonly root: HTMLElement;
  readonly coverLayer: HTMLElement;
  private coverImg: HTMLImageElement;
  private fadeLayer: HTMLElement;
  private blackLayer: HTMLElement;
  private hud: HTMLElement;
  private hudRight: HTMLElement;
  private big: HTMLElement;
  private small: HTMLElement;
  private label: HTMLElement;
  private stateChip: HTMLElement;
  private digits: HTMLElement;
  private toastEl: HTMLElement;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private menu: HTMLElement;
  private qualityBtn: HTMLButtonElement;
  readonly perf: HTMLElement;
  readonly markers: HTMLElement;
  private markerEls: HTMLElement[] = [];
  private vignette: HTMLElement;
  private vignetteImg: HTMLImageElement;
  private loading: HTMLElement;
  private full: HTMLElement;
  private fullBg: HTMLElement;
  private fullA: HTMLImageElement;
  private fullB: HTMLImageElement;
  private fullPills: HTMLElement;
  private fullMasks: HTMLElement;
  private fullBand: HTMLElement;
  private maskEls: HTMLElement[] = [];
  private maskKey = '';
  private clipKey = '';
  private fullOn = false;
  private fullKey = '';
  private pillsKey = '';
  private pillsTimer: ReturnType<typeof setTimeout> | null = null;
  hudVisible = true;
  private lastText = '';

  private cb: HudCallbacks;

  constructor(container: HTMLElement, cb: HudCallbacks) {
    this.cb = cb;
    this.root = container;
    this.coverImg = h('img', { alt: '' });
    this.coverLayer = h('div', { class: 'cover-layer hidden' }, this.coverImg);
    this.fadeLayer = h('div', { class: 'fade-layer' });
    this.blackLayer = h('div', { class: 'black-layer' });
    this.big = h('div', { class: 'big' });
    this.small = h('div', { class: 'small' });
    this.label = h('div', { class: 'lbl' });
    this.hud = h('div', { class: 'hud' }, this.big, this.small, this.label);
    this.stateChip = h('span', { class: 'state' });
    const menuBtn = h('button', { title: 'Menu (Échap)' }, '☰');
    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cb.openMenu();
    });
    menuBtn.dataset.role = 'menu';
    this.hudRight = h('div', { class: 'hud-right' }, this.stateChip, menuBtn);
    this.digits = h('div', { class: 'digits hidden' });
    this.toastEl = h('div', { class: 'toast', style: 'opacity:0' });
    this.qualityBtn = h('button', {}) as HTMLButtonElement;
    const resume = h('button', {}, h('span', {}, 'Reprendre'), h('kbd', {}, 'Échap'));
    const exit = h('button', {}, h('span', {}, 'Retour à la configuration'), h('kbd', {}, 'état conservé'));
    const fs = h('button', {}, h('span', {}, 'Plein écran'), h('kbd', {}, 'F'));
    const simBtn = h('button', {}, h('span', {}, 'Simulation des algorithmes'), h('kbd', {}, 'S'));
    simBtn.onclick = () => this.cb.simulation();
    const teamBtn = h('button', {}, h('span', {}, 'Application de simulation de l\u2019équipe'), h('kbd', {}, 'M'));
    teamBtn.onclick = () => this.cb.teamApp();
    resume.onclick = () => this.cb.resume();
    exit.onclick = () => this.cb.exit();
    fs.onclick = () => this.cb.fullscreen();
    this.qualityBtn.onclick = () => this.cb.cycleQuality();
    this.menu = h('div', { class: 'menu hidden' }, h('div', {}, h('h3', {}, 'Pause'), resume, simBtn, teamBtn, exit, fs, this.qualityBtn,
      h('div', { class: 'dim', style: 'font-size:11.5px;margin-top:6px' }, 'Clic sur la scène = suivant (touche C pour désactiver) · T timeline · D mesures')));
    this.menu.addEventListener('mousedown', (e) => e.stopPropagation());
    this.perf = h('div', { class: 'perf hidden' });
    this.markers = h('div', { class: 'markers hidden' });
    this.vignetteImg = h('img', { alt: '' });
    this.vignette = h('div', { class: 'vignette-closing hidden', title: 'Slide de clôture' }, this.vignetteImg, h('div', {}, 'Clôture'));
    this.vignette.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cb.gotoClosing();
    });
    this.loading = h('div', { class: 'loading' }, h('div', {}, h('div', { class: 'spin' }), h('div', {}, 'Préparation du labyrinthe…')));
    this.fullBg = h('div', { class: 'sf-bg' });
    this.fullA = h('img', { class: 'sf-img', alt: '', draggable: 'false' });
    this.fullB = h('img', { class: 'sf-img', alt: '', draggable: 'false' });
    this.fullPills = h('div', { class: 'sf-pills hidden' });
    this.fullMasks = h('div', { class: 'sf-masks' });
    this.fullBand = h('div', { class: 'sf-band hidden' });
    this.full = h('div', { class: 'slide-full hidden' }, this.fullBg, this.fullA, this.fullB, this.fullMasks, this.fullBand);
    container.append(this.full, this.fullPills);
    container.append(this.coverLayer, this.markers, this.vignette, this.hud, this.hudRight, this.digits, this.toastEl, this.perf, this.fadeLayer, this.menu, this.blackLayer, this.loading);
    for (const el of [this.hud, this.hudRight, this.markers, this.vignette, this.menu, this.perf, this.digits]) {
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      el.addEventListener('click', (e) => e.stopPropagation());
    }
  }

  /**
   * Slide plein écran : la boîte (taille de l'écran) est mise à l'échelle s et translatée (tx, ty) pour partir
   * exactement de la slide projetée sur le mur, puis s'étendre à tout l'écran.
   */
  setFull(visible: boolean, tx = 0, ty = 0, s = 1, bg = 1): void {
    if (!visible) {
      if (this.fullOn) {
        this.full.classList.add('hidden');
        this.fullOn = false;
        this.fullKey = '';
        this.setFullMasks(null, 0, 'contain', 1, 0, 0);
      }
      return;
    }
    if (!this.fullOn) {
      this.full.classList.remove('hidden');
      this.fullOn = true;
    }
    const key = `${Math.round(tx)},${Math.round(ty)},${Math.round(s * 1000)},${Math.round(bg * 100)}`;
    if (key === this.fullKey) return;
    this.fullKey = key;
    this.full.style.transform = s === 1 && tx === 0 && ty === 0 ? '' : `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(${s.toFixed(4)})`;
    this.fullBg.style.opacity = bg.toFixed(2);
  }

  /**
   * Images A (précédente) et B (courante) ; mix = progression de la transition vers B, selon l'animation
   * de B : fondu, balayage laser, ouverture en cercle (zoom) ou tuiles. W × H = taille de l'écran.
   */
  setFullImages(urlA: string | null, urlB: string | null, mix: number, fitA: Fit, fitB: Fit, imgAlpha: number, anim: SlideAnim = 'fade', W = 0, H = 0): void {
    if (urlA && this.fullA.getAttribute('src') !== urlA) this.fullA.src = urlA;
    if (urlB && this.fullB.getAttribute('src') !== urlB) this.fullB.src = urlB;
    this.fullA.style.objectFit = fitA;
    this.fullB.style.objectFit = fitB;
    const m = Math.round(mix * 1000) / 1000;
    const done = m >= 1 || anim === 'none';
    this.fullA.style.opacity = String((done ? 0 : 1) * imgAlpha);
    let clip = '';
    let tf = '';
    let opB = done ? 1 : m;
    let band = -1;
    if (!done && anim !== 'fade') {
      opB = 1;
      if (anim === 'projector') {
        const e = m * 1.15 - 0.05;
        clip = `inset(0 ${Math.max(0, (1 - e) * 100).toFixed(2)}% 0 0)`;
        band = e;
      } else if (anim === 'zoom') {
        clip = `circle(${(m * 74).toFixed(2)}% at 50% 50%)`;
        tf = `scale(${(1.05 - 0.05 * m).toFixed(4)})`;
      } else if (anim === 'tiles' && W > 0 && H > 0) {
        const gx = 12;
        const gy = Math.max(3, Math.round((12 * H) / W));
        const tw = W / gx;
        const th = H / gy;
        let d = '';
        for (let y = 0; y < gy; y++) {
          for (let x = 0; x < gx; x++) {
            const delay = (x / gx + 1 - (gy - y) / gy) * 0.21 + hash2(x, y) * 0.18;
            let k = Math.min(1, Math.max(0, (m - delay) / 0.4));
            k = 1 - (1 - k) ** 3;
            if (k <= 0) continue;
            const w2 = (tw * k) / 2;
            const h2 = (th * k) / 2;
            const cx = (x + 0.5) * tw;
            const cy = (y + 0.5) * th;
            d += `M${(cx - w2).toFixed(1)} ${(cy - h2).toFixed(1)}h${(2 * w2).toFixed(1)}v${(2 * h2).toFixed(1)}h${(-2 * w2).toFixed(1)}Z`;
          }
        }
        clip = d ? `path('${d}')` : 'inset(50%)';
      }
    }
    this.fullB.style.opacity = String(opB * imgAlpha);
    // les masques de blocs appartiennent à la slide entrante : même découpe, même échelle
    this.fullMasks.style.opacity = String(opB * imgAlpha);
    if (clip !== this.clipKey) {
      this.clipKey = clip;
      this.fullB.style.clipPath = clip;
      this.fullMasks.style.clipPath = clip;
    }
    this.fullB.style.transform = tf;
    this.fullMasks.style.transform = tf;
    this.fullBand.classList.toggle('hidden', band < 0 || band > 1);
    if (band >= 0 && band <= 1) this.fullBand.style.left = `${(band * 100).toFixed(2)}%`;
  }

  /**
   * Masques de révélation bloc par bloc sur l'image plein écran (blocs non révélés = couleur du fond).
   * step = nombre de blocs révélés (flottant, animé) ; aspect = ratio de l'image ; W × H = taille de l'écran.
   */
  setFullMasks(blocks: readonly RevealBlock[] | null, step: number, fit: Fit, aspect: number, W: number, H: number, fillUrls: readonly string[] | null = null): void {
    const n = blocks && step < blocks.length ? blocks.length : 0;
    const key = n ? `${blocks?.length}|${step.toFixed(3)}|${fit}|${aspect.toFixed(3)}|${W}x${H}|${blocks?.[0]?.y0}` : '';
    if (key === this.maskKey) return;
    this.maskKey = key;
    while (this.maskEls.length > n) (this.maskEls.pop() as HTMLElement).remove();
    if (!n || !blocks) return;
    while (this.maskEls.length < n) {
      const el = h('div', { class: 'sf-mask' });
      this.fullMasks.append(el);
      this.maskEls.push(el);
    }
    const r = fitRect(aspect, W, H, fit);
    for (let i = 0; i < n; i++) {
      const b = blocks[i];
      const el = this.maskEls[i];
      const f = Math.min(1, Math.max(0, step - i));
      el.style.display = f >= 1 ? 'none' : '';
      if (f >= 1) continue;
      el.style.left = `${(r.x + b.x0 * r.w).toFixed(1)}px`;
      el.style.top = `${(r.y + b.y0 * r.h).toFixed(1)}px`;
      el.style.width = `${((b.x1 - b.x0) * r.w).toFixed(1)}px`;
      el.style.height = `${((b.y1 - b.y0) * r.h).toFixed(1)}px`;
      const b2 = b.bg2 ?? b.bg;
      const fill = fillUrls?.[i];
      const bg = fill ? `url("${fill}") 0 0 / 100% 100% no-repeat` : `linear-gradient(180deg, rgb(${b.bg[0]},${b.bg[1]},${b.bg[2]}) 25%, rgb(${b2[0]},${b2[1]},${b2[2]}) 75%)`;
      if (f <= 0) {
        el.style.background = bg;
        el.style.maskImage = '';
      } else {
        // front de balayage doux avec une fine lueur ; le masque efface la partie déjà révélée
        const e = (f * 1.25 - 0.12) * 100;
        el.style.background = `linear-gradient(90deg, transparent ${(e - 1.6).toFixed(2)}%, rgba(150,225,255,.6) ${(e - 0.3).toFixed(2)}%, transparent ${(e + 0.8).toFixed(2)}%), ${bg}`;
        el.style.maskImage = `linear-gradient(90deg, transparent ${(e - 12).toFixed(2)}%, #000 ${e.toFixed(2)}%)`;
      }
    }
  }

  /** Pastilles « 2/3 » en plein écran (texte vide = masquées). */
  setFullPills(sub: number, count: number, visible: boolean): void {
    const key = visible && count > 1 ? `${sub}/${count}` : '';
    if (key === this.pillsKey) return;
    this.pillsKey = key;
    this.fullPills.classList.toggle('hidden', !key);
    if (this.pillsTimer) clearTimeout(this.pillsTimer);
    this.fullPills.style.opacity = '1';
    if (!key) return;
    this.pillsTimer = setTimeout(() => (this.fullPills.style.opacity = '0'), 2500);
    this.fullPills.textContent = '';
    for (let i = 0; i < Math.min(count, 12); i++) this.fullPills.append(h('i', { class: i === sub ? 'on' : '' }));
    this.fullPills.append(h('b', {}, `${sub + 1}/${count}`));
  }

  setLoading(on: boolean, text?: string): void {
    this.loading.classList.toggle('hidden', !on);
    if (text) (this.loading.querySelector('div > div:last-child') as HTMLElement).textContent = text;
  }

  async setCover(assetId: string | null): Promise<void> {
    if (!assetId) {
      this.coverImg.removeAttribute('src');
      return;
    }
    const blob = await library.blob(assetId);
    if (this.coverImg.src.startsWith('blob:')) URL.revokeObjectURL(this.coverImg.src);
    if (blob) this.coverImg.src = URL.createObjectURL(blob);
  }

  /** Couverture : visible, échelle et opacité (cinématique). */
  private coverKey = -1;
  private fadeVal = -1;
  private hudVal = -1;

  setCoverState(visible: boolean, scale = 1, opacity = 1): void {
    const key = visible ? Math.round(scale * 1000) * 2000 + Math.round(opacity * 1000) : -2;
    if (key === this.coverKey) return;
    this.coverKey = key;
    this.coverLayer.classList.toggle('hidden', !visible);
    if (visible) {
      this.coverLayer.style.transform = scale === 1 ? '' : `scale(${scale.toFixed(4)})`;
      this.coverLayer.style.opacity = opacity.toFixed(3);
    }
  }

  setFade(a: number): void {
    const v = Math.round(a * 500);
    if (v === this.fadeVal) return;
    this.fadeVal = v;
    this.fadeLayer.style.opacity = (v / 500).toFixed(3);
  }

  toggleBlack(): boolean {
    const on = !this.blackLayer.classList.contains('on');
    this.blackLayer.classList.toggle('on', on);
    return on;
  }

  get black(): boolean {
    return this.blackLayer.classList.contains('on');
  }

  setHudOpacity(a: number): void {
    const v = Math.round((this.hudVisible ? a : 0) * 100);
    if (v === this.hudVal) return;
    this.hudVal = v;
    this.hud.style.opacity = String(v / 100);
    this.hudRight.style.opacity = String(v / 100);
  }

  setInfo(big: string, total: string, small: string, label: string, state: string): void {
    const key = `${big}|${total}|${small}|${label}|${state}`;
    if (key === this.lastText) return;
    this.lastText = key;
    this.big.textContent = '';
    this.big.append(big, h('span', {}, ` / ${total}`));
    this.small.textContent = small;
    this.label.textContent = label;
    this.stateChip.textContent = state;
  }

  setDigits(buf: string, total: number): void {
    if (!buf) {
      this.digits.classList.add('hidden');
      return;
    }
    this.digits.classList.remove('hidden');
    this.digits.textContent = '';
    this.digits.append(buf, h('small', {}, `Entrée : aller à la slide (1 à ${total})`));
  }

  toast(text: string, ms = 1600): void {
    this.toastEl.textContent = text;
    this.toastEl.style.opacity = '1';
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (this.toastEl.style.opacity = '0'), ms);
  }

  setMenu(open: boolean, quality: Quality, tier: string): void {
    this.menu.classList.toggle('hidden', !open);
    const names: Record<Quality, string> = { auto: 'Auto', high: 'Haute', low: 'Basse' };
    this.qualityBtn.textContent = '';
    this.qualityBtn.append(h('span', {}, `Qualité : ${names[quality]}${quality === 'auto' ? ` (${tier})` : ''}`), h('kbd', {}, 'Q'));
    if (open) (this.menu.querySelector('button') as HTMLButtonElement).focus();
  }

  get menuOpen(): boolean {
    return !this.menu.classList.contains('hidden');
  }

  buildMarkers(colors: string[]): void {
    this.markers.textContent = '';
    this.markerEls = colors.map((c, k) => {
      const m = h('div', { class: 'marker', title: `Arrêt ${k + 1}` }, String(k + 1));
      m.style.background = c;
      m.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cb.gotoStop(k);
      });
      this.markers.append(m);
      return m;
    });
  }

  showMarkers(on: boolean): void {
    this.markers.classList.toggle('hidden', !on);
  }

  placeMarker(k: number, x: number, y: number, visible: boolean): void {
    const m = this.markerEls[k];
    if (!m) return;
    m.style.display = visible ? '' : 'none';
    m.style.left = `${x.toFixed(1)}px`;
    m.style.top = `${y.toFixed(1)}px`;
  }

  async setVignette(assetId: string | null): Promise<void> {
    if (!assetId) return;
    const u = await library.thumbUrl(assetId);
    if (u) this.vignetteImg.src = u;
  }

  showVignette(on: boolean): void {
    this.vignette.classList.toggle('hidden', !on);
  }

  fatal(title: string, text: string): void {
    this.root.append(h('div', { class: 'fatal' }, h('div', {}, h('h2', {}, title), h('p', {}, text),
      h('p', { class: 'muted' }, 'Essaie Chrome ou Edge récents, active l\'accélération matérielle (Paramètres > Système), puis recharge la page.'))));
  }
}
