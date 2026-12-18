/**
 * Ciclo sequencial: ajusta o kriging estocástico aos cenários já simulados, calcula a
 * melhoria esperada (multiplicada pela probabilidade de cumprir as restrições), simula
 * o lote seguinte e repete, até a melhoria esperada ficar pequena ou acabar o orçamento.
 */
import { expectedImprovement, fitKriging, krigingWith, type KrigingFit } from './kriging';
import type { Model } from './model';
import { RandomStream, seedState } from './rng';
import { bestIndex, simulateScenario, type Point, type ScenarioResult, type StudyDef, type StudyResult } from './scenarios';
import { normalCdf } from './statistics';

export interface SequentialOptions {
  /** Cenários novos por iteração. */
  batch?: number;
  /** Número máximo de cenários (incluindo o desenho inicial). */
  maxScenarios?: number;
  /** Pára quando a maior melhoria esperada < tol × |melhor objetivo| em duas iterações seguidas. */
  tolerance?: number;
  /** Pontos candidatos avaliados em cada iteração. */
  candidates?: number;
}

export interface FitParams {
  tau2: number;
  theta: number[];
}

export interface IterationInfo {
  iteration: number;
  scenarios: number;
  maxEI: number;
  /** Melhor objetivo previsto entre os cenários simulados (no sentido do estudo). */
  best: number;
  bestPoint: Point;
  added: Point[];
}

export interface SequentialResult extends StudyResult {
  iterations: IterationInfo[];
  stopReason: string;
  /** Hiperparâmetros do último ajuste do objetivo (para desenhar a superfície). */
  fit?: FitParams;
}

/** Entradas escaladas para [0,1]. */
export function scalePoint(s: StudyDef, p: Point): number[] {
  return s.factors.map((f) => (p[f.param] - f.min) / (f.max - f.min));
}

function unscale(s: StudyDef, u: number[]): Point {
  const p: Point = {};
  s.factors.forEach((f, j) => {
    let v = f.min + u[j] * (f.max - f.min);
    if (f.integer) v = Math.round(v);
    p[f.param] = Math.min(f.max, Math.max(f.min, v));
  });
  return p;
}

const keyOf = (s: StudyDef, p: Point) => s.factors.map((f) => p[f.param]).join('|');

/** Dados para o kriging do objetivo (no sentido de minimizar) ou de uma estatística. */
export function krigingData(s: StudyDef, scenarios: ScenarioResult[], stat?: string): { X: number[][]; y: number[]; noise: number[] } {
  const sign = s.objective.sense === 'min' ? 1 : -1;
  const X = scenarios.map((sc) => scalePoint(s, sc.point));
  const sums = scenarios.map((sc) => (stat ? sc.stats[stat] : sc.summary));
  const y = sums.map((m) => (stat ? m.mean : sign * m.mean));
  const spread = Math.max(1e-12, ...y.map((v) => Math.abs(v)));
  const noise = sums.map((m) => Math.max((m.std * m.std) / Math.max(1, m.n), 1e-10 * spread * spread));
  return { X, y, noise };
}

/** Kriging do objetivo com hiperparâmetros dados. */
export function objectiveSurface(s: StudyDef, scenarios: ScenarioResult[], fit: FitParams): KrigingFit {
  const d = krigingData(s, scenarios);
  return krigingWith(d.X, d.y, d.noise, fit.tau2, fit.theta);
}

/** Candidatos: todas as combinações (se forem poucas e inteiras) ou pontos aleatórios. */
function candidates(s: StudyDef, n: number, rng: RandomStream): Point[] {
  const allInt = s.factors.every((f) => f.integer);
  const size = s.factors.reduce((p, f) => p * (Math.floor(f.max) - Math.ceil(f.min) + 1), 1);
  if (allInt && size <= 20000) {
    const out: Point[] = [{}];
    for (const f of s.factors) {
      const next: Point[] = [];
      for (const p of out) for (let v = Math.ceil(f.min); v <= Math.floor(f.max); v++) next.push({ ...p, [f.param]: v });
      out.splice(0, out.length, ...next);
    }
    return out;
  }
  return Array.from({ length: n }, () => unscale(s, s.factors.map(() => rng.next())));
}

