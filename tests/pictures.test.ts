import { describe, expect, it } from 'vitest';
import {
  BASE_LIBRARY,
  ENTITY_PICTURES,
  knownNames,
  pictureFor,
  Simulation,
  validateModel,
  type Model,
  type TraceEvent,
} from '../src/engine';

const model = (value: unknown, variables?: Record<string, number>): Model =>
  ({
    format: 'research4des-model',
    formatVersion: 1,
    name: 'Figuras',
    variables,
    objects: [
      { id: 'Chegada', type: 'Criar', properties: { Intervalo: 1 }, position: { x: 0, y: 0 } },
      { id: 'Pintar', type: 'Atribuir', properties: { Atribuicoes: [{ kind: 'attribute', target: 'Figura', value }, ...(variables ? [{ kind: 'variable', target: 'n', value: 'n + 1' }] : [])] }, position: { x: 200, y: 0 } },
      { id: 'Saida', type: 'Eliminar', position: { x: 400, y: 0 } },
    ],
    links: [
      { from: 'Chegada', to: 'Pintar' },
      { from: 'Pintar', to: 'Saida' },
    ],
  }) as Model;

const trace = (m: Model, until: number) => {
  const ev: TraceEvent[] = [];
  const sim = new Simulation(m, { seed: 1, trace: (e) => ev.push(e) });
  sim.start(0);
  sim.advanceTo(until);
  return ev;
};

describe('atributo Figura', () => {
  it('há 8 figuras com números 1 a 8 e cores diferentes', () => {
    expect(ENTITY_PICTURES.map((p) => p.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(new Set(ENTITY_PICTURES.map((p) => p.color)).size).toBe(8);
  });

  it('valores fora de 1 a 8 dão a volta', () => {
    expect(pictureFor(9).id).toBe(1);
    expect(pictureFor(0).id).toBe(8);
    expect(pictureFor(2.4).id).toBe(2);
    expect(pictureFor('x').id).toBe(1);
  });

  it('todas as entidades nascem com Figura 1 e o Atribuir muda-a', () => {
    const ev = trace(model(4), 3.5);
    const created = ev.filter((e) => e.kind === 'create');
    expect(created.length).toBeGreaterThan(0);
    for (const e of created) expect(e.picture).toBe(1);
    const left = ev.filter((e) => e.kind === 'leave' && e.object === 'Pintar');
    expect(left.length).toBeGreaterThan(0);
    for (const e of left) expect(e.picture).toBe(4);
  });

  it('a figura pode vir de uma variável (contador que percorre as cores)', () => {
    const m = model('n', { n: 1 });
    expect(validateModel(m, BASE_LIBRARY)).toEqual([]);
    const pics = trace(m, 10.5)
      .filter((e) => e.kind === 'leave' && e.object === 'Pintar')
      .map((e) => e.picture);
    expect(pics.slice(0, 9)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 1]);
  });

  it('Figura é um nome conhecido nas expressões', () => {
    expect(knownNames(model(1)).values.has('Figura')).toBe(true);
  });
});

describe('tipo de atribuição no Atribuir', () => {
  const base = (list: unknown[], variables?: Record<string, number>) => {
    const m = model(1, variables);
    m.objects[1].properties = { Atribuicoes: list as never };
    return m;
  };
  it('variável tem de existir; atributo não pode ter o nome de uma variável', () => {
    expect(validateModel(base([{ kind: 'variable', target: 'x', value: 1 }]), BASE_LIBRARY).join()).toMatch(/variável global "x" não existe/);
    expect(validateModel(base([{ kind: 'attribute', target: 'x', value: 1 }], { x: 0 }), BASE_LIBRARY).join()).toMatch(/"x" é uma variável global/);
    expect(validateModel(base([{ kind: 'attribute', target: 'createTime', value: 1 }]), BASE_LIBRARY).join()).toMatch(/do sistema/);
    expect(validateModel(base([{ kind: 'variable', target: 'x', value: 'x + 1' }], { x: 0 }), BASE_LIBRARY)).toEqual([]);
  });
  it('a variável é global e o atributo é de cada entidade', () => {
    const m = base([{ kind: 'variable', target: 'total', value: 'total + 1' }, { kind: 'attribute', target: 'ordem', value: 'total' }], { total: 0 });
    const sim = new Simulation(m, { seed: 1 });
    sim.start(0);
    sim.advanceTo(5.5);
    expect((sim as unknown as { vars: Record<string, number> }).vars.total).toBe(6);
  });
  it('modelos antigos sem tipo continuam a funcionar', () => {
    const m = base([{ target: 'total', value: 'total + 1' }, { target: 'ordem', value: 1 }], { total: 0 });
    expect(validateModel(m, BASE_LIBRARY)).toEqual([]);
    const sim = new Simulation(m, { seed: 1 });
    sim.start(0);
    sim.advanceTo(5.5);
    expect((sim as unknown as { vars: Record<string, number> }).vars.total).toBe(6);
  });
});
