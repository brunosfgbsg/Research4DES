import { describe, expect, it } from 'vitest';
import { compile, references, type ExprContext } from '../src/engine/expressions';
import { RandomStream } from '../src/engine/rng';

const ctx = (names: Record<string, number | string> = {}): ExprContext => {
  const rng = new RandomStream();
  return {
    now: () => 10,
    rng: () => rng,
    name: (id) => {
      if (id in names) return names[id];
      throw new Error(`desconhecido ${id}`);
    },
    queueStat: (fn, q) => (fn === 'NEF' && q === 'Fila_A' ? 7 : 0),
    resourceStat: (fn, r) => (fn === 'CR' && r === 'Caixa' ? 2 : 0),
  };
};
const ev = (s: string, n?: Record<string, number | string>) => compile(s)(ctx(n));

describe('expressões', () => {
  it('aritmética, precedência e potência', () => {
    expect(ev('1 + 2 * 3')).toBe(7);
    expect(ev('(1 + 2) * 3')).toBe(9);
    expect(ev('2 ^ 3 ^ 2')).toBe(512);
    expect(ev('-2 ^ 2')).toBe(-4);
    expect(ev('7 % 3')).toBe(1);
    expect(ev('1,5 + 1')).toBe(2.5);
  });
  it('vírgula dentro de uma função separa argumentos; nomes de funções sem distinção de maiúsculas', () => {
    for (let i = 0; i < 50; i++) {
      const x = ev('Round(Unif(150,250))') as number;
      expect(Number.isInteger(x)).toBe(true);
      expect(x).toBeGreaterThanOrEqual(150);
      expect(x).toBeLessThanOrEqual(250);
    }
    expect(ev('MAX(1,5)')).toBe(5);
    expect(ev('max(1,5 , 2)')).toBe(5);
    expect(ev('(1,5) * 2')).toBe(3);
    expect(() => compile('Foo(1)')).toThrow(/desconhecida/);
  });
  it('comparações, lógica e if', () => {
    expect(ev('3 > 2 and not (1 == 2)')).toBe(1);
    expect(ev('0 or 0')).toBe(0);
    expect(ev("if(x >= 5, 'cheia', 'livre')", { x: 6 })).toBe('cheia');
    expect(ev("entityType == 'Urgente'", { entityType: 'Urgente' })).toBe(1);
  });
  it('funções matemáticas, TNOW e estado do sistema', () => {
    expect(ev('max(1, 5, 3) + min(4, 2)')).toBe(7);
    expect(ev('round(2.6) + floor(2.6) + ceil(2.1) + abs(-1)')).toBe(9);
    expect(ev('sqrt(16) + ln(exp(2)) + log10(100)')).toBeCloseTo(8, 12);
    expect(ev('TNOW * 2')).toBe(20);
    expect(ev('NEF(Fila_A) > 5')).toBe(1);
    expect(ev('CR(Caixa)')).toBe(2);
  });
  it('aleatórias dentro dos limites', () => {
    for (let i = 0; i < 100; i++) {
      const u = ev('UNIF(2, 3)') as number;
      expect(u >= 2 && u <= 3).toBe(true);
      const t = ev('TRIA(1, 2, 4)') as number;
      expect(t >= 1 && t <= 4).toBe(true);
    }
  });
  it('erros de escrita e referências', () => {
    expect(() => compile('1 +')).toThrow(/incompleta/);
    expect(() => compile('FOO(1)')).toThrow(/desconhecida/);
    expect(() => compile('EXPO(1, 2)')).toThrow(/argumento/);
    expect(() => compile('NEF(1)')).toThrow(/fila/);
    const r = references('Contador + NEF(Fila_X) * NRO(Caixa) + UNIF(a, 2)');
    expect([...r.names].sort()).toEqual(['Contador', 'a']);
    expect([...r.queues]).toEqual(['Fila_X']);
    expect([...r.resources]).toEqual(['Caixa']);
  });
});
