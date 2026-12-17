import { describe, expect, it } from 'vitest';
import { compareVersions } from '../src/app/version';

describe('compareVersions', () => {
  it('ordena pelo último número e passa o "vai um" para a esquerda', () => {
    const seq = ['0.0.1', '0.0.2', '0.0.9', '0.1.0', '0.1.1', '0.9.9', '1.0.0'];
    for (let i = 1; i < seq.length; i++) {
      expect(compareVersions(seq[i], seq[i - 1])).toBeGreaterThan(0);
    }
  });
  it('aceita prefixo v e considera iguais as mesmas versões', () => {
    expect(compareVersions('v0.0.3', '0.0.3')).toBe(0);
  });
});
