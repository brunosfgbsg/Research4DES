/**
 * Experiências: várias réplicas de um cenário, com resumo e intervalos de confiança.
 */
import type { Model, ObjectTypeDef } from './model';
import { runReplication, type ReplicationResult } from './simulation';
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
}

export interface ExperimentResult {
  config: ExperimentConfig;
  replications: ReplicationResult[];
  summary: Record<string, Summary>;
  elapsedMs: number;
}

export function runExperiment(
  model: Model,
  config: ExperimentConfig,
  onProgress?: (done: number, total: number) => void,
): ExperimentResult {
  const t0 = Date.now();
  const reps: ReplicationResult[] = [];
  for (let r = 0; r < config.replications; r++) {
    reps.push(
      runReplication(model, {
        length: config.length,
        warmup: config.warmup,
        seed: config.seed,
        params: config.params,
        replication: r,
        library: config.library,
      }),
    );
    onProgress?.(r + 1, config.replications);
  }
  const keys = Object.keys(reps[0] ?? {});
  const summary: Record<string, Summary> = {};
  for (const k of keys) summary[k] = summarize(reps.map((x) => x[k]), config.confidence ?? 0.95);
  return { config, replications: reps, summary, elapsedMs: Date.now() - t0 };
}
