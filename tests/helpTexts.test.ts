import { afterEach, describe, expect, it } from 'vitest';
import { BLOCK_HELP, blockEntries, FIELD_HELP, FUNC_HELP, functionGroups, PROP_HELP, propHelp } from '../src/app/helpTexts';
import { setLang } from '../src/app/i18n';
import { BASE_LIBRARY, compile, FUNCTION_HELP } from '../src/engine';

describe('textos de ajuda', () => {
  afterEach(() => setLang('pt'));

  it('todos os blocos têm descrição', () => {
    for (const b of BASE_LIBRARY) expect(BLOCK_HELP, b.name).toHaveProperty(b.name);
    expect(blockEntries()).toHaveLength(BASE_LIBRARY.filter((b) => b.group === 'fluxo').length);
  });

  it('todas as propriedades de todos os blocos têm texto próprio', () => {
    for (const b of BASE_LIBRARY)
      for (const k of Object.keys(b.properties ?? {})) expect(`${b.name}.${k}` in PROP_HELP || `*.${k}` in PROP_HELP, `${b.name}.${k}`).toBe(true);
  });

  it('não há textos para propriedades que já não existem', () => {
    for (const key of Object.keys(PROP_HELP)) {
      const [type, prop] = key.split('.');
      expect(BASE_LIBRARY.some((b) => (type === '*' || b.name === type) && prop in (b.properties ?? {})), key).toBe(true);
    }
  });

  it('todas as funções das expressões estão explicadas', () => {
    expect(Object.keys(FUNC_HELP).sort()).toEqual(Object.keys(FUNCTION_HELP).sort());
    const uses = functionGroups().flatMap((g) => g.items.map((i) => i.use.split('(')[0]));
    for (const f of Object.keys(FUNCTION_HELP)) expect(uses).toContain(f);
    // os operadores que a ajuda e o construtor mostram são aceites
    expect(() => compile("if(entityType == 'Cliente' and 7 % 3 <> 2, 2 ^ 3, createTime)")).not.toThrow();
  });

  it('um tipo derivado usa a ajuda do tipo pai; uma propriedade própria usa a sua descrição', () => {
    expect(propHelp(['Criar', 'MeuCriar1'], 'Lote')).toBe(PROP_HELP['Criar.Lote'][0]);
    expect(propHelp(['MeuTipo'], 'Cor', { default: 1, description: 'Cor da peça.' })).toBe('Cor da peça.');
    expect(propHelp(['MeuTipo'], 'Cor')).not.toBe('');
  });

  it('todos os textos existem nas duas línguas', () => {
    for (const x of [...Object.values(BLOCK_HELP), ...Object.values(PROP_HELP), ...Object.values(FIELD_HELP), ...Object.values(FUNC_HELP).map((f) => f.text)]) {
      expect(x[0].length).toBeGreaterThan(5);
      expect(x[1]).not.toBe(x[0]);
    }
    setLang('en');
    expect(propHelp(['Criar'], 'Lote')).toBe(PROP_HELP['Criar.Lote'][1]);
  });
});
