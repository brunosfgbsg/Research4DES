import { describe, expect, it } from 'vitest';
import { addData, dataUsage, parameterUsage, renameData, renameParameter, setData } from '../src/app/modelOps';
import {
  applyScenario,
  BASE_LIBRARY,
  checkInitialValue,
  listParameters,
  MODEL_FORMAT,
  runReplication,
  validateModel,
  type Model,
} from '../src/engine';

/** Criar (1 por unidade de tempo) → Registar a expressão `x` → Eliminar. */
function model(x: string, extra: Partial<Model>): Model {
  return {
    format: MODEL_FORMAT,
    formatVersion: 1,
    name: 'Teste',
    objects: [
      { id: 'Chegada', type: 'Criar', properties: { Intervalo: 1 } },
      { id: 'Reg', type: 'Registar', properties: { Tipo: 'Expressao', Nome: 'X', Expressao: x } },
      { id: 'Fim', type: 'Eliminar' },
    ],
    links: [
      { from: 'Chegada', to: 'Reg' },
      { from: 'Reg', to: 'Fim' },
    ],
    ...extra,
  };
}
const run = (m: Model, replication = 0) => runReplication(m, { length: 2000, seed: 5, replication });

describe('valores iniciais por função', () => {
  it('uma variável usa parâmetros, outras variáveis e capacidades, por qualquer ordem', () => {
    const m = model('A', {
      parameters: { P: { default: 4 } },
      variables: { A: 'B * 2 + CR(R)', B: 'P + 1' },
      resources: { R: { capacity: 'B' } },
    });
    expect(validateModel(m, BASE_LIBRARY)).toEqual([]);
    expect(run(m)['X.Media']).toBe(15);
  });

  it('uma variável aleatória tem um só valor por réplica, diferente entre réplicas', () => {
    const m = model('V', { variables: { V: 'UNIF(0, 10)' } });
    const a = run(m, 0);
    const b = run(m, 1);
    expect(a['X.Minimo']).toBe(a['X.Maximo']);
    expect(a['X.Media']).toBeGreaterThan(0);
    expect(b['X.Media']).not.toBe(a['X.Media']);
    expect(run(m, 0)['X.Media']).toBe(a['X.Media']);
  });

  it('um atributo é sorteado para cada entidade e pode usar outros atributos, variáveis e o tempo', () => {
    const r = run(model('Peso', { attributes: { Peso: 'UNIF(0, 10)' } }));
    expect(r['X.Media']).toBeCloseTo(5, 0);
    expect(r['X.Minimo']).toBeLessThan(0.5);
    expect(r['X.Maximo']).toBeGreaterThan(9.5);
    const s = run(model('Dobro - 2 * Peso - V - createTime', { variables: { V: 3 }, attributes: { Dobro: 'Peso * 2 + V + TNOW', Peso: 'UNIF(0, 10)' } }));
    expect(s['X.Maximo']).toBeCloseTo(0, 9);
    expect(s['X.Minimo']).toBeCloseTo(0, 9);
  });

  it('recusa nomes desconhecidos, atributos em variáveis e círculos', () => {
    const m = model('1', { variables: { A: 1, B: 'A' }, attributes: { C: 'D', D: 2 }, resources: { R: { capacity: 'B' } } });
    const v = (name: string, x: string) => checkInitialValue(m, BASE_LIBRARY, 'variables', name, x);
    expect(v('A', 'Nada + 1')).toContain('nome desconhecido');
    expect(v('A', 'D + 1')).toContain('não pode usar D');
    expect(v('A', 'B + 1')).toContain('círculo');
    expect(v('A', 'CR(R)')).toContain('círculo');
    expect(v('A', 'UNIF(1)')).toContain('UNIF recebe 2');
    expect(v('A', 'UNIF(1, 2)')).toBeNull();
    expect(checkInitialValue(m, BASE_LIBRARY, 'attributes', 'D', 'C')).toContain('círculo');
    expect(checkInitialValue(m, BASE_LIBRARY, 'attributes', 'D', 'A * NEF(Fila_Reg)')).toBeNull();
    setData(m, 'variables', 'A', 'B');
    expect(validateModel(m, BASE_LIBRARY).join()).toContain('círculo');
  });

  it('a capacidade de um recurso pode ser uma função, calculada uma vez por réplica', () => {
    const m = model('CR(R)', { parameters: { P: { default: 4 } }, variables: { V: 'P + 1' }, resources: { R: { capacity: 'V * 2' } } });
    expect(run(m)['X.Media']).toBe(10);
    m.resources!.R.capacity = 'round(UNIF(1, 100))';
    const a = run(m, 0);
    expect(a['X.Minimo']).toBe(a['X.Maximo']);
    expect(run(m, 1)['X.Media']).not.toBe(a['X.Media']);
    expect(run(m, 0)['X.Media']).toBe(a['X.Media']);
    m.resources!.R.capacity = 'P - 10';
    expect(() => run(m)).toThrow('a capacidade calculada foi -6');
  });

  it('a capacidade recusa atributos e círculos', () => {
    const m = model('1', { variables: { V: 'CR(R)' }, attributes: { C: 1 }, resources: { R: { capacity: 1 } } });
    const c = (x: string) => checkInitialValue(m, BASE_LIBRARY, 'resources', 'R', x);
    expect(c('C + 1')).toBe('a capacidade não pode usar C, que é de cada entidade');
    expect(c('V')).toContain('círculo');
    expect(c('Nada')).toContain('nome desconhecido');
    expect(c('round(TRIA(1, 2, 4))')).toBeNull();
  });

  it('mudar o nome acompanha as funções e o uso é indicado', () => {
    const m = model('1', { parameters: { P: { default: 1 } }, resources: { R: { capacity: { param: 'P' } } } });
    addData(m, 'variables', 'A', 'P * 2');
    addData(m, 'attributes', 'C', 'A + 1');
    expect(dataUsage(m, 'A')).toEqual(['C']);
    expect(parameterUsage(m, 'P')).toEqual(['R', 'A']);
    renameData(m, 'variables', 'A', 'Z');
    renameParameter(m, 'P', 'Q');
    expect(m.attributes).toEqual({ C: 'Z + 1' });
    expect(m.variables).toEqual({ Z: 'Q * 2' });
    expect(validateModel(m, BASE_LIBRARY)).toEqual([]);
  });

  it('as Experiências aceitam uma função como valor de uma variável', () => {
    const m = model('V', { variables: { V: 'UNIF(0, 1)', W: 2 } });
    expect(listParameters(m).filter((p) => p.group === 'var').map((p) => p.kind)).toEqual(['expression', 'number']);
    const s = applyScenario(m, { id: 's', name: 's', values: { 'var:V': '7', 'var:W': 'V + 1' } });
    expect(s.variables).toEqual({ V: 7, W: 'V + 1' });
  });
});
