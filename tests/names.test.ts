import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../src/app/i18n';
import { addObject, newModel } from '../src/app/modelOps';

describe('nomes dos blocos novos na língua da interface', () => {
  afterEach(() => setLang('pt'));

  it('em português ficam como estão', () => {
    const m = newModel();
    expect(addObject(m, 'Criar', 0, 0)).toBe('Criar1');
    expect(addObject(m, 'Processo', 0, 0)).toBe('Processo1');
    expect(m.resources).toHaveProperty('Recurso_Processo1');
    expect(m.objects[0].properties?.TipoEntidade).toBeUndefined();
  });

  it('em inglês os nomes e os textos por omissão ficam em inglês', () => {
    setLang('en');
    const m = newModel();
    expect(addObject(m, 'Criar', 0, 0)).toBe('Create1');
    expect(addObject(m, 'Sincronizar', 0, 0)).toBe('Match1');
    expect(addObject(m, 'Processo', 0, 0)).toBe('Process1');
    expect(m.resources).toHaveProperty('Resource_Process1');
    expect(m.objects[0].properties?.TipoEntidade).toBe('Customer');
    addObject(m, 'Decidir', 0, 0);
    addObject(m, 'Atribuir', 0, 0);
    addObject(m, 'Registar', 0, 0);
    const props = (id: string) => m.objects.find((o) => o.id === id)!.properties!;
    expect((props('Decide1').Ramos as { name: string }[])[0].name).toBe('Branch1');
    expect((props('Assign1').Atribuicoes as { target: string }[])[0].target).toBe('Attribute1');
    expect(props('Record1').Nome).toBe('Statistic1');
  });
});
