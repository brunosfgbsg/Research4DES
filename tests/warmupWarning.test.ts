import { describe, expect, it } from 'vitest';
import { runExperiment, type Model } from '../src/engine';
import { warmupWarning } from '../src/ui/editor/runPanel';

const model = (max: number | null): Model =>
  ({
    format: 'research4des-model', formatVersion: 1, name: 't', resources: { Pista: { capacity: 1 } },
    objects: [
      { id: 'C', type: 'Criar', properties: { Intervalo: 'EXPO(2)', MaximoChegadas: max } },
      { id: 'P', type: 'Processo', properties: { Recurso: 'Pista', Duracao: 'EXPO(1.6)' } },
      { id: 'E', type: 'Eliminar' },
    ],
    links: [{ from: 'C', to: 'P' }, { from: 'P', to: 'E' }],
  }) as Model;

describe('aviso do aquecimento', () => {
  it('avisa quando as entidades saem todas durante o aquecimento', () => {
    const r = runExperiment(model(1), { length: 10000, warmup: 1000, replications: 3, seed: 1 });
    expect(r.summary['Sistema.Saidas'].mean).toBe(0);
    expect(warmupWarning(r)).toMatch(/aquecimento/);
  });
  it('sem aquecimento conta a entidade e não avisa', () => {
    const r = runExperiment(model(1), { length: 10000, warmup: 0, replications: 3, seed: 1 });
    expect(r.summary['Sistema.Saidas'].mean).toBe(1);
    expect(warmupWarning(r)).toBeNull();
  });
  it('não avisa num modelo normal', () => {
    const r = runExperiment(model(null), { length: 10000, warmup: 1000, replications: 3, seed: 1 });
    expect(warmupWarning(r)).toBeNull();
  });
});
