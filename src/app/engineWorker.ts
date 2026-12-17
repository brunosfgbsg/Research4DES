/// <reference lib="webworker" />
// Corre as experiências fora da thread da interface, para a página não bloquear.
import { runExperiment, type ExperimentConfig, type Model } from '../engine';

export type WorkerRequest = { model: Model; config: ExperimentConfig };
export type WorkerResponse =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; result: ReturnType<typeof runExperiment> }
  | { type: 'error'; message: string };

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const post = (m: WorkerResponse) => (self as unknown as Worker).postMessage(m);
  try {
    const result = runExperiment(e.data.model, e.data.config, (done, total) => post({ type: 'progress', done, total }));
    post({ type: 'done', result });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
