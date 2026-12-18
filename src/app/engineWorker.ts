/// <reference lib="webworker" />
// Corre as experiências e os estudos de cenários fora da thread da interface.
import { runExperiment, runStudy, type ExperimentConfig, type Model, type Point, type StudyDef } from '../engine';

export type WorkerRequest =
  | { kind?: 'experiment'; model: Model; config: ExperimentConfig }
  | { kind: 'study'; model: Model; study: StudyDef; points: Point[] };
export type WorkerResponse =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; result: unknown }
  | { type: 'error'; message: string };

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const post = (m: WorkerResponse) => (self as unknown as Worker).postMessage(m);
  const progress = (done: number, total: number) => post({ type: 'progress', done, total });
  try {
    const d = e.data;
    const result = d.kind === 'study' ? runStudy(d.model, d.study, d.points, progress) : runExperiment(d.model, d.config, progress);
    post({ type: 'done', result });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
