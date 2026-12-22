import { describe, expect, it } from 'vitest';
import {
  applyScenario,
  bestScenario,
  BASE_ID,
  CALLCENTER_MODEL,
  BANK_MODEL,
  decide,
  DEFAULT_EXPERIMENT_SEED,
  emptyExperiment,
  experimentConfig,
  listParameters,
  effectiveCriteria,
  limitsState,
  note,
  priorities,
  runTradExperiment,
  snapSaaty,
  suggestLimits,
  summarize,
  toPercent,
  worstJudgment,
  criteriaMatrix,
  pairKey,
  type Criterion,
  type TradResults,
  type Model,
} from '../src/engine';

const withExp = (m: Model): Model => {
  const x = JSON.parse(JSON.stringify(m)) as Model;
  x.experiment = {
    ...emptyExperiment(),
    parameters: ['param:Operadores'],
    scenarios: [
      { id: BASE_ID, name: 'Base', values: {} },
      { id: 's4', name: '4 operadores', values: { 'param:Operadores': 4 } },
      { id: 's5', name: '5 operadores', values: { 'param:Operadores': 5 } },
    ],
    replications: 8,
    length: 2000,
    warmup: 200,
    indicators: [{ id: 'i1', name: 'Fila', kind: 'expression', expression: 'NEF(Fila_Atendimento)', better: 'lower' }],
  };
  return x;
};

describe('experiências tradicionais', () => {
  it('lista parâmetros, capacidades e propriedades dos blocos', () => {
    const ps = listParameters(BANK_MODEL);
    expect(ps.some((p) => p.key === 'param:NumeroCaixas')).toBe(true);
    expect(ps.some((p) => p.key.startsWith('prop:Chegada:Intervalo') && p.value === 'EXPO(1)')).toBe(true);
    const m = applyScenario(BANK_MODEL, { id: 'x', name: 'x', values: { 'param:NumeroCaixas': 3, 'prop:Chegada:Intervalo': 'EXPO(2)' } });
    expect(m.parameters!.NumeroCaixas.default).toBe(3);
    expect(m.objects.find((o) => o.id === 'Chegada')!.properties!.Intervalo).toBe('EXPO(2)');
  });

  it('simula com números aleatórios comuns e compara', () => {
    const r = runTradExperiment(withExp(CALLCENTER_MODEL));
    expect(r.scenarios.map((s) => s.name)).toEqual(['Base', '4 operadores', '5 operadores']);
    const key = 'Sistema.TempoEmSistema';
    const series = r.scenarios.map((s) => ({ scenarioId: s.scenarioId, values: s.rows.find((x) => x.key === key)!.perReplication }));
    const b = bestScenario(series, 0.95, 'lower');
    expect(b?.bestId).toBe('s5');
    expect(r.scenarios[0].rows.some((x) => x.key === 'custom.i1')).toBe(true);
    const d = decide(r, [{ key, weight: 100, better: 'lower', bad: 100, good: 0 }]);
    expect(d.ranking[0].scenarioId).toBe('s5');
  });

  it('a posição da Base não muda os resultados e a semente por defeito não é 1', () => {
    const m = withExp(CALLCENTER_MODEL);
    expect(experimentConfig(m).seed).toBe(DEFAULT_EXPERIMENT_SEED);
    expect(DEFAULT_EXPERIMENT_SEED).not.toBe(1);
    const moved = withExp(CALLCENTER_MODEL);
    moved.experiment!.scenarios.push(moved.experiment!.scenarios.shift()!);
    const base = (x: Model) => runTradExperiment(x).scenarios.find((s) => s.scenarioId === BASE_ID)!.rows;
    expect(base(moved)).toEqual(base(m));
  });

  it('nota entre os valores mau e bom', () => {
    expect([12, 10, 7.5, 5, 0].map((v) => note(v, 10, 5))).toEqual([0, 0, 0.5, 1, 1]);
    expect(note(30, 20, 40)).toBe(0.5);
    expect(note(NaN, 0, 1)).toBeNaN();
    const c: Criterion = { key: 'a.b', weight: 100, better: 'lower' };
    expect(limitsState(c)).toBe('missing');
    expect(limitsState({ ...c, bad: 1, good: 1 })).toBe('equal');
    expect(limitsState({ ...c, bad: 1, good: 5 })).toBe('reversed');
    expect(limitsState({ ...c, bad: 5, good: 1 })).toBe('ok');
  });

  it('a sugestão põe a referência a meio e respeita os limites da utilização', () => {
    expect(suggestLimits('Fila.TempoMedio', 4, 'lower')).toEqual({ bad: 8, good: 0 });
    expect(suggestLimits('Sistema.Saidas', 4, 'higher')).toEqual({ bad: 0, good: 8 });
    expect(suggestLimits('custom.x', -4, 'higher')).toEqual({ bad: -8, good: 0 });
    expect(suggestLimits('Caixa.Utilizacao', 0.8, 'higher')).toEqual({ bad: 0, good: 1 });
    expect(suggestLimits('Fila.TempoMedio', 0, 'lower')).toBeNull();
  });
});

