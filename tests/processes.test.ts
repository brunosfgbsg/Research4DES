import { describe, expect, it } from 'vitest';
import { BASE_LIBRARY, deriveType, MMC_MODEL, runExperiment, runReplication, validateModel, type Model } from '../src/engine';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

function withPosto(type: Model['objectTypes']): Model {
  const m: Model = clone(MMC_MODEL);
  m.objectTypes = type;
  m.objects[1].type = type![type!.length - 1].name;
  return m;
}

describe('novos passos dos processos', () => {
  it('decide por probabilidade: parte das peças é rejeitada no posto', () => {
    const m = withPosto([
      deriveType('Server', 'PostoComRejeicao', {
        properties: { Rejeicao: { default: 0.3 } },
        processes: {
          OnEntered: [
            { step: 'seize' },
            { step: 'delay', time: { prop: 'ProcessingTime' } },
            { step: 'release' },
            { step: 'decide', probability: { prop: 'Rejeicao' }, then: [{ step: 'destroy' }], else: [{ step: 'transfer' }] },
          ],
        },
      }),
    ]);
    expect(validateModel(m, BASE_LIBRARY)).toEqual([]);
    const r = runReplication(m, { length: 20000, seed: 1 });
    const share = r['Posto.Destruidas'] / (r['Posto.Destruidas'] + r['Saida.Destruidas']);
    expect(share).toBeCloseTo(0.3, 1);
  });

  it('atributos da entidade e decide por condição (passar duas vezes no posto)', () => {
    const m = withPosto([
      deriveType('Server', 'DuasVoltas', {
        processes: {
          OnEntered: [
            { step: 'seize' },
            { step: 'delay', time: 0.1 },
            { step: 'release' },
            { step: 'assign', entityState: 'Voltas', value: { op: '+', args: [{ entityState: 'Voltas' }, 1] } },
            {
              step: 'decide',
              condition: { left: { entityState: 'Voltas' }, op: '<', right: 2 },
              then: [{ step: 'execute', process: 'OnEntered' }],
              else: [{ step: 'transfer' }],
            },
          ],
        },
      }),
    ]);
    const r = runReplication(m, { length: 10000, seed: 2 });
    // serviço constante 0.1 duas vezes: utilização ≈ 0.2
    expect(r['Posto.Utilizacao']).toBeCloseTo(0.2, 1);
    expect(r['Posto.Processadas']).toBeCloseTo(r['Saida.Destruidas'], -1);
  });

  it('execute chama outro processo do mesmo tipo, e tally regista estatísticas próprias', () => {
    const m = withPosto([
      deriveType('Server', 'ComSubprocesso', {
        states: { Contador: 0 },
        processes: {
          Processar: [{ step: 'seize' }, { step: 'delay', time: { prop: 'ProcessingTime' } }, { step: 'release' }],
          OnEntered: [
            { step: 'execute', process: 'Processar' },
            { step: 'assign', state: 'Contador', value: { op: '+', args: [{ state: 'Contador' }, 1] } },
            { step: 'tally', name: 'IdadeAoSair', value: { var: 'entityAge' } },
            { step: 'transfer' },
          ],
        },
      }),
    ]);
    expect(validateModel(m, BASE_LIBRARY)).toEqual([]);
    const r = runExperiment(m, { length: 20000, warmup: 2000, replications: 5, seed: 3 });
    // tempo em sistema da M/M/1 com ρ=0.8 = 4
    expect(r.summary['Posto.IdadeAoSair'].mean).toBeCloseTo(4, 0);
  });

  it('a validação encontra erros nos processos', () => {
    const m = withPosto([
      deriveType('Server', 'Errado', {
        processes: {
          OnEntered: [
            { step: 'delay', time: { prop: 'NaoExiste' } },
            { step: 'execute', process: 'Fantasma' },
            { step: 'assign', state: 'SemEstado', value: 1 },
            { step: 'voar' } as never,
          ],
        },
      }),
    ]);
    const errs = validateModel(m, BASE_LIBRARY).join('\n');
    expect(errs).toMatch(/NaoExiste/);
    expect(errs).toMatch(/Fantasma/);
    expect(errs).toMatch(/SemEstado/);
    expect(errs).toMatch(/voar/);
  });
});
