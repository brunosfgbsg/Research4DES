/**
 * Escolha do melhor cenário entre finalistas com ruído (ranking and selection).
 *  - KN (Kim e Nelson, 2001): totalmente sequencial, zona de indiferença δ e probabilidade
 *    de seleção correta ≥ 1 − α; usa as variâncias das diferenças, por isso tira partido
 *    dos números aleatórios comuns.
 *  - OCBA (Chen et al., 2000): reparte um orçamento de réplicas pelos cenários mais renhidos.
 * As réplicas usam substreams novos (a partir de FIRST_REP), independentes das usadas para
 * escolher os finalistas, para não reaproveitar os mesmos dados.
 */
import type { Model } from './model';
import { objectiveValue, type Point, type ScenarioResult, type StudyDef } from './scenarios';
import { runReplication } from './simulation';
import { normalCdf } from './statistics';

export const FIRST_REP = 10000;

export interface SelectionSystem {
  point: Point;
  /** Réplicas feitas. */
  n: number;
  mean: number;
  std: number;
  /** KN: réplica em que foi eliminado. */
  eliminatedAt?: number;
}

export interface SelectionResult {
  method: 'KN' | 'OCBA';
  systems: SelectionSystem[];
  best: number;
  totalReplications: number;
  /** OCBA: probabilidade aproximada de seleção correta (limite de Bonferroni). */
  pcs?: number;
  elapsedMs: number;
}

/** Objetivo de uma réplica (no sentido de minimizar). */
function sampler(model: Model, s: StudyDef) {
  const base: Record<string, number> = {};
  for (const [k, p] of Object.entries(model.parameters ?? {})) base[k] = p.default;
  const sign = s.objective.sense === 'min' ? 1 : -1;
  return (point: Point, r: number) => {
    const rep = runReplication(model, { length: s.length ?? 10000, warmup: s.warmup ?? 0, seed: s.seed ?? 1, params: point, replication: FIRST_REP + r });
    return sign * objectiveValue(s.objective.terms, rep, { ...base, ...point });
  };
}

const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
const variance = (x: number[]) => {
  const m = mean(x);
  return x.length > 1 ? x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1) : 0;
};

/** Constante h² do KN para k sistemas, n0 réplicas iniciais e nível α. */
export function knH2(k: number, n0: number, alpha: number): number {
  const eta = 0.5 * ((2 * alpha) / (k - 1)) ** (-2 / (n0 - 1)) - 0.5;
  return 2 * eta * (n0 - 1);
}

export function runKN(
  model: Model,
  s: StudyDef,
  points: Point[],
  opts: { delta: number; alpha?: number; n0?: number; maxReps?: number },
  onProgress?: (survivors: number, r: number) => void,
): SelectionResult {
  const t0 = Date.now();
  const k = points.length;
  const sample = sampler(model, s);
  const sign = s.objective.sense === 'min' ? 1 : -1;
  const n0 = Math.max(2, opts.n0 ?? 10);
  const alpha = opts.alpha ?? 0.05;
  const maxReps = opts.maxReps ?? 1000;
  const X = points.map(() => [] as number[]);
  const elim: (number | undefined)[] = new Array(k).fill(undefined);
  if (k === 1) {
    for (let r = 0; r < n0; r++) X[0].push(sample(points[0], r));
  } else {
    for (let r = 0; r < n0; r++) points.forEach((p, i) => X[i].push(sample(p, r)));
    const h2 = knH2(k, n0, alpha);
    const S2 = points.map((_, i) => points.map((__, l) => (i === l ? 0 : variance(X[i].map((v, j) => v - X[l][j])))));
    let alive = points.map((_, i) => i);
    let r = n0;
    for (;;) {
      const means = X.map((x) => mean(x));
      const next = alive.filter((i) =>
        !alive.some((l) => {
          if (l === i) return false;
          const W = Math.max(0, (opts.delta / (2 * r)) * ((h2 * S2[i][l]) / (opts.delta * opts.delta) - r));
          return means[i] > means[l] + W; // minimização
        }),
      );
      for (const i of alive) if (!next.includes(i)) elim[i] = r;
      alive = next;
      onProgress?.(alive.length, r);
      if (alive.length <= 1 || r >= maxReps) break;
      for (const i of alive) X[i].push(sample(points[i], r));
      r++;
    }
  }
  const systems = points.map((p, i) => ({ point: p, n: X[i].length, mean: sign * mean(X[i]), std: Math.sqrt(variance(X[i])), eliminatedAt: elim[i] }));
  const alive = systems.map((sy, i) => ({ sy, i })).filter((x) => x.sy.eliminatedAt === undefined);
  const best = (alive.length ? alive : systems.map((sy, i) => ({ sy, i }))).reduce((b, x) => (sign * x.sy.mean < sign * b.sy.mean ? x : b)).i;
  return { method: 'KN', systems, best, totalReplications: X.reduce((a, x) => a + x.length, 0), elapsedMs: Date.now() - t0 };
}

