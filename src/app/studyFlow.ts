/**
 * Procedimento guiado da Decisão autónoma: em que passo está a análise, o que já ficou
 * concluído e qual é o único passo disponível a seguir. Sem DOM, para se poder testar.
 */
import type { Model, StudyDef } from '../engine';

/** Os cinco passos, pela ordem em que se fazem. */
export const STUDY_STEPS = ['problem', 'design', 'sim', 'seq', 'sel'] as const;
export type StudyStep = (typeof STUDY_STEPS)[number];
/** Passos que correm simulações. */
export type RunStep = 'sim' | 'seq' | 'sel';
export type StepState = 'done' | 'next' | 'run' | 'wait';

export interface FlowInput {
  /** O problema ainda tem erros. */
  problemErrors: boolean;
  hasDesign: boolean;
  hasSim: boolean;
  hasSeq: boolean;
  hasSel: boolean;
  /** As definições da escolha mudaram depois de escolher: o passo 5 pode ser repetido. */
  selOutdated: boolean;
  /** Passo a correr neste momento. */
  running: RunStep | null;
  /** O processo autónomo está a decorrer (mesmo entre dois passos). */
  auto: boolean;
  /** O modelo mudou desde o início da análise: já não se pode continuar. */
  modelChanged: boolean;
  /** Há finalistas para o passo 5. */
  hasFinalists: boolean;
}

export interface FlowState {
  steps: Record<StudyStep, StepState>;
  /** Processo já começado: o problema e o desenho ficam bloqueados até reiniciar. */
  started: boolean;
  busy: boolean;
  /** Passo cujo botão está disponível (null enquanto corre, no fim, ou se não se pode continuar). */
  next: RunStep | null;
  /** Os dois botões de arranque estão disponíveis. */
  canStart: boolean;
  finished: boolean;
  /** Nenhum cenário cumpre as restrições, por isso não há o que escolher. */
  noFeasible: boolean;
}

export function studyFlow(i: FlowInput): FlowState {
  const busy = i.auto || i.running !== null;
  const started = i.hasDesign;
  const pending: RunStep | null = !started ? null : !i.hasSim ? 'sim' : !i.hasSeq ? 'seq' : !i.hasSel || i.selOutdated ? 'sel' : null;
  const noFeasible = pending === 'sel' && !i.hasFinalists;
  const next = busy || i.modelChanged || noFeasible ? null : pending;
  const of = (s: RunStep, done: boolean): StepState => (i.running === s ? 'run' : next === s ? 'next' : done ? 'done' : 'wait');
  return {
    steps: {
      problem: started ? 'done' : 'next',
      design: started ? 'done' : i.problemErrors ? 'wait' : 'next',
      sim: of('sim', i.hasSim),
      seq: of('seq', i.hasSeq),
      sel: of('sel', i.hasSel),
    },
    started,
    busy,
    next,
    canStart: !started && !busy && !i.problemErrors,
    finished: started && pending === null && !busy,
    noFeasible: noFeasible && !busy,
  };
}

/**
 * Impressão digital do que, no modelo, muda os resultados da análise. Ficam de fora o aspeto,
 * as posições, as definições do estudo e o valor atual dos parâmetros que a análise faz variar
 * (para "Usar o melhor nos parâmetros do modelo" não contar como mudança do modelo).
 */
export function modelFingerprint(m: Model, s: StudyDef): string {
  const varied = new Set(s.factors.map((f) => f.param));
  const params = Object.fromEntries(Object.entries(m.parameters ?? {}).map(([k, p]) => [k, varied.has(k) ? null : p.default]));
  return JSON.stringify([m.objects, m.links, params, m.resources ?? {}, m.variables ?? {}, m.attributes ?? {}, m.objectTypes ?? []], (k, v) =>
    k === 'position' || k === 'visual' ? undefined : v,
  );
}
