import { describe, expect, it } from 'vitest';
import {
  BASE_LIBRARY,
  copyType,
  deriveType,
  MMC_MODEL,
  mmcTheory,
  resolveType,
  runExperiment,
  runReplication,
  typeMap,
  validateModel,
  type Model,
} from '../src/engine';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

describe('validação contra a teoria', () => {
  const cases = [
    { a: 1, s: 0.8, c: 1 },
    { a: 1, s: 1.6, c: 2 },
    { a: 0.5, s: 1.2, c: 3 },
  ];
  for (const { a, s, c } of cases) {
    it(`M/M/${c} com ρ=${((s / a) / c).toFixed(2)}: intervalos de 95% cobrem os valores teóricos`, () => {
      const th = mmcTheory(a, s, c)!;
      const res = runExperiment(MMC_MODEL, {
        length: 22_000,
        warmup: 2_000,
        replications: 20,
        seed: 2026,
        params: { TempoEntreChegadas: a, TempoServico: s, Servidores: c },
      });
      const check = (key: string, value: number) => {
        const sm = res.summary[key];
        expect(value, key).toBeGreaterThanOrEqual(sm.ciLow);
        expect(value, key).toBeLessThanOrEqual(sm.ciHigh);
      };
      check('Posto.Utilizacao', th.utilization);
      check('Posto.TempoEspera', th.waitingTime);
      check('Sistema.TempoEmSistema', th.timeInSystem);
      check('Posto.FilaMedia', th.queueLength);
      check('Sistema.EmSistemaMedio', th.inSystem);
    });
  }
});

describe('reprodutibilidade', () => {
  it('a mesma semente e réplica dão o mesmo resultado', () => {
    const o = { length: 1000, seed: 5, replication: 3 };
    expect(runReplication(MMC_MODEL, o)).toEqual(runReplication(MMC_MODEL, o));
  });
  it('réplicas diferentes dão resultados diferentes', () => {
    const a = runReplication(MMC_MODEL, { length: 1000, seed: 5, replication: 0 });
    const b = runReplication(MMC_MODEL, { length: 1000, seed: 5, replication: 1 });
    expect(a['Sistema.TempoEmSistema']).not.toBe(b['Sistema.TempoEmSistema']);
  });
  it('números aleatórios comuns: mudar o nº de servidores não altera as chegadas', () => {
    const a = runReplication(MMC_MODEL, { length: 1000, seed: 5, params: { Servidores: 1 } });
    const b = runReplication(MMC_MODEL, { length: 1000, seed: 5, params: { Servidores: 2 } });
    expect(a['Chegadas.Criadas']).toBe(b['Chegadas.Criadas']);
  });
});

describe('objetos e herança', () => {
  it('um tipo derivado herda propriedades e pode substituir processos', () => {
    const types = typeMap({ ...MMC_MODEL, objectTypes: [] }, BASE_LIBRARY);
    types.set('Inspecao', deriveType('Server', 'Inspecao', {
      properties: { Rejeicao: { default: 0.1 } },
    }));
    const r = resolveType('Inspecao', types);
    expect(r.lineage).toEqual(['Server', 'Inspecao']);
    expect(Object.keys(r.properties).sort()).toEqual(['Capacity', 'ProcessingTime', 'Rejeicao']);
    expect(r.processes.OnEntered).toEqual(resolveType('Server', types).processes.OnEntered);
  });

  it('copiar cria um tipo independente (sem pai)', () => {
    const types = typeMap(MMC_MODEL, BASE_LIBRARY);
    const c = copyType('Server', 'MeuServer', types);
    expect(c.extends).toBeUndefined();
    expect(c.processes?.OnEntered?.length).toBe(4);
  });

  it('um processo substituído muda o comportamento (posto com dois tempos seguidos)', () => {
    const m: Model = clone(MMC_MODEL);
    m.objectTypes = [
      deriveType('Server', 'PostoDuplo', {
        processes: {
          OnEntered: [
            { step: 'seize' },
            { step: 'delay', time: { prop: 'ProcessingTime' } },
            { step: 'delay', time: { prop: 'ProcessingTime' } },
            { step: 'release' },
            { step: 'transfer' },
          ],
        },
      }),
    ];
    m.objects[1].type = 'PostoDuplo';
    m.objects[1].properties = { ProcessingTime: 0.2 };
    const r = runExperiment(m, { length: 20_000, warmup: 1000, replications: 5, seed: 1 });
    // serviço constante de 0.4 com chegadas a 1: utilização 0.4
    expect(r.summary['Posto.Utilizacao'].mean).toBeCloseTo(0.4, 1);
  });

  it('ligações com pesos repartem as entidades', () => {
    const m: Model = clone(MMC_MODEL);
    m.objects.push({ id: 'Saida2', type: 'Sink' });
    m.links = [
      { from: 'Chegadas', to: 'Posto' },
      { from: 'Posto', to: 'Saida', weight: 3 },
      { from: 'Posto', to: 'Saida2', weight: 1 },
    ];
    const r = runReplication(m, { length: 20_000, seed: 3 });
    const share = r['Saida.Destruidas'] / (r['Saida.Destruidas'] + r['Saida2.Destruidas']);
    expect(share).toBeCloseTo(0.75, 1);
  });

  it('a Source respeita o número máximo de chegadas', () => {
    const m: Model = clone(MMC_MODEL);
    m.objects[0].properties = { ...m.objects[0].properties, MaxArrivals: 10, EntitiesPerArrival: 2 };
    const r = runReplication(m, { length: 10_000, seed: 3 });
    expect(r['Chegadas.Criadas']).toBe(20);
    expect(r['Saida.Destruidas']).toBe(20);
  });

  it('a validação aponta erros do modelo', () => {
    const m: Model = clone(MMC_MODEL);
    m.objects.push({ id: 'X', type: 'Inexistente' });
    m.links.push({ from: 'Posto', to: 'Nada' });
    m.objects[1].properties = { ...m.objects[1].properties, Cor: 1, Capacity: { param: 'Falta' } };
    const errs = validateModel(m, BASE_LIBRARY);
    expect(errs.some((e) => e.includes('Inexistente'))).toBe(true);
    expect(errs.some((e) => e.includes('Nada'))).toBe(true);
    expect(errs.some((e) => e.includes('Cor'))).toBe(true);
    expect(errs.some((e) => e.includes('Falta'))).toBe(true);
    expect(() => runReplication(m, { length: 10 })).toThrow(/Modelo inválido/);
  });
});