/** Resultados com as réplicas dadas: cenário → indicador → valores. */
const fake = (data: Record<string, Record<string, number[]>>): TradResults => ({
  scenarios: Object.entries(data).map(([id, rows]) => ({
    scenarioId: id,
    name: id,
    rows: Object.entries(rows).map(([key, v]) => {
      const i = key.indexOf('.');
      return { key, section: key.slice(0, i), stat: key.slice(i + 1), summary: summarize(v.filter(Number.isFinite), 0.95), perReplication: v };
    }),
  })),
  replications: Object.values(Object.values(data)[0])[0].length,
  confidence: 0.95,
  timeUnit: '',
  elapsedMs: 0,
});

describe('decisão', () => {
  const crit: Criterion[] = [
    { key: 'F.Tempo', weight: 60, better: 'lower', bad: 10, good: 0 },
    { key: 'S.Saidas', weight: 40, better: 'higher', bad: 0, good: 100 },
  ];
  const A = { 'F.Tempo': [5, 5.2, 4.8, 5], 'S.Saidas': [50, 51, 49, 50] };
  const B = { 'F.Tempo': [2, 2.1, 1.9, 2], 'S.Saidas': [60, 61, 59, 60] };

  it('uma diferença pequena dá uma diferença pequena de pontuação', () => {
    const { ranking } = decide(fake({ A, C: { ...A, 'F.Tempo': A['F.Tempo'].map((x) => x * 0.99) } }), crit);
    expect(ranking[0].name).toBe('C');
    expect(ranking[0].score - ranking[1].score).toBeCloseTo(0.3, 6);
    expect(ranking[1].score).toBeCloseTo(50, 6);
  });

  it('acrescentar um cenário não muda as pontuações dos outros', () => {
    const two = decide(fake({ A, B }), crit).ranking;
    const three = decide(fake({ A, B, Z: { 'F.Tempo': [500, 500, 500, 500], 'S.Saidas': [1, 1, 1, 1] } }), crit).ranking;
    for (const r of two) expect(three.find((x) => x.name === r.name)!.score).toBe(r.score);
  });

  it('assinala os cenários que não se distinguem do primeiro', () => {
    const noisy = { 'F.Tempo': [1.5, 2.8, 1.6, 2.4], 'S.Saidas': [60, 61, 59, 60] };
    const { ranking } = decide(fake({ A, B, N: noisy }), crit);
    expect(ranking.map((r) => [r.name, r.tied])).toEqual([['B', false], ['N', true], ['A', false]]);
  });

  it('dá a vantagem do primeiro sobre cada um dos outros', () => {
    const { ranking } = decide(fake({ A, B }), crit);
    expect(ranking[0].lead).toBeUndefined();
    expect(ranking[1].lead!.mean).toBeGreaterThan(0);
    expect(ranking[1].lead!.mean - ranking[1].lead!.halfWidth > 0).toBe(!ranking[1].tied);
  });

  it('deixa de fora os cenários sem dados e não ordena sem limites válidos', () => {
    const d = decide(fake({ A, B, V: { 'F.Tempo': [NaN, NaN, NaN, NaN], 'S.Saidas': [0, 0, 0, 0] } }), crit);
    expect(d.ranking.map((r) => r.name)).toEqual(['B', 'A']);
    expect(d.ranking[0].firstShare).toBe(100);
    expect(d.noData.map((s) => s.name)).toEqual(['V']);
    expect(decide(fake({ A, B }), [{ ...crit[0], good: undefined }, crit[1]]).ranking).toEqual([]);
  });
});

describe('pesos por AHP', () => {
  const crit: Criterion[] = ['a', 'b', 'c'].map((key) => ({ key, weight: 0, better: 'lower' }));

  it('usa a escala completa de 1 a 9', () => {
    expect([4, 1 / 3, 12, 0].map(snapSaaty)).toEqual([4, 1 / 3, 9, 1]);
    const p = priorities([[1, 5], [1 / 5, 1]]);
    expect(p.weights[0]).toBeCloseTo(5 / 6, 9);
  });

  it('três importâncias diferentes podem ser consistentes', () => {
    const stored = { [pairKey('a', 'b')]: 2, [pairKey('b', 'c')]: 2, [pairKey('a', 'c')]: 4 };
    const p = priorities(criteriaMatrix(crit, stored));
    expect(p.cr).toBeCloseTo(0, 9);
    expect(p.weights[0]).toBeCloseTo(4 / 7, 9);
    expect(effectiveCriteria({ parameters: [], scenarios: [], criteria: crit, ahp: stored, weightMode: 'ahp' }).map((c) => c.weight)).toEqual([57.14, 28.57, 14.29]);
    expect(effectiveCriteria({ parameters: [], scenarios: [], criteria: crit, ahp: stored })).toEqual(crit);
  });

  it('indica a comparação a rever quando há contradição', () => {
    const m = criteriaMatrix(crit, { [pairKey('a', 'b')]: 3, [pairKey('b', 'c')]: 3, [pairKey('c', 'a')]: 5 });
    const p = priorities(m);
    expect(p.consistent).toBe(false);
    expect(worstJudgment(m, p.weights)).not.toBeNull();
    expect(worstJudgment([[1, 2], [1 / 2, 1]], [2 / 3, 1 / 3])).toBeNull();
  });

  it('as percentagens somam 100', () => {
    expect(toPercent([1, 1, 1]).reduce((a, b) => a + b, 0)).toBeCloseTo(100, 9);
  });
});
