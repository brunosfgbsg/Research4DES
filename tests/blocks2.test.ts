import { describe, expect, it } from 'vitest';
import { BASE_LIBRARY, runReplication, validateModel, type Link, type Model, type ObjectInstance } from '../src/engine';

function model(objects: ObjectInstance[], links: Link[], extra: Partial<Model> = {}): Model {
  return { format: 'research4des-model', formatVersion: 1, name: 't', objects, links, ...extra };
}
const run = (m: Model, length = 5000, seed = 1) => {
  expect(validateModel(m, BASE_LIBRARY)).toEqual([]);
  return runReplication(m, { length, seed });
};

describe('Reter e Sinal', () => {
  it('Reter por condição: ninguém passa antes de a condição ficar verdadeira', () => {
    const r = run(
      model(
        [
          { id: 'C', type: 'Criar', properties: { Intervalo: 'EXPO(1)' } },
          { id: 'R', type: 'Reter', properties: { Modo: 'Condicao', Condicao: 'TNOW >= 100' } },
          { id: 'E', type: 'Eliminar' },
        ],
        [{ from: 'C', to: 'R' }, { from: 'R', to: 'E' }],
      ),
      300,
    );
    expect(r['Fila_R.NumeroMaximo']).toBeGreaterThan(50);
    expect(r['Fila_R.TempoMaximo']).toBeLessThanOrEqual(106); // a condição é testada no acontecimento seguinte a TNOW = 100
    // depois do instante 100 a fila esvazia e as entidades passam sem esperar
    expect(r['E.Destruidas']).toBe(r['C.Criadas']);
  });

  it('Reter por condição com recurso: a entidade só segue quando há um recurso livre', () => {
    const r = run(
      model(
        [
          { id: 'C', type: 'Criar', properties: { Intervalo: 'EXPO(1)' } },
          { id: 'R', type: 'Reter', properties: { Modo: 'Condicao', Condicao: 'NRL(Maq) > 0' } },
          { id: 'P', type: 'Processo', properties: { Recurso: 'Maq', Duracao: 'EXPO(0.8)' } },
          { id: 'E', type: 'Eliminar' },
        ],
        [{ from: 'C', to: 'R' }, { from: 'R', to: 'P' }, { from: 'P', to: 'E' }],
        { resources: { Maq: { capacity: 1 } } },
      ),
      20000,
    );
    // a fila fica toda no Reter: a do Processo nunca tem ninguém à espera
    expect(r['Fila_P.NumeroMaximo']).toBe(0);
    // M/M/1 com ρ = 0,8: Wq = 3,2
    expect(r['Fila_R.TempoMedio']).toBeGreaterThan(2.5);
    expect(r['Fila_R.TempoMedio']).toBeLessThan(4);
  });

  it('Reter por sinal: o bloco Sinal liberta as entidades com o mesmo código', () => {
    const r = run(
      model(
        [
          { id: 'A', type: 'Criar', properties: { Intervalo: 'EXPO(1)' } },
          { id: 'R', type: 'Reter', properties: { Modo: 'Sinal', CodigoSinal: 7 } },
          { id: 'E', type: 'Eliminar' },
          { id: 'B', type: 'Criar', properties: { TipoEntidade: 'Sino', Intervalo: 10, PrimeiraChegada: 10 } },
          { id: 'S', type: 'Sinal', properties: { CodigoSinal: 7 } },
          { id: 'E2', type: 'Eliminar' },
        ],
        [{ from: 'A', to: 'R' }, { from: 'R', to: 'E' }, { from: 'B', to: 'S' }, { from: 'S', to: 'E2' }],
      ),
      50000,
    );
    // chegadas de Poisson à espera do próximo múltiplo de 10: espera média 5
    expect(r['Fila_R.TempoMedio']).toBeGreaterThan(4.7);
    expect(r['Fila_R.TempoMedio']).toBeLessThan(5.3);
    expect(r['Fila_R.TempoMaximo']).toBeLessThanOrEqual(10);
  });

  it('Reter por tempo: cada entidade espera o seu tempo máximo', () => {
    const r = run(
      model(
        [
          { id: 'C', type: 'Criar', properties: { Intervalo: 'EXPO(1)' } },
          { id: 'R', type: 'Reter', properties: { Modo: 'Tempo', TempoMaximo: 3 } },
          { id: 'E', type: 'Eliminar' },
        ],
        [{ from: 'C', to: 'R' }, { from: 'R', to: 'E' }],
      ),
    );
    expect(r['Fila_R.TempoMedio']).toBeCloseTo(3, 9);
  });
});

