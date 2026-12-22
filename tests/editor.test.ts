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
    // o Criar guarda o número de entidades por chegada (propriedade Lote)
    const old = parseModel(JSON.stringify({
      format: 'research4des-model', formatVersion: 1, name: 'v',
      objects: [{ id: 'C', type: 'Criar', properties: { Intervalo: 'EXPO(1)', Lote: 2 } }, { id: 'E', type: 'Eliminar' }],
      links: [{ from: 'C', to: 'E' }],
    }));
    expect(old.objects[0].properties).toEqual({ Intervalo: 'EXPO(1)', Lote: 2 });
    expect(() => parseModel('x')).toThrow(/JSON/);
  });

  it('os limites dos parâmetros dos modelos antigos passam para a Decisão autónoma', () => {
    const old = { ...newModel(), parameters: { A: { default: 2, min: 1, max: 4, integer: true }, B: { default: 1, min: 0 }, C: { default: 5 } } };
    const m = parseModel(JSON.stringify(old));
    expect(m.parameters).toEqual({ A: { default: 2, integer: true }, B: { default: 1 }, C: { default: 5 } });
    expect(m.study!.factors).toEqual([{ param: 'A', min: 1, max: 4, integer: true }]);
    expect(m.study!.ranges).toEqual({ B: { min: 0, max: undefined } });
    // com estudo gravado, a escolha dos parâmetros não muda
    const st = { factors: [{ param: 'B', min: 2, max: 3 }], objective: { sense: 'min' as const, terms: [] } };
    const s = new EditorStore(memStorage());
    s.load({ ...old, study: st } as never);
    expect(s.model.study!.factors).toEqual(st.factors);
    expect(s.model.study!.ranges).toEqual({ A: { min: 1, max: 4 } });
    // renomear e apagar acompanham o estudo
    renameParameter(s.model, 'A', 'A2');
    renameParameter(s.model, 'B', 'B2');
    expect(s.model.study!.ranges).toEqual({ A2: { min: 1, max: 4 } });
    expect(s.model.study!.factors[0].param).toBe('B2');
    removeParameter(s.model, 'B2');
    expect(s.model.study!.factors).toEqual([]);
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

import { addData, addLink as addLink2, dataUsage, objectPorts, renameData, renameObject as renameObject2, setProperty as setProperty2 } from '../src/app/modelOps';
import { CALLCENTER_MODEL, BANK_MODEL } from '../src/engine';

describe('blocos do fluxo no editor', () => {
  const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
  it('o Decidir tem uma saída por ramo mais Senão, e cada saída uma ligação', () => {
    const m = clone(CALLCENTER_MODEL);
    expect(objectPorts(m, 'FilaCheia').outputs).toEqual(['Desiste', 'Senao']);
    // ligar a saída Senao a outro bloco substitui a ligação anterior
    expect(addLink2(m, 'FilaCheia', 'Atendidas', 'Senao')).toBeNull();
    expect(m.links.filter((l) => l.from === 'FilaCheia')).toEqual([
      { from: 'FilaCheia', fromPort: 'Desiste', to: 'Desistencias' },
      { from: 'FilaCheia', fromPort: 'Senao', to: 'Atendidas' },
    ]);
  });
  it('renomear um ramo mantém a ligação; apagar um ramo apaga-a', () => {
    const m = clone(CALLCENTER_MODEL);
    setProperty2(m, 'FilaCheia', 'Ramos', [{ name: 'Cheia', value: 'NEF(Fila_Atendimento) >= 5' }]);
    expect(m.links.find((l) => l.from === 'FilaCheia' && l.to === 'Desistencias')!.fromPort).toBe('Cheia');
    setProperty2(m, 'FilaCheia', 'Ramos', [
      { name: 'Cheia', value: 'NEF(Fila_Atendimento) >= 5' },
      { name: 'Meia', value: 'NEF(Fila_Atendimento) >= 3' },
    ]);
    expect(m.links.filter((l) => l.from === 'FilaCheia').map((l) => l.fromPort).sort()).toEqual(['Cheia', 'Senao']);
    setProperty2(m, 'FilaCheia', 'Ramos', []);
    expect(m.links.filter((l) => l.from === 'FilaCheia')).toHaveLength(1);
  });
  it('renomear objetos e recursos atualiza as expressões', () => {
    const m = clone(CALLCENTER_MODEL);
    expect(renameObject2(m, 'Atendimento', 'Servico')).toBeNull();
    expect(m.objects.find((o) => o.id === 'FilaCheia')!.properties!.Ramos).toEqual([{ name: 'Desiste', value: 'NEF(Fila_Servico) >= 5' }]);
    const b = clone(BANK_MODEL);
    expect(renameData(b, 'resources', 'Caixa', 'Balcao')).toBeNull();
    expect(b.objects.find((o) => o.id === 'Atendimento')!.properties!.Recurso).toBe('Balcao');
    expect(dataUsage(b, 'Balcao')).toEqual(['Atendimento']);
    expect(addData(b, 'variables', 'Balcao', 0)).toMatch(/Já existe/);
    expect(addData(b, 'variables', 'Contador', 0)).toBeNull();
    expect(b.variables).toEqual({ Contador: 0 });
  });
});

describe('acrescentar blocos', () => {
  it('o Processo cria o seu recurso; o Ocupar usa o recurso que já existe', async () => {
    const { newModel, addObject, addLink } = await import('../src/app/modelOps');
    const { validateModel, BASE_LIBRARY, runReplication } = await import('../src/engine');
    const m = newModel();
    const c = addObject(m, 'Criar', 0, 0);
    const p = addObject(m, 'Processo', 200, 0);
    const o = addObject(m, 'Ocupar', 400, 0);
    const l = addObject(m, 'Libertar', 600, 0);
    const e = addObject(m, 'Eliminar', 800, 0);
    expect(m.resources).toEqual({ Recurso_Processo1: { capacity: 1 } });
    expect(m.objects.find((x) => x.id === o)!.properties).toEqual({ Recurso: 'Recurso_Processo1' });
    for (const [a, b] of [[c, p], [p, o], [o, l], [l, e]]) expect(addLink(m, a, b)).toBeNull();
    expect(validateModel(m, BASE_LIBRARY)).toEqual([]);
    expect(runReplication(m, { length: 100, seed: 1 })['Sistema.Saidas']).toBeGreaterThan(0);
  });
});

describe('inserir e duplicar', () => {
  it('largar um bloco sem ligações numa ligação insere-o no meio', async () => {
    const { addObject, insertOnLink, duplicateObject } = await import('../src/app/modelOps');
    const { BANK_MODEL, validateModel, BASE_LIBRARY } = await import('../src/engine');
    const m = JSON.parse(JSON.stringify(BANK_MODEL));
    const id = addObject(m, 'Esperar', 100, 0);
    const idx = m.links.findIndex((l: { from: string }) => l.from === 'Chegada');
    expect(insertOnLink(m, idx, id)).toBeNull();
    expect(m.links.slice(0, 2)).toEqual([{ from: 'Chegada', to: id }, { from: id, to: 'Atendimento' }]);
    expect(validateModel(m, BASE_LIBRARY)).toEqual([]);
    expect(insertOnLink(m, 0, id)).toMatch(/Ligação inválida|sem ligações/);
    const d = duplicateObject(m, m.objects.find((o: { id: string }) => o.id === 'Atendimento'));
    expect(d).toBe('Atendimento1');
    expect(m.objects.find((o: { id: string }) => o.id === d).properties).toEqual({ Recurso: 'Caixa', Duracao: 'EXPO(1.6)' });
  });

  it('um bloco já ligado arrastado para outra ligação muda de sítio e o antigo fecha-se', async () => {
    const { insertOnLink } = await import('../src/app/modelOps');
    const { BANK_MODEL, validateModel, BASE_LIBRARY } = await import('../src/engine');
    const m = JSON.parse(JSON.stringify(BANK_MODEL));
    const id = addObject(m, 'Esperar', 100, 0);
    insertOnLink(m, m.links.findIndex((l: { from: string }) => l.from === 'Chegada'), id);
    // Chegada -> Esperar -> Atendimento -> Saida; mover Esperar para Atendimento -> Saida
    const idx = m.links.findIndex((l: { from: string }) => l.from === 'Atendimento');
    expect(insertOnLink(m, idx, id)).toBeNull();
    const pairs = m.links.map((l: { from: string; to: string }) => `${l.from}>${l.to}`).sort();
    expect(pairs).toEqual(['Atendimento>' + id, 'Chegada>Atendimento', id + '>Saida'].sort());
    expect(validateModel(m, BASE_LIBRARY)).toEqual([]);
  });
});
