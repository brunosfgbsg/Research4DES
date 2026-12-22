import { describe, expect, it } from 'vitest';
import { modelFingerprint, studyFlow, type FlowInput } from '../src/app/studyFlow';
import { EXAMPLE_MODELS, defaultStudy } from '../src/engine';

const base: FlowInput = {
  problemErrors: false, hasDesign: false, hasSim: false, hasSeq: false, hasSel: false,
  selOutdated: false, running: null, auto: false, modelChanged: false, hasFinalists: false,
};
const at = (x: Partial<FlowInput>) => studyFlow({ ...base, ...x });

describe('procedimento guiado da Decisão autónoma', () => {
  it('no início só se pode arrancar, e só com o problema bem definido', () => {
    expect(at({})).toMatchObject({ canStart: true, next: null, started: false });
    expect(at({ problemErrors: true })).toMatchObject({ canStart: false, next: null });
  });
  it('em cada momento só o passo seguinte está disponível', () => {
    const seq = [
      at({ hasDesign: true }),
      at({ hasDesign: true, hasSim: true, hasFinalists: true }),
      at({ hasDesign: true, hasSim: true, hasSeq: true, hasFinalists: true }),
    ];
    expect(seq.map((f) => f.next)).toEqual(['sim', 'seq', 'sel']);
    for (const f of seq) {
      expect(f.canStart).toBe(false);
      expect(Object.values(f.steps).filter((s) => s === 'next')).toHaveLength(1);
    }
    expect(seq[1].steps).toEqual({ problem: 'done', design: 'done', sim: 'done', seq: 'next', sel: 'wait' });
  });
  it('enquanto corre, e entre passos do processo autónomo, nada está disponível', () => {
    expect(at({ hasDesign: true, running: 'sim' })).toMatchObject({ next: null, busy: true, steps: { sim: 'run' } });
    expect(at({ hasDesign: true, hasSim: true, auto: true })).toMatchObject({ next: null, busy: true });
  });
  it('no fim nada está disponível, salvo repetir a escolha com outras definições', () => {
    const end = { hasDesign: true, hasSim: true, hasSeq: true, hasSel: true, hasFinalists: true };
    expect(at(end)).toMatchObject({ next: null, finished: true });
    expect(at({ ...end, selOutdated: true })).toMatchObject({ next: 'sel', finished: false });
  });
  it('não avança se o modelo mudou ou se não há cenários admissíveis', () => {
    expect(at({ hasDesign: true, modelChanged: true }).next).toBeNull();
    expect(at({ hasDesign: true, hasSim: true, hasSeq: true })).toMatchObject({ next: null, noFeasible: true, finished: false });
  });
  it('a impressão digital ignora posições e os parâmetros variados, mas não o resto', () => {
    const m = structuredClone(EXAMPLE_MODELS.find((x) => defaultStudy(x).factors.length)!);
    const s = defaultStudy(m);
    const f = modelFingerprint(m, s);
    m.objects[0].position = { x: 999, y: 999 };
    m.parameters![s.factors[0].param].default += 1;
    expect(modelFingerprint(m, s)).toBe(f);
    m.links.pop();
    expect(modelFingerprint(m, s)).not.toBe(f);
  });
});
