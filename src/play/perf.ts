// Mesures (FPS moyen, 1 % low, draw calls, triangles, mémoire textures, temps JS) et qualité adaptative :
// dégradation dans l'ordre bloom → ombres douces → décals et normal maps → résolution ; remontée inverse.
// Hystérésis + sondage (un écran 60 Hz plafonne à 16,7 ms : on tente une remontée et on recule si ça décroche).

import type { Quality } from '../core/project.ts';

export interface QualityLevel {
  bloom: boolean;
  softShadows: boolean;
  details: boolean;
  /** facteur de résolution relatif au plafond min(DPR, 2) */
  res: number;
  shadowSize: number;
}


export class FrameStats {
  private times = new Float32Array(240);
  private js = new Float32Array(240);
  private n = 0;
  private head = 0;
  private sorted = new Float32Array(240);

  push(frameMs: number, jsMs: number): void {
    this.times[this.head] = frameMs;
    this.js[this.head] = jsMs;
    this.head = (this.head + 1) % this.times.length;
    if (this.n < this.times.length) this.n++;
  }

  reset(): void {
    this.n = 0;
    this.head = 0;
  }

  /** Moyenne des k dernières frames (ms). */
  avg(k = 60): number {
    const m = Math.min(k, this.n);
    if (m === 0) return 16.7;
    let s = 0;
    for (let i = 1; i <= m; i++) s += this.times[(this.head - i + this.times.length) % this.times.length];
    return s / m;
  }

  avgJs(k = 60): number {
    const m = Math.min(k, this.n);
    if (m === 0) return 0;
    let s = 0;
    for (let i = 1; i <= m; i++) s += this.js[(this.head - i + this.js.length) % this.js.length];
    return s / m;
  }

  /** FPS « 1 % low » : FPS correspondant au 99e centile des temps de frame. */
  low1(): number {
    if (this.n < 10) return 0;
    for (let i = 0; i < this.n; i++) this.sorted[i] = this.times[i];
    const view = this.sorted.subarray(0, this.n);
    view.sort();
    const p = view[Math.min(this.n - 1, Math.floor(this.n * 0.99))];
    return 1000 / Math.max(1, p);
  }

  get count(): number {
    return this.n;
  }
}

/** Contrôleur de qualité. */
export class QualityController {
  mode: Quality = 'auto';
  level: QualityLevel = { bloom: true, softShadows: true, details: true, res: 1, shadowSize: 2048 };
  /** 0 = maximum ; 1 = sans bloom ; 2 = ombres dures ; 3 = sans détails ; puis résolution */
  step = 0;
  private bad = 0;
  private good = 0;
  private cooldown = 0;
  private probeLock = 0;
  private lastChangeUp = false;
  onChange: (() => void) | null = null;
  /** facteur de résolution minimal (= 0,6 / plafond de pixelRatio : pixelRatio effectif ≥ 0,6) */
  resMin = 0.6;

  setMode(m: Quality): void {
    this.mode = m;
    if (m === 'high') this.apply(0);
    else if (m === 'low') {
      this.step = 3;
      this.level = { bloom: false, softShadows: false, details: false, res: 0.75, shadowSize: 1024 };
      this.onChange?.();
    } else this.apply(0);
    this.bad = this.good = 0;
    this.cooldown = 1.5;
  }

  /** Applique un palier (0..3 = fonctionnalités, ≥ 3 : résolution décroissante). */
  apply(step: number): void {
    this.step = Math.max(0, step);
    const s = this.step;
    const res = s <= 3 ? 1 : Math.max(this.resMin, Math.pow(0.86, s - 3));
    this.level = { bloom: s < 1, softShadows: s < 2, details: s < 3, res, shadowSize: s < 2 ? 2048 : 1024 };
    this.onChange?.();
  }

  get maxStep(): number {
    return 3 + Math.ceil(Math.log(Math.min(0.999, this.resMin)) / Math.log(0.86));
  }

  /** Appelé ~2 fois par seconde avec le temps de frame moyen (ms). */
  evaluate(dtSec: number, avgMs: number, refreshMs: number): void {
    if (this.mode !== 'auto') return;
    this.cooldown -= dtSec;
    this.probeLock -= dtSec;
    if (this.cooldown > 0) return;
    const budget = Math.max(refreshMs, 16.7) * 1.15;
    if (avgMs > budget) {
      this.good = 0;
      this.bad++;
      if (this.bad >= 3 && this.step < this.maxStep) {
        if (this.lastChangeUp) this.probeLock = 20; // la remontée a échoué : on attend avant de retenter
        this.apply(this.step + 1);
        this.lastChangeUp = false;
        this.bad = 0;
        this.cooldown = 1.2;
      }
    } else {
      this.bad = 0;
      this.good++;
      if (this.good >= 8 && this.step > 0 && this.probeLock <= 0) {
        this.apply(this.step - 1);
        this.lastChangeUp = true;
        this.good = 0;
        this.cooldown = 1.5;
      }
    }
  }

  label(): string {
    const l = this.level;
    if (this.step === 0) return 'max';
    const parts: string[] = [];
    if (!l.bloom) parts.push('sans bloom');
    if (!l.softShadows) parts.push('ombres dures');
    if (!l.details) parts.push('sans détails');
    if (l.res < 1) parts.push(`rés. ${Math.round(l.res * 100)} %`);
    return parts.join(', ');
  }
}
