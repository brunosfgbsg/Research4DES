import { describe, expect, it } from 'vitest';
import {
  ahp,
  applyScenario,
  bestScenario,
  BASE_ID,
  CALLCENTER_MODEL,
  BANK_MODEL,
  decide,
  emptyExperiment,
  listParameters,
  normalize,
  priorities,
  runTradExperiment,
  snapSaaty,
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
    const d = decide(r, [{ key, weight: 100, better: 'lower' }]);
    expect(d[0].scenarioId).toBe('s5');
    expect(d[0].score).toBeCloseTo(100, 6);
    const a = ahp(r, [{ key, weight: 50, better: 'lower' }, { key: 'Sistema.Saidas', weight: 50, better: 'higher' }], {});
    expect(a!.ranking.reduce((s, x) => s + x.priority, 0)).toBeCloseTo(1, 9);
  });

  it('normalização, AHP e escala de Saaty', () => {
    expect(normalize([1, 2, 3], 'lower')).toEqual([1, 0.5, 0]);
    expect(snapSaaty(4)).toBe(5);
    const p = priorities([[1, 5], [1 / 5, 1]]);
    expect(p.weights[0]).toBeCloseTo(5 / 6, 9);
  });
});
