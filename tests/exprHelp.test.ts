import { describe, expect, it } from 'vitest';
import { describeElement, elementAt } from '../src/app/exprHelp';
import { BANK_MODEL, MATH_FUNCS, QUEUE_FUNCS, RANDOM_FUNCS, RESOURCE_FUNCS, type Model } from '../src/engine';

describe('explicação no construtor de expressões', () => {
  it('encontra o elemento junto ao cursor, ou a função à volta', () => {
    const src = 'if(NEF(Fila_X) > 5, 1, 0)';
    expect(elementAt(src, 1)).toBe('if');
    expect(elementAt(src, 4)).toBe('NEF');
    expect(elementAt(src, 7, 13)).toBe('Fila_X');
    expect(elementAt(src, 15)).toBe('>');
    expect(elementAt(src, 21)).toBe('if');
    expect(elementAt(src, src.length)).toBeNull();
    expect(elementAt('UNIF(0, 1)', 5, 9)).toBe('UNIF');
    expect(elementAt('(2 + (3', 7)).toBeNull();
    expect(elementAt('', 0)).toBeNull();
  });

  it('explica todas as funções e operadores do construtor', () => {
    const ops = ['+', '-', '*', '/', '^', '==', '<>', '<', '<=', '>', '>=', 'and', 'or', 'not'];
    for (const s of [...RANDOM_FUNCS, ...QUEUE_FUNCS, ...RESOURCE_FUNCS, ...MATH_FUNCS, ...ops, 'TNOW', 'createTime', 'entityType', 'Figura'])
      expect(describeElement(BANK_MODEL, s)?.text, s).toBeTruthy();
    expect(describeElement(BANK_MODEL, 'unif')?.use).toContain('UNIF');
  });

  it('explica os nomes do modelo', () => {
    const m: Model = { ...BANK_MODEL, variables: { V: 'UNIF(0, 1)' }, attributes: { A: 1 } };
    const text = (e: string) => describeElement(m, e)?.text;
    expect(text('Fila_Atendimento')).toContain('bloco Atendimento');
    expect(text('Caixa')).toContain('NRL(Caixa)');
    expect(text('NumeroCaixas')).toContain('Valor atual: 2');
    expect(text('V')).toContain('UNIF(0, 1)');
    expect(text('A')).toContain('cada entidade');
    expect(text('Nada')).toBeUndefined();
  });
});
