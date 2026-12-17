import { describe, expect, it } from 'vitest';
import { normalInv, sample, theoreticalMean, type DistSpec } from '../src/engine/distributions';
import { RandomStream, seedState } from '../src/engine/rng';

const specs: DistSpec[] = [
  { dist: 'constant', value: 3 },
  { dist: 'uniform', min: 2, max: 6 },
  { dist: 'exponential', mean: 2 },
  { dist: 'triangular', min: 1, mode: 2, max: 6 },
  { dist: 'normal', mean: 10, std: 2 },
  { dist: 'lognormal', mean: 5, std: 2 },
  { dist: 'erlang', mean: 4, k: 3 },
  { dist: 'gamma', shape: 2.5, scale: 1.5 },
  { dist: 'gamma', shape: 0.5, scale: 2 },
  { dist: 'weibull', shape: 2, scale: 3 },
  { dist: 'discrete', values: [1, 2, 5], probs: [0.2, 0.5, 0.3] },
];

describe('distribuições', () => {
  it('normalInv é a inversa da normal padrão', () => {
    expect(normalInv(0.975)).toBeCloseTo(1.959964, 5);
    expect(normalInv(0.5)).toBeCloseTo(0, 9);
    expect(normalInv(0.001)).toBeCloseTo(-3.090232, 5);
  });
  for (const spec of specs) {
    it(`média amostral de ${spec.dist} perto da teórica`, () => {
      const r = new RandomStream(seedState(123));
      const n = 200_000;
      let s = 0;
      for (let i = 0; i < n; i++) s += sample(spec, r);
      const m = theoreticalMean(spec);
      expect(Math.abs(s / n - m)).toBeLessThan(0.01 * Math.max(1, m));
    });
  }
});
