import { describe, expect, it } from 'vitest';
import { BANK_MODEL, defaultStudy, designQuality, latinHypercube, makeDesign, runStudy, validateStudy, type StudyDef } from '../src/engine';

describe('hipercubo latino', () => {
  it('um ponto por fatia em cada eixo', () => {
    const u = latinHypercube(20, 3, 5);
    expect(u).toHaveLength(20);
    for (let c = 0; c < 3; c++) {
      const slices = u.map((r) => Math.floor(r[c] * 20)).sort((a, b) => a - b);
      expect(slices).toEqual(Array.from({ length: 20 }, (_, i) => i));
    }
  });
  it('escolhe uma arrumação com pouca correlação e reprodutível', () => {
    const u = latinHypercube(30, 3, 2);
    expect(designQuality(u).maxCorrelation).toBeLessThan(0.25);
    expect(latinHypercube(30, 3, 2)).toEqual(u);
  });
  it('passa para os limites e arredonda os inteiros', () => {
    const d = makeDesign({ factors: [{ param: 'a', min: 1, max: 4, integer: true }, { param: 'b', min: 0, max: 10 }], objective: { sense: 'min', terms: [] } });
    expect(d.points).toHaveLength(20);
    expect(d.points.every((p) => Number.isInteger(p.a) && p.a >= 1 && p.a <= 4)).toBe(true);
    expect(d.points.every((p) => p.b > 0 && p.b < 10)).toBe(true);
  });
});

describe('estudo de cenários', () => {
  it('banco: o melhor número de caixas equilibra espera e custo', () => {
    const s: StudyDef = {
      ...defaultStudy(BANK_MODEL),
      objective: { sense: 'min', terms: [{ kind: 'stat', name: 'Fila_Atendimento.TempoMedio', weight: 1 }, { kind: 'param', name: 'NumeroCaixas', weight: 0.5 }] },
      replications: 5,
      length: 3000,
      warmup: 300,
    };
    expect(validateStudy(BANK_MODEL, s)).toEqual([]);
    expect(s.factors).toEqual([{ param: 'NumeroCaixas', min: 1, max: 4, integer: true }]);
    const r = runStudy(BANK_MODEL, s, [{ NumeroCaixas: 2 }, { NumeroCaixas: 3 }, { NumeroCaixas: 4 }]);
    // teoria M/M/c (λ=1, média 1,6): Wq(2)=2,84, Wq(3)=0,31, Wq(4)=0,05 → objetivo 3,84 / 1,81 / 2,05
    expect(r.best).toBe(1);
    expect(r.scenarios[0].summary.mean).toBeGreaterThan(3);
  });
  it('restrições e validação', () => {
    const s: StudyDef = { factors: [], objective: { sense: 'min', terms: [] } };
    expect(validateStudy(BANK_MODEL, s).length).toBe(2);
    const ok: StudyDef = {
      ...defaultStudy(BANK_MODEL),
      constraints: [{ stat: 'Caixa.Utilizacao', op: '>=', value: 0.5 }],
      replications: 3,
      length: 2000,
    };
    const r = runStudy(BANK_MODEL, ok, [{ NumeroCaixas: 2 }, { NumeroCaixas: 4 }]);
    expect(r.scenarios.map((x) => x.feasible)).toEqual([true, false]);
    expect(r.best).toBe(0);
  });
});

describe('desenho com fatores inteiros', () => {
  it('não repete cenários', () => {
    const d = makeDesign({ factors: [{ param: 'n', min: 1, max: 6, integer: true }], objective: { sense: 'min', terms: [] } });
    expect(d.points.map((p) => p.n).sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
