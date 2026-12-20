import { describe, expect, it } from 'vitest';
import { applyStep, runFlowTrace, type EntityView } from '../src/app/flowTrace';
import { Simulation, validateModel, BASE_LIBRARY, type Link, type Model, type ObjectInstance, type TraceEvent } from '../src/engine';

const model = (objects: ObjectInstance[], links: Link[]): Model => ({ format: 'research4des-model', formatVersion: 1, name: 't', objects, links });

/** Corre o modelo até t e devolve todos os acontecimentos. */
function events(m: Model, until: number, seed = 1): TraceEvent[] {
  expect(validateModel(m, BASE_LIBRARY)).toEqual([]);
  const out: TraceEvent[] = [];
  const sim = new Simulation(m, { seed, trace: (e) => out.push(e) });
  sim.start(0);
  sim.advanceTo(until);
  return out;
}
const count = (ev: TraceEvent[], kind: TraceEvent['kind'], object?: string) =>
  ev.filter((e) => e.kind === kind && (object === undefined || e.object === object)).length;

/** Cada entidade sai de cada bloco no máximo uma vez. */
function leavesOncePerBlock(ev: TraceEvent[]): void {
  const seen = new Set<string>();
  for (const e of ev.filter((x) => x.kind === 'leave')) {
    const k = `${e.entity}@${e.object}`;
    expect(seen.has(k), `a entidade ${e.entity} saiu duas vezes de ${e.object}`).toBe(false);
    seen.add(k);
  }
}

const duplicar = (copias: unknown, chegadas = 5): Model =>
  model(
    [
      { id: 'C', type: 'Criar', properties: { Intervalo: 10, MaximoChegadas: chegadas } },
      { id: 'S', type: 'Separar', properties: { Acao: 'Duplicar', Copias: copias as string } },
      { id: 'A', type: 'Atribuir', properties: { Atribuicoes: [{ kind: 'attribute', target: 'Figura', value: 3 }] } },
      { id: 'O', type: 'Eliminar' },
      { id: 'K', type: 'Eliminar' },
    ],
    [{ from: 'C', to: 'S' }, { from: 'S', fromPort: 'Original', to: 'O' }, { from: 'S', fromPort: 'Copias', to: 'A' }, { from: 'A', to: 'K' }],
  );

describe('Separar: Duplicar', () => {
  it('N cópias por entidade, cada uma com número próprio e uma só passagem por cada bloco', () => {
    const ev = events(duplicar(4), 100);
    expect(count(ev, 'create', 'C')).toBe(5);
    expect(count(ev, 'create', 'S')).toBe(20);
    expect(count(ev, 'destroy', 'O')).toBe(5);
    expect(count(ev, 'destroy', 'K')).toBe(20);
    const ids = ev.filter((e) => e.kind === 'create').map((e) => e.entity);
    expect(new Set(ids).size).toBe(ids.length);
    leavesOncePerBlock(ev);
    // cada cópia sai uma vez do Separar e uma vez do Atribuir
    for (const id of ev.filter((e) => e.kind === 'create' && e.object === 'S').map((e) => e.entity)) {
      expect(ev.filter((e) => e.entity === id && e.kind === 'leave').map((e) => e.object)).toEqual(['S', 'A']);
    }
  });

  it('Round(Unif(150,250)) cópias: entre 150 e 250 por entidade, sem duplicados', () => {
    const ev = events(duplicar('Round(Unif(150,250))', 20), 1000);
    const perArrival = count(ev, 'create', 'S') / 20;
    expect(perArrival).toBeGreaterThanOrEqual(150);
    expect(perArrival).toBeLessThanOrEqual(250);
    expect(count(ev, 'destroy', 'K')).toBe(count(ev, 'create', 'S'));
    leavesOncePerBlock(ev);
  });

  it('0 cópias: só sai a original', () => {
    const ev = events(duplicar(0), 100);
    expect(count(ev, 'create', 'S')).toBe(0);
    expect(count(ev, 'destroy', 'O')).toBe(5);
  });

  it('as cópias herdam os atributos e a figura muda depois do Atribuir', () => {
    const ev = events(duplicar(2), 100);
    expect(ev.filter((e) => e.kind === 'leave' && e.object === 'S').every((e) => e.picture === 1)).toBe(true);
    expect(ev.filter((e) => e.kind === 'leave' && e.object === 'A').every((e) => e.picture === 3)).toBe(true);
  });
});

describe('Separar: Desfazer', () => {
  it('devolve as entidades do lote, cada uma uma vez', () => {
    const m = model(
      [
        { id: 'C', type: 'Criar', properties: { Intervalo: 1, MaximoChegadas: 12 } },
        { id: 'J', type: 'Juntar', properties: { Tamanho: 3 } },
        { id: 'S', type: 'Separar' },
        { id: 'E', type: 'Eliminar' },
      ],
      [{ from: 'C', to: 'J' }, { from: 'J', to: 'S' }, { from: 'S', to: 'E' }],
    );
    const ev = events(m, 100);
    expect(count(ev, 'destroy', 'E')).toBe(12);
    const ids = ev.filter((e) => e.kind === 'destroy').map((e) => e.entity);
    expect(new Set(ids).size).toBe(12);
    leavesOncePerBlock(ev);
  });

  it('lotes dentro de lotes: cada Separar desfaz um nível', () => {
    const m = model(
      [
        { id: 'C', type: 'Criar', properties: { Intervalo: 1, MaximoChegadas: 8 } },
        { id: 'J1', type: 'Juntar', properties: { Tamanho: 2 } },
        { id: 'J2', type: 'Juntar', properties: { Tamanho: 2 } },
        { id: 'S2', type: 'Separar' },
        { id: 'S1', type: 'Separar' },
        { id: 'E', type: 'Eliminar' },
      ],
      [{ from: 'C', to: 'J1' }, { from: 'J1', to: 'J2' }, { from: 'J2', to: 'S2' }, { from: 'S2', to: 'S1' }, { from: 'S1', to: 'E' }],
    );
    const ev = events(m, 100);
    expect(count(ev, 'leave', 'S2')).toBe(4); // 2 lotes de 2 lotes
    expect(count(ev, 'destroy', 'E')).toBe(8);
    leavesOncePerBlock(ev);
  });
});

describe('Separar no Verificar fluxo', () => {
  it('a entidade percorre a ligação uma só vez (entrar continua o movimento da saída)', () => {
    const t = runFlowTrace(duplicar(3, 1));
    const ents = new Map<number, EntityView>();
    t.steps.forEach((s, i) => {
      const before = ents.get(s.entity!);
      applyStep(ents, s, i);
      if (s.kind === 'enter' && before?.status === 'move') expect(ents.get(s.entity!)!.changedAt).toBe(before.changedAt);
    });
  });

  it('a cor (figura) acompanha a entidade', () => {
    const t = runFlowTrace(duplicar(2, 1));
    const ents = new Map<number, EntityView>();
    t.steps.forEach((s, i) => applyStep(ents, s, i));
    const copies = t.steps.filter((s) => s.kind === 'create' && s.object === 'S').map((s) => s.entity!);
    for (const id of copies) expect(ents.get(id)!.picture).toBe(3);
    const original = t.steps.find((s) => s.kind === 'create' && s.object === 'C')!.entity!;
    expect(ents.get(original)!.picture).toBe(1);
  });
});
