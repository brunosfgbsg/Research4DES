import { describe, expect, it } from 'vitest';
import { DEFAULT_SEED_STATE, RandomStream, seedState } from '../src/engine/rng';

describe('MRG32k3a', () => {
  it('reproduz o primeiro número da implementação de referência', () => {
    expect(new RandomStream().next()).toBeCloseTo(0.1270111220465, 12);
  });
  it('salta para o stream seguinte como o RngStreams de L\'Ecuyer', () => {
    expect(RandomStream.create(DEFAULT_SEED_STATE, 1, 0).state).toEqual([
      3692455944, 1366884236, 2968912127, 335948734, 4161675175, 475798818,
    ]);
  });
  it('streams e substreams diferentes dão sequências diferentes; iguais dão iguais', () => {
    const base = seedState(42);
    const a = RandomStream.create(base, 2, 3).next();
    expect(RandomStream.create(base, 2, 3).next()).toBe(a);
    expect(RandomStream.create(base, 2, 4).next()).not.toBe(a);
    expect(RandomStream.create(base, 3, 3).next()).not.toBe(a);
  });
  it('gera valores em ]0,1[ com média próxima de 0.5', () => {
    const r = new RandomStream(seedState(7));
    let s = 0;
    const n = 100_000;
    for (let i = 0; i < n; i++) {
      const u = r.next();
      expect(u > 0 && u < 1).toBe(true);
      s += u;
    }
    expect(s / n).toBeCloseTo(0.5, 2);
  });
});
