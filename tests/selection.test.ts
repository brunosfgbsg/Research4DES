import { describe, expect, it } from 'vitest';
import { CALLCENTER_MODEL, knH2, ocbaAllocation, runKN, runOCBA, type StudyDef } from '../src/engine';

const s: StudyDef = {
  factors: [{ param: 'Operadores', min: 1, max: 6, integer: true }],
  objective: { sense: 'min', terms: [{ kind: 'stat', name: 'Sistema.TempoEmSistema', weight: 1 }, { kind: 'param', name: 'Operadores', weight: 0.5 }] },
  length: 3000, warmup: 300,
};
const finalists = [{ Operadores: 3 }, { Operadores: 4 }, { Operadores: 5 }, { Operadores: 2 }];

describe('escolha do melhor', () => {
  it('constante do KN', () => {
    // k = 2, n0 = 10, α = 0,05: η = ½[(0,1)^(−2/9) − 1]
    expect(knH2(2, 10, 0.05)).toBeCloseTo(2 * 0.5 * (0.1 ** (-2 / 9) - 1) * 9, 10);
  });

  it('KN elimina os piores e escolhe 4 operadores', () => {
    let calls = 0;
    const r = runKN(CALLCENTER_MODEL, s, finalists, { delta: 0.1, alpha: 0.05, n0: 10 }, () => calls++);
    expect(r.systems[r.best].point.Operadores).toBe(4);
    expect(r.systems.filter((x) => x.eliminatedAt === undefined)).toHaveLength(1);
    // o pior (2 operadores) sai logo
    expect(r.systems[3].eliminatedAt).toBe(10);
    expect(calls).toBeGreaterThan(0);
  });

  it('OCBA dá mais réplicas aos cenários renhidos', () => {
    const a = ocbaAllocation([1, 1.1, 3], [1, 1, 1], 100);
    expect(a.reduce((x, y) => x + y, 0)).toBeCloseTo(100, 9);
    expect(a[2]).toBeLessThan(a[1]);
    const r = runOCBA(CALLCENTER_MODEL, s, finalists, { n0: 5, budget: 80 });
    expect(r.totalReplications).toBe(80);
    expect(r.systems[r.best].point.Operadores).toBe(4);
    expect(r.systems[3].n).toBeLessThan(r.systems[1].n);
    expect(r.pcs).toBeGreaterThan(0.5);
  });
});

describe('finalistas', () => {
  it('ficam os admissíveis próximos do melhor', async () => {
    const { pickFinalists } = await import('../src/engine');
    const mk = (x: number, m: number, h: number, feasible = true) => ({ point: { x }, objective: [], summary: { n: 5, mean: m, std: 1, halfWidth: h, min: m, max: m }, stats: {}, feasible });
    const sc = [mk(1, 10, 1), mk(2, 5, 1), mk(3, 6, 1), mk(4, 4, 1, false), mk(5, 9, 0.5)];
    expect(pickFinalists({ factors: [], objective: { sense: 'min', terms: [] } }, sc as never)).toEqual([1, 2]);
    expect(pickFinalists({ factors: [], objective: { sense: 'max', terms: [] } }, sc as never)).toEqual([0, 4]);
  });
});