describe('Juntar e Separar', () => {
  const base = (juntar: Record<string, unknown>, separar = true): Model =>
    model(
      [
        { id: 'C', type: 'Criar', properties: { Intervalo: 'EXPO(1)' } },
        { id: 'J', type: 'Juntar', properties: juntar as ObjectInstance['properties'] },
        ...(separar ? [{ id: 'S', type: 'Separar' }] : []),
        { id: 'E', type: 'Eliminar' },
      ],
      separar
        ? [{ from: 'C', to: 'J' }, { from: 'J', to: 'S' }, { from: 'S', to: 'E' }]
        : [{ from: 'C', to: 'J' }, { from: 'J', to: 'E' }],
    );

  it('lote temporário: o Separar devolve todas as entidades', () => {
    const r = run(base({ Tamanho: 3 }));
    expect(r['J.Processadas'] ?? 0).toBe(0);
    expect(r['C.Criadas'] - r['E.Destruidas']).toBeLessThan(3);
    expect(r['Fila_J.NumeroMaximo']).toBeLessThanOrEqual(2);
  });

  it('lote temporário que chega ao Eliminar: as entidades saem com ele', () => {
    const r = run(base({ Tamanho: 4 }, false));
    expect(r['E.Destruidas']).toBe(Math.floor(r['C.Criadas'] / 4));
    expect(r['Sistema.Saidas']).toBe(4 * r['E.Destruidas']);
  });

  it('lote permanente: as outras entidades saem logo do sistema', () => {
    const r = run(base({ Tamanho: 4, TipoLote: 'Permanente' }));
    expect(r['E.Destruidas']).toBe(Math.floor(r['C.Criadas'] / 4));
    expect(r['Sistema.Saidas']).toBe(4 * r['E.Destruidas']);
  });

  it('lote por atributo: só junta entidades com o mesmo valor', () => {
    const m = base({ Tamanho: 2, Modo: 'Atributo', Atributo: 'cor' }, false);
    m.objects.splice(1, 0, { id: 'A', type: 'Atribuir', properties: { Atribuicoes: [{ target: 'cor', value: 'if(UNIF(0, 1) < 0.5, 1, 2)' }] } });
    m.links = [{ from: 'C', to: 'A' }, { from: 'A', to: 'J' }, { from: 'J', to: 'E' }];
    const r = run(m);
    // fica no máximo uma entidade de cada cor à espera
    expect(r['Fila_J.NumeroMaximo']).toBeLessThanOrEqual(2);
  });

  it('lote flexível por tempo: forma lotes incompletos', () => {
    const r = run(base({ Tamanho: 10, Flexivel: 'Sim', TempoMaximo: 2 }, false));
    // lotes de cerca de 3 entidades (as que chegam em 2 unidades de tempo, mais a primeira)
    const perBatch = r['Sistema.Saidas'] / r['E.Destruidas'];
    expect(perBatch).toBeGreaterThan(2.5);
    expect(perBatch).toBeLessThan(3.5);
    expect(r['Fila_J.TempoMaximo']).toBeLessThanOrEqual(2 + 1e-9);
  });

  it('lote flexível por sinal', () => {
    const m = base({ Tamanho: 100, Flexivel: 'Sim', CodigoSinal: 2 }, false);
    m.objects.push(
      { id: 'B', type: 'Criar', properties: { TipoEntidade: 'Sino', Intervalo: 5, PrimeiraChegada: 5 } },
      { id: 'Sg', type: 'Sinal', properties: { CodigoSinal: 2 } },
      { id: 'E2', type: 'Eliminar' },
    );
    m.links.push({ from: 'B', to: 'Sg' }, { from: 'Sg', to: 'E2' });
    const r = run(m, 10000);
    expect(r['Fila_J.TempoMaximo']).toBeLessThanOrEqual(5);
    expect(r['E.Destruidas']).toBeGreaterThan(1900);
  });

  it('Duplicar: a original sai por Original e as cópias por Cópias', () => {
    const r = run(
      model(
        [
          { id: 'C', type: 'Criar', properties: { Intervalo: 'EXPO(1)' } },
          { id: 'S', type: 'Separar', properties: { Acao: 'Duplicar', Copias: 2 } },
          { id: 'O', type: 'Eliminar' },
          { id: 'K', type: 'Eliminar' },
        ],
        [{ from: 'C', to: 'S' }, { from: 'S', fromPort: 'Original', to: 'O' }, { from: 'S', fromPort: 'Copias', to: 'K' }],
      ),
    );
    expect(r['K.Destruidas']).toBe(2 * r['O.Destruidas']);
    expect(r['S.Criadas']).toBe(r['K.Destruidas']);
  });

  it('Duplicar com Round(Unif(150,250)) cópias não pára', () => {
    const r = run(
      model(
        [
          { id: 'C', type: 'Criar', properties: { Intervalo: 10, PrimeiraChegada: 5 } },
          { id: 'S', type: 'Separar', properties: { Acao: 'Duplicar', Copias: 'Round(Unif(150,250))' } },
          { id: 'O', type: 'Eliminar' },
          { id: 'K', type: 'Eliminar' },
        ],
        [{ from: 'C', to: 'S' }, { from: 'S', fromPort: 'Original', to: 'O' }, { from: 'S', fromPort: 'Copias', to: 'K' }],
      ),
      1000,
    );
    expect(r['C.Criadas']).toBe(100); // 5, 15, …, 995
    expect(r['K.Destruidas'] / r['O.Destruidas']).toBeGreaterThan(150);
    expect(r['K.Destruidas'] / r['O.Destruidas']).toBeLessThan(250);
  });
});

