/// <reference lib="webworker" />
// Corre as experiências e os estudos de cenários fora da thread da interface.
import { runExperiment, runSequential, runStudy, type ExperimentConfig, type IterationInfo, type Model, type Point, type ScenarioResult, type SequentialOptions, type StudyDef } from '../engine';

export type WorkerRequest =
  | { kind?: 'experiment'; model: Model; config: ExperimentConfig }
  | { kind: 'study'; model: Model; study: StudyDef; points: Point[] }
  | { kind: 'sequential'; model: Model; study: StudyDef; initial: ScenarioResult[]; options: SequentialOptions };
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
      d.kind === 'study'
        ? runStudy(d.model, d.study, d.points, progress)
        : d.kind === 'sequential'
          ? runSequential(d.model, d.study, d.initial, d.options, (info, sc) =>
              post({ type: 'progress', done: sc.length, total: d.options.maxScenarios ?? 0, info }),
            )
          : runExperiment(d.model, d.config, progress);
    post({ type: 'done', result });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
