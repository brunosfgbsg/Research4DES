/// <reference lib="webworker" />
// Corre as experiências e os estudos de cenários fora da thread da interface.
import { runExperiment, runTradExperiment, runKN, runOCBA, runSequential, runStudy, type ExperimentConfig, type IterationInfo, type Model, type Point, type ScenarioResult, type SequentialOptions, type StudyDef } from '../engine';

export type WorkerRequest =
  | { kind?: 'experiment'; model: Model; config: ExperimentConfig }
  | { kind: 'study'; model: Model; study: StudyDef; points: Point[] }
  | { kind: 'sequential'; model: Model; study: StudyDef; initial: ScenarioResult[]; options: SequentialOptions }
  | { kind: 'trad'; model: Model }
  | { kind: 'select'; model: Model; study: StudyDef; points: Point[]; method: 'KN' | 'OCBA'; delta: number; alpha: number; n0: number; budget: number };
export type WorkerResponse =
  | { type: 'progress'; done: number; total: number; info?: IterationInfo }
  | { type: 'done'; result: unknown }
  | { type: 'error'; message: string };

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const post = (m: WorkerResponse) => (self as unknown as Worker).postMessage(m);
  const progress = (done: number, total: number) => post({ type: 'progress', done, total });
  try {
    const d = e.data;
    const result =
      d.kind === 'trad'
        ? runTradExperiment(d.model, (s, S, r, R) => progress((s - 1) * R + r, S * R))
        : d.kind === 'study'
        ? runStudy(d.model, d.study, d.points, progress)
        : d.kind === 'sequential'
          ? runSequential(d.model, d.study, d.initial, d.options, (info, sc) =>
              post({ type: 'progress', done: sc.length, total: d.options.maxScenarios ?? 0, info }),
            )
          : d.kind === 'select'
            ? d.method === 'KN'
              ? runKN(d.model, d.study, d.points, { delta: d.delta, alpha: d.alpha, n0: d.n0 }, (alive, r) => progress(r, alive))
              : runOCBA(d.model, d.study, d.points, { n0: d.n0, budget: d.budget }, progress)
            : runExperiment(d.model, d.config, progress);
    post({ type: 'done', result });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