describe('Sincronizar', () => {
  const sync = (props: Record<string, string>): Model =>
    model(
      [
        { id: 'A', type: 'Criar', properties: { TipoEntidade: 'Peca', Intervalo: 'EXPO(1)' } },
        { id: 'B', type: 'Criar', properties: { TipoEntidade: 'Caixa', Intervalo: 'EXPO(0.9)' } },
        { id: 'M', type: 'Sincronizar', properties: props },
        { id: 'E1', type: 'Eliminar' },
        { id: 'E2', type: 'Eliminar' },
      ],
      [
        { from: 'A', to: 'M', toPort: '1' },
        { from: 'B', to: 'M', toPort: '2' },
        { from: 'M', fromPort: '1', to: 'E1' },
        ...(props.Agrupar === 'Sim' ? [] : [{ from: 'M', fromPort: '2', to: 'E2' }]),
      ],
    );

  it('sem grupo: sai uma de cada entrada, ao mesmo tempo, pela saída da sua entrada', () => {
    const m = sync({});
    const r = run(m);
    expect(r['E1.Destruidas']).toBe(r['E2.Destruidas']);
    expect(Math.min(r['Fila_M_1.NumeroMedio'], r['Fila_M_2.NumeroMedio'])).toBeLessThan(1);
    expect(r['Tipo_Peca.Saidas']).toBe(r['E1.Destruidas']);
  });

  it('com grupo permanente: sai só a entidade da entrada 1', () => {
    const m = sync({ Agrupar: 'Sim', TipoGrupo: 'Permanente' });
    m.objects = m.objects.filter((o) => o.id !== 'E2');
    const r = run(m);
    expect(r['Sistema.Saidas']).toBe(2 * r['E1.Destruidas']);
    expect(r['Tipo_Caixa.Saidas']).toBe(r['E1.Destruidas']);
  });

  it('a validação aponta entradas por ligar', () => {
    const m = sync({ Entradas: '3' });
    expect(validateModel(m, BASE_LIBRARY).join('\n')).toMatch(/a entrada 3 não está ligada/);
  });
});

describe('exemplo Montagem e expedição', () => {
  it('é válido e os kits esperam em média cerca de metade do intervalo do camião', async () => {
    const { ASSEMBLY_MODEL } = await import('../src/engine');
    const r = run(ASSEMBLY_MODEL, 20000);
    expect(r['Fila_Carga.TempoMedio']).toBeGreaterThan(6);
    expect(r['Fila_Carga.TempoMedio']).toBeLessThan(9);
    expect(r['Fila_Carga.TempoMaximo']).toBeLessThanOrEqual(15 + 1e-9);
    // cada kit entregue leva a sua caixa: saem duas entidades por kit
    expect(r['Tipo_Caixa.Saidas'] - r['Devolvidas.Destruidas']).toBe(r['Entregues.Destruidas']);
    expect(r['TempoKit.Media']).toBeGreaterThan(r['Fila_Carga.TempoMedio']);
    expect(r['Fila_Kit_2.NumeroMaximo']).toBeLessThanOrEqual(5);
    expect(r['Fila_Kit_1.TempoMedio']).toBeLessThan(2);
  });
});

describe('Streams por fonte de aleatoriedade', () => {
  const base = (servers: number, extra: ObjectInstance[] = []): Model =>
    model(
      [
        ...extra,
        { id: 'C', type: 'Criar', properties: { Intervalo: 'EXPO(1)' } },
        { id: 'P', type: 'Processo', properties: { Recurso: 'Posto', Duracao: 'EXPO(0.8)' } },
        { id: 'E', type: 'Eliminar' },
      ],
      [{ from: 'C', to: 'P' }, { from: 'P', to: 'E' }],
      { resources: { Posto: { capacity: servers } } },
    );
  it('as chegadas não mudam quando muda o posto (cada fonte tem o seu stream)', () => {
    const a = run(base(1), 2000);
    const b = run(base(3), 2000);
    expect(a['C.Criadas']).toBe(b['C.Criadas']);
  });
  it('acrescentar outro bloco não muda os números das fontes existentes', () => {
    const extra: ObjectInstance[] = [
      { id: 'C2', type: 'Criar', properties: { Intervalo: 'EXPO(5)' } },
      { id: 'E2', type: 'Eliminar' },
    ];
    const m2 = base(1, extra);
    m2.links.push({ from: 'C2', to: 'E2' });
    const a = run(base(1), 2000);
    const b = run(m2, 2000);
    expect(b['C.Criadas']).toBe(a['C.Criadas']);
    expect(b['Sistema.TempoEmSistema']).not.toBe(undefined);
  });
});
