import type { ExperimentConfig, ExperimentResult, IterationInfo, Model, Point, ScenarioResult, SequentialOptions, SelectionResult, SequentialResult, StudyDef, StudyResult, TradResults } from '../engine';
import type { WorkerRequest, WorkerResponse } from './engineWorker';

function inWorker<T>(req: WorkerRequest, onProgress: (done: number, total: number, info?: IterationInfo) => void): { promise: Promise<T>; cancel: () => void } {
  const worker = new Worker(new URL('./engineWorker.ts', import.meta.url), { type: 'module' });
  let rejectFn: (e: Error) => void = () => {};
  const promise = new Promise<T>((resolve, reject) => {
    rejectFn = reject;
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress(m.done, m.total, m.info);
      else {
        worker.terminate();
        if (m.type === 'done') resolve(m.result as T);
        else reject(new Error(m.message));
      }
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message));
    };
    worker.postMessage(req);
  });
  return {
    promise,
    cancel: () => {
      worker.terminate();
      rejectFn(new Error('Interrompido.'));
    },
  };
}

/** Corre uma experiência num Web Worker. */
export function runInWorker(model: Model, config: ExperimentConfig, onProgress: (done: number, total: number) => void): Promise<ExperimentResult> {
  return inWorker<ExperimentResult>({ model, config }, onProgress).promise;
}

/** Simula os cenários de um estudo num Web Worker (pode ser interrompido). */
export function runStudyInWorker(model: Model, study: StudyDef, points: Point[], onProgress: (done: number, total: number) => void) {
  return inWorker<StudyResult>({ kind: 'study', model, study, points }, onProgress);
}

/** Ciclo sequencial (kriging + melhoria esperada) num Web Worker. */
export function runSequentialInWorker(
  model: Model,
  study: StudyDef,
  initial: ScenarioResult[],
  options: SequentialOptions,
  onIteration: (done: number, total: number, info?: IterationInfo) => void,
) {
  return inWorker<SequentialResult>({ kind: 'sequential', model, study, initial, options }, onIteration);
}

/** Escolha do melhor entre finalistas (KN ou OCBA) num Web Worker. */
export function runSelectionInWorker(
  model: Model,
  study: StudyDef,
  points: Point[],
  opts: { method: 'KN' | 'OCBA'; delta: number; alpha: number; n0: number; budget: number },
  onProgress: (done: number, total: number) => void,
) {
  return inWorker<SelectionResult>({ kind: 'select', model, study, points, ...opts }, onProgress);
}

/** Experiência tradicional (todos os cenários com as mesmas sementes) num Web Worker. */
export function runTradInWorker(model: Model, onProgress: (done: number, total: number) => void) {
  return inWorker<TradResults>({ kind: 'trad', model }, onProgress);
}
