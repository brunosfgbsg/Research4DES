import { describe, expect, it } from 'vitest';
import { BASE_LIBRARY, flattenModel, runReplication, validateModel, type Model } from '../src/engine';

const outer = (withSub: boolean): Model => ({
  format: 'research4des-model',
  formatVersion: 1,
  name: 't',
  resources: { Posto: { capacity: 1 } },
  objects: withSub
    ? [
        { id: 'C', type: 'Criar', properties: { Intervalo: 'EXPO(1)' } },
        {
          id: 'S',
          type: 'Subprocesso',
          sub: {
            objects: [
              { id: 'Entrada', type: 'EntradaSub' },
              { id: 'P', type: 'Processo', properties: { Recurso: 'Posto', Duracao: 'EXPO(0.8)' } },
              { id: 'Saida', type: 'SaidaSub' },
            ],
            links: [{ from: 'Entrada', to: 'P' }, { from: 'P', to: 'Saida' }],
          },
        },
        { id: 'E', type: 'Eliminar' },
      ]
    : [
        { id: 'C', type: 'Criar', properties: { Intervalo: 'EXPO(1)' } },
        { id: 'S_P', type: 'Processo', properties: { Recurso: 'Posto', Duracao: 'EXPO(0.8)' } },
        { id: 'E', type: 'Eliminar' },
      ],
  links: withSub ? [{ from: 'C', to: 'S' }, { from: 'S', to: 'E' }] : [{ from: 'C', to: 'S_P' }, { from: 'S_P', to: 'E' }],
});

describe('Subprocessos', () => {
  it('achata o subprocesso e dá os mesmos resultados do modelo plano', () => {
    const flat = flattenModel(outer(true));
    expect(flat.objects.map((o) => o.id).sort()).toEqual(['C', 'E', 'S_P']);
    expect(validateModel(outer(true), BASE_LIBRARY)).toEqual([]);
    const a = runReplication(outer(true), { length: 1500, seed: 3 });
    const b = runReplication(outer(false), { length: 1500, seed: 3 });
    expect(a['E.Destruidas']).toBe(b['E.Destruidas']);
    expect(a['Sistema.TempoEmSistema']).toBe(b['Sistema.TempoEmSistema']);
  });
  it('avisa quando a Entrada ou a Saída não estão ligadas', () => {
    const m = outer(true);
    m.objects[1].sub!.links = [];
    const errs = validateModel(m, BASE_LIBRARY);
    expect(errs.filter((e) => e.startsWith('S:')).length).toBe(2);
  });
});