/** Escolhe os próximos cenários pela melhoria esperada. */
export function proposeNext(
  s: StudyDef,
  scenarios: ScenarioResult[],
  opts: SequentialOptions,
  rng: RandomStream,
): { points: Point[]; maxEI: number; fmin: number; bestPoint: Point; fit: FitParams } {
  const d = krigingData(s, scenarios);
  const obj = fitKriging(d.X, d.y, d.noise);
  const cons = (s.constraints ?? []).map((c) => {
    const cd = krigingData(s, scenarios, c.stat);
    return { c, k: fitKriging(cd.X, cd.y, cd.noise) };
  });
  // melhor atual: menor previsão entre os cenários simulados admissíveis
  let fmin = Infinity;
  let bestPoint = scenarios[0].point;
  scenarios.forEach((sc, i) => {
    if (!sc.feasible && scenarios.some((x) => x.feasible)) return;
    const m = obj.predict(d.X[i]).mean;
    if (m < fmin) {
      fmin = m;
      bestPoint = sc.point;
    }
  });
  const done = new Set(scenarios.map((sc) => keyOf(s, sc.point)));
  const seen = new Set<string>();
  const scored = candidates(s, opts.candidates ?? 2000, rng)
    .filter((p) => {
      const k = keyOf(s, p);
      if (done.has(k) || seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((p) => {
      const u = scalePoint(s, p);
      const pr = obj.predict(u);
      let ei = expectedImprovement(pr.mean, Math.sqrt(pr.mse), fmin);
      for (const { c, k } of cons) {
        const q = k.predict(u);
        const sd = Math.sqrt(q.mse) || 1e-12;
        ei *= c.op === '<=' ? normalCdf((c.value - q.mean) / sd) : normalCdf((q.mean - c.value) / sd);
      }
      return { p, u, ei };
    })
    .sort((a, b) => b.ei - a.ei);
  const chosen: typeof scored = [];
  for (const c of scored) {
    if (chosen.length >= (opts.batch ?? 1)) break;
    if (chosen.some((x) => Math.hypot(...x.u.map((v, j) => v - c.u[j])) < 0.05)) continue;
    chosen.push(c);
  }
  return { points: chosen.map((c) => c.p), maxEI: scored[0]?.ei ?? 0, fmin, bestPoint, fit: { tau2: obj.tau2, theta: obj.theta } };
}

/** Ciclo sequencial completo a partir dos cenários já simulados. */
export function runSequential(
  model: Model,
  s: StudyDef,
  initial: ScenarioResult[],
  opts: SequentialOptions = {},
  onIteration?: (info: IterationInfo, scenarios: ScenarioResult[]) => void,
): SequentialResult {
  const t0 = Date.now();
  const scenarios = [...initial];
  const iterations: IterationInfo[] = [];
  const rng = RandomStream.create(seedState((s.seed ?? 1) + 7919), 1, 0);
  const max = opts.maxScenarios ?? initial.length + 10 * Math.max(1, s.factors.length);
  const tol = opts.tolerance ?? 0.001;
  let low = 0;
  const sign = s.objective.sense === 'min' ? 1 : -1;
  let stopReason = '';
  let fit: FitParams | undefined;
  for (let it = 1; ; it++) {
    if (scenarios.length >= max) {
      stopReason = `Chegou ao máximo de ${max} cenários.`;
      break;
    }
    const prop = proposeNext(s, scenarios, { ...opts, batch: Math.min(opts.batch ?? 1, max - scenarios.length) }, rng);
    fit = prop.fit;
    const info: IterationInfo = { iteration: it, scenarios: scenarios.length, maxEI: prop.maxEI, best: sign * prop.fmin, bestPoint: prop.bestPoint, added: prop.points };
    if (!prop.points.length) {
      iterations.push(info);
      stopReason = 'Já não há cenários novos por simular.';
      break;
    }
    if (prop.maxEI < tol * Math.max(Math.abs(prop.fmin), 1e-9)) {
      if (++low >= 2) {
        info.added = [];
        iterations.push(info);
        stopReason = `A melhoria esperada ficou abaixo de ${tol * 100}% do melhor objetivo em duas iterações seguidas.`;
        break;
      }
    } else low = 0;
    for (const p of prop.points) scenarios.push(simulateScenario(model, s, p));
    iterations.push(info);
    onIteration?.(info, scenarios);
  }
  return { scenarios, best: bestIndex(s, scenarios), elapsedMs: Date.now() - t0, iterations, stopReason, fit };
}
