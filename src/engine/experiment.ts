/**
 * Experiências: várias réplicas de um cenário, com resumo e intervalos de confiança.
 */
import type { Model, ObjectTypeDef } from './model';
import { runReplication, runReplicationWithSeries, type ReplicationResult } from './simulation';
import { summarize, type Summary } from './statistics';

export interface ExperimentConfig {
  length: number;
  warmup?: number;
  replications: number;
  seed?: number;
  params?: Record<string, number>;
  /** Nível de confiança dos intervalos (por omissão 0.95). */
  confidence?: number;
  library?: ObjectTypeDef[];
  /** Pontos das séries ao longo do tempo em cada réplica (0 ou ausente = sem séries). */
  seriesPoints?: number;
}

export interface ExperimentSeries {
  /** Amplitude de cada intervalo. */
  every: number;
  /** Nome → uma série por réplica. */
  values: Record<string, number[][]>;
}

export interface ExperimentResult {
  config: ExperimentConfig;
  replications: ReplicationResult[];
  summary: Record<string, Summary>;
  series?: ExperimentSeries;
  elapsedMs: number;
}

export function runExperiment(
  model: Model,
  config: ExperimentConfig,
  onProgress?: (done: number, total: number) => void,
): ExperimentResult {
  const t0 = Date.now();
  const reps: ReplicationResult[] = [];
  const every = config.seriesPoints && config.seriesPoints > 0 ? config.length / config.seriesPoints : 0;
  const series: ExperimentSeries | undefined = every ? { every, values: {} } : undefined;
  for (let r = 0; r < config.replications; r++) {
    const opts = {
      length: config.length,
      warmup: config.warmup,
      seed: config.seed,
      params: config.params,
      replication: r,
      library: config.library,
    };
    if (series) {
      const out = runReplicationWithSeries(model, { ...opts, seriesEvery: every });
      reps.push(out.result);
      for (const [name, v] of Object.entries(out.series.values)) {
        const list = (series.values[name] ??= Array.from({ length: r }, () => new Array(v.length).fill(0)));
        list.push(v);
      }
      for (const list of Object.values(series.values)) while (list.length < r + 1) list.push(new Array(list[0]?.length ?? 0).fill(0));
    } else reps.push(runReplication(model, opts));
    onProgress?.(r + 1, config.replications);
  }
  const keys = Object.keys(reps[0] ?? {});
  const summary: Record<string, Summary> = {};
  for (const k of keys) summary[k] = summarize(reps.map((x) => x[k]), config.confidence ?? 0.95);
  return { config, replications: reps, summary, series, elapsedMs: Date.now() - t0 };
}

/**
 * Média móvel de Welch sobre a média das réplicas: para i ≤ w usa uma janela
 * simétrica de 2i − 1 pontos; depois, 2w + 1 pontos. Devolve m − w valores.
 */
export function welchMovingAverage(y: number[], w: number): number[] {
  const m = y.length;
  const out: number[] = [];
  for (let i = 1; i <= m - w; i++) {
    const h = i <= w ? i - 1 : w;
    let s = 0;
    for (let j = i - h; j <= i + h; j++) s += y[j - 1];
    out.push(s / (2 * h + 1));
  }
  return out;
}

/** Média, ponto a ponto, de várias séries. */
export function meanSeries(list: number[][]): number[] {
  const n = Math.max(0, ...list.map((x) => x.length));
  return Array.from({ length: n }, (_, i) => list.reduce((s, x) => s + (x[i] ?? 0), 0) / (list.length || 1));
}
