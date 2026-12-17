import type { ExperimentConfig, ExperimentResult, Model } from '../engine';
import type { WorkerResponse } from './engineWorker';

/** Corre uma experiência num Web Worker. */
export function runInWorker(
  model: Model,
  config: ExperimentConfig,
  onProgress: (done: number, total: number) => void,
): Promise<ExperimentResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./engineWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress(m.done, m.total);
      else {
        worker.terminate();
        if (m.type === 'done') resolve(m.result);
        else reject(new Error(m.message));
      }
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message));
    };
    worker.postMessage({ model, config });
  });
}
