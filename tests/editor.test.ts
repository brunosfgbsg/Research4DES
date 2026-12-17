import { describe, expect, it } from 'vitest';
import { EditorStore } from '../src/app/editorStore';
import {
  addLink,
  addObject,
  newModel,
  parameterUsage,
  parseModel,
  parseScalar,
  ports,
  removeObject,
  removeParameter,
  renameObject,
  renameParameter,
  setParameter,
  setProperty,
} from '../src/app/modelOps';
import { LINE2_MODEL, MMC_MODEL, runExperiment, validateModel, BASE_LIBRARY } from '../src/engine';

const memStorage = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

describe('operações de edição', () => {
  it('monta um modelo do zero que corre', () => {
    const m = newModel('Teste');
    const s = addObject(m, 'Source', 0, 0);
    const p = addObject(m, 'Server', 200, 0);
    const k = addObject(m, 'Sink', 400, 0);
    expect([s, p, k]).toEqual(['Source1', 'Server1', 'Sink1']);
    expect(addLink(m, s, p)).toBeNull();
    expect(addLink(m, p, k)).toBeNull();
    setParameter(m, 'Media', { default: 0.5 });
    setProperty(m, p, 'ProcessingTime', { dist: 'exponential', mean: { param: 'Media' } });
    expect(validateModel(m, BASE_LIBRARY)).toEqual([]);
    const r = runExperiment(m, { length: 5000, replications: 3, seed: 1 });
    expect(r.summary['Server1.Utilizacao'].mean).toBeCloseTo(0.5, 1);
  });

  it('recusa ligações impossíveis', () => {
    const m = newModel();
    addObject(m, 'Source', 0, 0);
    addObject(m, 'Sink', 0, 0);
    expect(addLink(m, 'Sink1', 'Source1')).toMatch(/não tem saída/);
    expect(addLink(m, 'Source1', 'Source1')).toMatch(/si próprio/);
    expect(addLink(m, 'Source1', 'Sink1')).toBeNull();
    expect(addLink(m, 'Source1', 'Sink1')).toMatch(/já existe/);
    expect(ports(m, 'Source')).toEqual({ input: false, output: true });
    expect(ports(m, 'Sink')).toEqual({ input: true, output: false });
  });

  it('renomear e apagar objetos atualiza as ligações', () => {
    const m = JSON.parse(JSON.stringify(MMC_MODEL));
    expect(renameObject(m, 'Posto', 'Balcao')).toBeNull();
    expect(m.links.map((l: { to: string }) => l.to)).toContain('Balcao');
    expect(renameObject(m, 'Balcao', 'Saida')).toMatch(/Já existe/);
    expect(renameObject(m, 'Balcao', '1x')).toMatch(/só pode ter/);
    removeObject(m, 'Balcao');
    expect(m.links).toHaveLength(0);
  });

  it('renomear e apagar parâmetros atualiza as referências', () => {
    const m = JSON.parse(JSON.stringify(MMC_MODEL));
    expect(renameParameter(m, 'Servidores', 'Operadores')).toBeNull();
    expect(parameterUsage(m, 'Operadores')).toEqual(['Posto']);
    removeParameter(m, 'Operadores');
    expect(m.objects[1].properties.Capacity).toBe(1);
    expect(validateModel(m, BASE_LIBRARY)).toEqual([]);
  });

  it('interpreta números e nomes de parâmetros', () => {
    const m = JSON.parse(JSON.stringify(MMC_MODEL));
    expect(parseScalar('2,5', m)).toBe(2.5);
    expect(parseScalar('Servidores', m)).toEqual({ param: 'Servidores' });
    expect(parseScalar('', m)).toBeNull();
    expect(parseScalar('abc', m)).toBeInstanceOf(Error);
  });

  it('abre ficheiros de modelo e recusa outros', () => {
    expect(parseModel(JSON.stringify(LINE2_MODEL)).name).toBe(LINE2_MODEL.name);
    expect(() => parseModel('{}')).toThrow(/não é um modelo/);
    expect(() => parseModel('x')).toThrow(/JSON/);
  });

  it('o exemplo da linha com dois postos corre', () => {
    const r = runExperiment(LINE2_MODEL, { length: 20000, warmup: 2000, replications: 3, seed: 1 });
    expect(r.summary['Posto1.Utilizacao'].mean).toBeGreaterThan(0.6);
    expect(r.summary['Inspecao.Processadas'].mean).toBeGreaterThan(r.summary['Saida.Destruidas'].mean);
  });
});

describe('estado do editor', () => {
  it('desfaz, refaz e grava automaticamente', () => {
    const storage = memStorage();
    const s = new EditorStore(storage);
    const n = s.model.objects.length;
    s.edit((m) => void addObject(m, 'Server', 0, 0));
    expect(s.model.objects.length).toBe(n + 1);
    s.undo();
    expect(s.model.objects.length).toBe(n);
    s.redo();
    expect(s.model.objects.length).toBe(n + 1);
    expect(new EditorStore(storage).model.objects.length).toBe(n + 1);
  });

  it('uma edição com erro não altera o modelo', () => {
    const s = new EditorStore(memStorage());
    const before = JSON.stringify(s.model);
    const err = s.edit((m) => renameObject(m, 'Posto', 'Saida'));
    expect(err).toMatch(/Já existe/);
    expect(JSON.stringify(s.model)).toBe(before);
    expect(s.canUndo).toBe(false);
  });
});

import { copyTypeForObject, deriveTypeForObject, processOrigin, removeProcess, removeType, renameType, setProcess, setTypeProperty, typeUsage } from '../src/app/modelOps';

describe('tipos do modelo', () => {
  it('derivar, substituir um processo e voltar ao herdado', () => {
    const m = JSON.parse(JSON.stringify(MMC_MODEL));
    expect(deriveTypeForObject(m, 'Posto', 'Posto')).toBeNull(); // nome livre (é objeto, não tipo)
    expect(m.objects[1].type).toBe('Posto');
    expect(processOrigin(m, 'Posto', 'OnEntered')).toBe('inherited');
    setProcess(m, 'Posto', 'OnEntered', [{ step: 'seize' }, { step: 'delay', time: 0.2 }, { step: 'release' }, { step: 'transfer' }]);
    expect(processOrigin(m, 'Posto', 'OnEntered')).toBe('overridden');
    const r = runExperiment(m, { length: 10000, replications: 2, seed: 1 });
    expect(r.summary['Posto.Utilizacao'].mean).toBeCloseTo(0.2, 1);
    removeProcess(m, 'Posto', 'OnEntered');
    expect(processOrigin(m, 'Posto', 'OnEntered')).toBe('inherited');
  });

  it('copiar cria um tipo independente; renomear e apagar respeitam o uso', () => {
    const m = JSON.parse(JSON.stringify(MMC_MODEL));
    expect(copyTypeForObject(m, 'Posto', 'Server')).toMatch(/Já existe/);
    expect(copyTypeForObject(m, 'Posto', 'Balcao')).toBeNull();
    expect(processOrigin(m, 'Balcao', 'OnEntered')).toBe('own');
    expect(setTypeProperty(m, 'Balcao', 'Custo', { default: 10 })).toBeNull();
    expect(renameType(m, 'Balcao', 'Guiche')).toBeNull();
    expect(m.objects[1].type).toBe('Guiche');
    expect(typeUsage(m, 'Guiche').objects).toEqual(['Posto']);
    expect(removeType(m, 'Guiche')).toMatch(/ainda está a ser usado/);
    expect(validateModel(m, BASE_LIBRARY)).toEqual([]);
  });
});
