import { describe, expect, it } from 'vitest';
import {
  BANK_MODEL,
  BASE_LIBRARY,
  CALLCENTER_MODEL,
  mmcTheory,
  runExperiment,
  runReplication,
  validateModel,
  WORKSHOP_MODEL,
  type Model,
} from '../src/engine';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

describe('blocos do fluxo do processo', () => {
  it('os exemplos são válidos', () => {
    for (const m of [BANK_MODEL, WORKSHOP_MODEL, CALLCENTER_MODEL]) expect(validateModel(m, BASE_LIBRARY), m.name).toEqual([]);
  });

  it('Banco com 2 caixas (Criar → Processo → Eliminar) bate com a M/M/2', () => {
    const th = mmcTheory(1, 1.6, 2)!;
    const r = runExperiment(BANK_MODEL, { length: 22000, warmup: 2000, replications: 30, seed: 11 });
    const wq = r.summary['Fila_Atendimento.TempoMedio'];
    expect(th.waitingTime).toBeGreaterThanOrEqual(wq.ciLow);
    expect(th.waitingTime).toBeLessThanOrEqual(wq.ciHigh);
    const u = r.summary['Caixa.Utilizacao'];
    expect(th.utilization).toBeGreaterThanOrEqual(u.ciLow);
    expect(th.utilization).toBeLessThanOrEqual(u.ciHigh);
    // estatísticas por tipo de entidade
    expect(r.summary['Tipo_Cliente.Saidas'].mean).toBeGreaterThan(0);
  });

  it('Oficina: as urgências esperam menos (fila por menor valor de atributo)', () => {
    const r = runExperiment(WORKSHOP_MODEL, { length: 20000, warmup: 1000, replications: 5, seed: 3 });
    expect(r.summary['Tipo_Urgente.TempoEmSistema'].mean).toBeLessThan(r.summary['Tipo_Normal.TempoEmSistema'].mean);
    // com FIFO a diferença desaparece
    const fifo = clone(WORKSHOP_MODEL);
    fifo.objects.find((o) => o.id === 'Reparacao')!.properties!.Disciplina = 'FIFO';
    const r2 = runExperiment(fifo, { length: 20000, warmup: 1000, replications: 5, seed: 3 });
    const d = r2.summary['Tipo_Urgente.TempoEmSistema'].mean - r2.summary['Tipo_Normal.TempoEmSistema'].mean;
    expect(Math.abs(d)).toBeLessThan(0.3);
  });

  it('Call center: a fila nunca passa de 5 e as desistências são contadas', () => {
    const r = runReplication(CALLCENTER_MODEL, { length: 5000, seed: 2 });
    expect(r['Fila_Atendimento.NumeroMaximo']).toBeLessThanOrEqual(5);
    expect(r['Desistencias.Contagem']).toBeGreaterThan(0);
    expect(r['Desistencias.Contagem']).toBe(r['Perdidas.Destruidas']);
    // mais operadores, menos desistências (números aleatórios comuns)
    const r4 = runReplication(CALLCENTER_MODEL, { length: 5000, seed: 2, params: { Operadores: 5 } });
    expect(r4['Desistencias.Contagem']).toBeLessThan(r['Desistencias.Contagem']);
  });

  it('Decidir por probabilidade, Atribuir variáveis, Ocupar/Esperar/Libertar e Registar', () => {
    const m: Model = {
      format: 'research4des-model',
      formatVersion: 1,
      name: 't',
      resources: { R: { capacity: 1 } },
      variables: { Contador: 0 },
      objects: [
        { id: 'C', type: 'Criar', properties: { Intervalo: 'EXPO(2)', TipoEntidade: 'Peca' } },
        { id: 'D', type: 'Decidir', properties: { Ramos: [{ name: 'A', value: 0.25 }, { name: 'B', value: 0.25 }] } },
        { id: 'At', type: 'Atribuir', properties: { Atribuicoes: [{ target: 'Contador', value: 'Contador + 1' }, { target: 'chegada', value: 'TNOW' }] } },
        { id: 'O', type: 'Ocupar', properties: { Recurso: 'R' } },
        { id: 'E', type: 'Esperar', properties: { Duracao: 'UNIF(0.5, 1.5)' } },
        { id: 'L', type: 'Libertar', properties: { Recurso: 'R' } },
        { id: 'Reg', type: 'Registar', properties: { Nome: 'TempoDesdeAtribuir', Tipo: 'Intervalo', Desde: 'chegada' } },
        { id: 'Reg2', type: 'Registar', properties: { Nome: 'ValorContador', Tipo: 'Expressao', Expressao: 'Contador' } },
        { id: 'F', type: 'Eliminar' },
      ],
      links: [
        { from: 'C', to: 'D' },
        { from: 'D', fromPort: 'A', to: 'At' },
        { from: 'D', fromPort: 'B', to: 'At' },
        { from: 'D', fromPort: 'Senao', to: 'O' },
        { from: 'At', to: 'O' },
        { from: 'O', to: 'E' },
        { from: 'E', to: 'L' },
        { from: 'L', to: 'Reg' },
        { from: 'Reg', to: 'Reg2' },
        { from: 'Reg2', to: 'F' },
      ],
    };
    expect(validateModel(m, BASE_LIBRARY)).toEqual([]);
    const r = runReplication(m, { length: 20000, seed: 1 });
    const share = r['At.Processadas'] ?? 0; // At não tem capacidade: usa contagem pela estatística
    expect(share).toBe(0);
    expect(r['R.Utilizacao']).toBeCloseTo(0.5, 1);
    expect(r['TempoDesdeAtribuir.Media']).toBeGreaterThan(1);
    // metade das peças passa pelo Atribuir: o contador acaba perto de metade das saídas
    expect(r['ValorContador.Maximo'] / r['Sistema.Saidas']).toBeCloseTo(0.5, 1);
  });

  it('a validação aponta saídas por ligar, recursos inexistentes e expressões erradas', () => {
    const m = clone(CALLCENTER_MODEL);
    m.links = m.links.filter((l) => l.fromPort !== 'Desiste');
    m.objects.find((o) => o.id === 'Atendimento')!.properties!.Recurso = 'Fantasma';
    m.objects.find((o) => o.id === 'Atendimento')!.properties!.Duracao = 'EXPO(2.8';
    const errs = validateModel(m, BASE_LIBRARY).join('\n');
    expect(errs).toMatch(/saída "Desiste" não está ligada/);
    expect(errs).toMatch(/recurso Fantasma não existe/);
    expect(errs).toMatch(/Esperava "\)"/);
  });
});