/** Repartição OCBA de um total de réplicas, dadas as médias e desvios (minimização). */
export function ocbaAllocation(means: number[], stds: number[], total: number): number[] {
  const k = means.length;
  const b = means.indexOf(Math.min(...means));
  const sd = stds.map((x) => Math.max(x, 1e-9));
  const w = new Array<number>(k).fill(0);
  // ratios relativos a um sistema de referência ≠ b
  const ref = b === 0 ? 1 : 0;
  const d = (i: number) => Math.max(Math.abs(means[i] - means[b]), 1e-9);
  for (let i = 0; i < k; i++) if (i !== b) w[i] = (sd[i] / d(i)) ** 2 / ((sd[ref] / d(ref)) ** 2);
  w[b] = sd[b] * Math.sqrt(w.reduce((a, wi, i) => (i === b ? a : a + (wi * wi) / (sd[i] * sd[i])), 0));
  const sum = w.reduce((a, x) => a + x, 0);
  return w.map((x) => (x / sum) * total);
}

export function runOCBA(
  model: Model,
  s: StudyDef,
  points: Point[],
  opts: { n0?: number; budget: number; increment?: number },
  onProgress?: (used: number, budget: number) => void,
): SelectionResult {
  const t0 = Date.now();
  const k = points.length;
  const sample = sampler(model, s);
  const sign = s.objective.sense === 'min' ? 1 : -1;
  const n0 = Math.max(2, opts.n0 ?? 10);
  const inc = Math.max(1, opts.increment ?? k * 2);
  const X = points.map(() => [] as number[]);
  for (let r = 0; r < n0; r++) points.forEach((p, i) => X[i].push(sample(p, r)));
  let used = k * n0;
  onProgress?.(used, opts.budget);
  while (used < opts.budget && k > 1) {
    const add = Math.min(inc, opts.budget - used);
    const target = ocbaAllocation(X.map(mean), X.map((x) => Math.sqrt(variance(x))), used + add);
    // dá as réplicas a quem está mais abaixo do alvo
    const deficit = X.map((x, i) => ({ i, d: target[i] - x.length })).sort((a, b) => b.d - a.d);
    let given = 0;
    for (const { i, d } of deficit) {
      const n = Math.min(Math.max(0, Math.round(d)), add - given);
      for (let j = 0; j < n; j++) X[i].push(sample(points[i], X[i].length));
      given += n;
    }
    if (given === 0) {
      X[deficit[0].i].push(sample(points[deficit[0].i], X[deficit[0].i].length));
      given = 1;
    }
    used += given;
    onProgress?.(used, opts.budget);
  }
  const m = X.map(mean);
  const v = X.map(variance);
  const b = m.indexOf(Math.min(...m));
  let pcs = 1;
  for (let i = 0; i < k; i++) if (i !== b) pcs -= normalCdf(-(m[i] - m[b]) / Math.sqrt(v[i] / X[i].length + v[b] / X[b].length || 1e-12));
  const systems = points.map((p, i) => ({ point: p, n: X[i].length, mean: sign * m[i], std: Math.sqrt(v[i]) }));
  return { method: 'OCBA', systems, best: b, totalReplications: used, pcs: Math.max(0, pcs), elapsedMs: Date.now() - t0 };
}

/**
 * Pré-seleção dos finalistas entre os cenários já simulados: ficam os admissíveis cujo intervalo
 * de confiança se sobrepõe ao do melhor (os outros são claramente piores), até `max`, por ordem.
 */
export function pickFinalists(s: StudyDef, scenarios: ScenarioResult[], max = 5): number[] {
  const sign = s.objective.sense === 'min' ? 1 : -1;
  const ok = scenarios.map((_, i) => i).filter((i) => scenarios[i].feasible);
  if (!ok.length) return [];
  ok.sort((a, b) => sign * (scenarios[a].summary.mean - scenarios[b].summary.mean));
  const b = scenarios[ok[0]].summary;
  const seen = new Set<string>();
  const out: number[] = [];
  for (const i of ok) {
    const sc = scenarios[i].summary;
    const key = JSON.stringify(scenarios[i].point);
    if (seen.has(key)) continue;
    seen.add(key);
    const gap = sign * (sc.mean - b.mean);
    if (out.length && gap > (sc.halfWidth || 0) + (b.halfWidth || 0)) break;
    out.push(i);
    if (out.length >= max) break;
  }
  if (out.length === 1 && ok.length > 1) {
    const k0 = JSON.stringify(scenarios[out[0]].point);
    const second = ok.find((i) => JSON.stringify(scenarios[i].point) !== k0);
    if (second !== undefined) out.push(second);
  }
  return out;
}
