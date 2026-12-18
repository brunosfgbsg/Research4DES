import { describe, expect, it } from 'vitest';
import { cholesky, cholSolve, expectedImprovement, fitKriging, nelderMead, normalCdf } from '../src/engine';

describe('kriging estocástico', () => {
  it('álgebra e otimização', () => {
    const L = cholesky([[4, 2], [2, 3]])!;
    expect(cholSolve(L, [6, 5])).toEqual([expect.closeTo(1, 12), expect.closeTo(1, 12)]);
    expect(cholesky([[1, 2], [2, 1]])).toBeNull();
    const r = nelderMead((x) => (x[0] - 1) ** 2 + (x[1] + 2) ** 2, [0, 0]);
    expect(r.x[0]).toBeCloseTo(1, 3);
    expect(r.x[1]).toBeCloseTo(-2, 3);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 4);
    expect(normalCdf(-1)).toBeCloseTo(0.158655, 5);
  });

  it('sem ruído interpola; com ruído alisa; a incerteza cresce longe dos pontos', () => {
    const f = (x: number) => Math.sin(6 * x) + x;
    const X = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9].map((x) => [x]);
    const y = X.map(([x]) => f(x));
    const k = fitKriging(X, y, y.map(() => 0));
    for (let i = 0; i < X.length; i++) expect(k.predict(X[i]).mean).toBeCloseTo(y[i], 3);
    expect(Math.abs(k.predict([0.52]).mean - f(0.52))).toBeLessThan(0.05);
    expect(k.predict([0.3]).mse).toBeLessThan(1e-4);
    expect(k.predict([1.3]).mse).toBeGreaterThan(k.predict([0.95]).mse);
    // com ruído, a previsão não passa exatamente pelos pontos
    const noisy = y.map((v, i) => v + (i % 2 ? 0.3 : -0.3));
    const kn = fitKriging(X, noisy, y.map(() => 0.09));
    expect(Math.abs(kn.predict(X[1]).mean - noisy[1])).toBeGreaterThan(0.05);
  });

  it('melhoria esperada', () => {
    expect(expectedImprovement(1, 0, 2)).toBe(1);
    expect(expectedImprovement(3, 0, 2)).toBe(0);
    expect(expectedImprovement(2, 1, 2)).toBeCloseTo(0.398942, 5);
    expect(expectedImprovement(2, 2, 2)).toBeGreaterThan(expectedImprovement(2, 1, 2));
  });
});

import { BANK_MODEL, CALLCENTER_MODEL, makeDesign, runSequential, runStudy, type StudyDef } from '../src/engine';

describe('ciclo sequencial', () => {
  it('call center: encontra o número de operadores que equilibra espera e custo', () => {
    const s: StudyDef = {
      factors: [{ param: 'Operadores', min: 1, max: 6, integer: true }],
      objective: { sense: 'min', terms: [{ kind: 'stat', name: 'Sistema.TempoEmSistema', weight: 1 }, { kind: 'param', name: 'Operadores', weight: 0.5 }] },
      replications: 5, length: 3000, warmup: 300, points: 3,
    };
    const init = runStudy(CALLCENTER_MODEL, s, makeDesign(s).points);
    expect(init.scenarios.length).toBe(3);
    const r = runSequential(CALLCENTER_MODEL, s, init.scenarios, { maxScenarios: 6 });
    // o ciclo pára antes de simular tudo ou acaba por ter todos os 6
    expect(r.scenarios.length).toBeLessThanOrEqual(6);
    expect(r.stopReason).not.toBe('');
    const best = r.scenarios[r.best].point.Operadores;
    expect([3, 4, 5]).toContain(best);
  });

  it('banco com dois fatores contínuos e uma restrição', () => {
    const m = JSON.parse(JSON.stringify(BANK_MODEL));
    m.parameters.Servico = { default: 1.6, min: 1, max: 2.5 };
    m.objects.find((o: { id: string }) => o.id === 'Atendimento').properties.Duracao = 'EXPO(Servico)';
    const s: StudyDef = {
      factors: [{ param: 'NumeroCaixas', min: 2, max: 4, integer: true }, { param: 'Servico', min: 1, max: 2.5 }],
      // serviço mais rápido custa mais: custo 2/Servico por caixa
      objective: { sense: 'min', terms: [{ kind: 'stat', name: 'Fila_Atendimento.TempoMedio', weight: 1 }, { kind: 'param', name: 'NumeroCaixas', weight: 0.4 }, { kind: 'param', name: 'Servico', weight: -0.5 }] },
      constraints: [{ stat: 'Caixa.Utilizacao', op: '<=', value: 0.9 }],
      replications: 4, length: 2000, warmup: 200, points: 8,
    };
    const init = runStudy(m, s, makeDesign(s).points);
    let calls = 0;
    const r = runSequential(m, s, init.scenarios, { maxScenarios: 12, batch: 2 }, () => calls++);
    expect(r.scenarios.length).toBeLessThanOrEqual(12);
    expect(calls).toBe(r.iterations.filter((i) => i.added.length).length);
    expect(r.fit!.theta).toHaveLength(2);
    expect(r.best).toBeGreaterThanOrEqual(0);
  });
});
