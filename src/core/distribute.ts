// Répartition des slides de contenu par arrêt — logique pure.

/**
 * Effectifs de K groupes contigus pour M éléments : ils diffèrent d'au plus 1 et les groupes
 * les plus gros sont répartis uniformément (type Bresenham).
 * Exemple : M = 25, K = 10 → [3,2,3,2,3,2,3,2,3,2].
 */
export function groupSizes(M: number, K: number): number[] {
  if (K <= 0 || M <= 0) return [];
  const base = Math.floor(M / K);
  const extra = M - base * K;
  const out = new Array<number>(K);
  for (let j = 0; j < K; j++) {
    const bigger = Math.floor(((j + 1) * extra) / K) - Math.floor((j * extra) / K);
    out[j] = base + bigger;
  }
  // Bresenham place les gros groupes en fin de période ; on inverse pour commencer par un gros.
  out.reverse();
  return out;
}

/** Découpe une liste ordonnée en groupes contigus selon des effectifs. */
export function splitBySizes<T>(items: readonly T[], sizes: readonly number[]): T[][] {
  const out: T[][] = [];
  let k = 0;
  for (const n of sizes) {
    out.push(items.slice(k, k + n));
    k += n;
  }
  return out;
}

export interface AutoStops {
  /** Nombre d'arrêts retenu. */
  K: number;
  /** false si le plafond de slides par arrêt ne peut pas être respecté avec la capacité disponible. */
  ok: boolean;
  /** true si K a été augmenté au-delà de maxStops pour respecter maxPerStop. */
  raised: boolean;
}

/** Nombre d'arrêts souhaité avant de connaître le labyrinthe (sert à la recherche de seed). */
export function wantedStops(M: number, maxStops: number, maxPerStop: number): number {
  if (M <= 0) return 0;
  const k = Math.max(1, Math.min(M, Math.max(1, maxStops)));
  const minForCap = Math.ceil(M / Math.max(1, maxPerStop));
  return Math.min(M, Math.max(k, minForCap));
}

/**
 * K = min(M, maxStops, C) avec K ≥ 1 si M ≥ 1 ; si ⌈M/K⌉ > maxPerStop, K augmente jusqu'à la capacité C.
 */
export function autoStopCount(M: number, maxStops: number, capacity: number, maxPerStop: number): AutoStops {
  if (M <= 0) return { K: 0, ok: true, raised: false };
  const cap = Math.max(0, capacity);
  if (cap === 0) return { K: 0, ok: false, raised: false };
  const per = Math.max(1, maxPerStop);
  let K = Math.max(1, Math.min(M, Math.max(1, maxStops), cap));
  let raised = false;
  if (Math.ceil(M / K) > per) {
    const need = Math.ceil(M / per);
    const k2 = Math.min(cap, M, need);
    raised = k2 > K;
    K = k2;
  }
  return { K, ok: Math.ceil(M / K) <= per, raised };
}

/** Groupes automatiques : les slides gardent leur ordre, découpées en K groupes équilibrés. */
export function autoGroups<T>(items: readonly T[], K: number): T[][] {
  return splitBySizes(items, groupSizes(items.length, K));
}
