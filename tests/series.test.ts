import { describe, expect, it } from 'vitest';
import { BANK_MODEL, meanSeries, runExperiment, runReplication, runReplicationWithSeries, welchMovingAverage } from '../src/engine';

describe('séries ao longo do tempo e método de Welch', () => {
  it('as médias dos intervalos batem com a média de toda a réplica, e não mudam os resultados', () => {
    const opts = { length: 5000, seed: 3 };
    const plain = runReplication(BANK_MODEL, opts);
    const { result, series } = runReplicationWithSeries(BANK_MODEL, { ...opts, seriesEvery: 50 });
    expect(result).toEqual(plain);
    expect(series.values['Sistema.EmSistema']).toHaveLength(100);
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(avg(series.values['Sistema.EmSistema'])).toBeCloseTo(plain['Sistema.EmSistemaMedio'], 9);
    expect(avg(series.values['Fila_Atendimento'])).toBeCloseTo(plain['Fila_Atendimento.NumeroMedio'], 9);
    expect(avg(series.values['Caixa.Ocupados'])).toBeCloseTo(plain['Caixa.OcupadosMedio'], 9);
  });

  it('experiência com séries: uma série por réplica', () => {
    const r = runExperiment(BANK_MODEL, { length: 1000, replications: 4, seed: 1, seriesPoints: 20 });
    expect(r.series!.every).toBe(50);
    expect(r.series!.values['Fila_Atendimento']).toHaveLength(4);
    expect(r.series!.values['Fila_Atendimento'][3]).toHaveLength(20);
  });

  it('média móvel de Welch', () => {
    expect(welchMovingAverage([1, 2, 3, 4, 5, 6, 7], 2)).toEqual([1, 2, 3, 4, 5]);
    expect(welchMovingAverage([4, 0, 2, 0, 4], 1)).toEqual([4, 2, 2 / 3, 2]);
    expect(meanSeries([[1, 2], [3, 4]])).toEqual([2, 3]);
  });
});
