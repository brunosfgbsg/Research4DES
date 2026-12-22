/** Modelos de exemplo, usados nos testes e na demonstração. */
import { MODEL_FORMAT, MODEL_FORMAT_VERSION, type Model } from './model';
import { defaultStudy } from './scenarios';

/** Fila M/M/c: chegadas de Poisson, c servidores com serviço exponencial. */
export const MMC_MODEL: Model = {
  format: MODEL_FORMAT,
  formatVersion: MODEL_FORMAT_VERSION,
  name: 'Fila M/M/c',
  description: 'Chegadas exponenciais, um posto com c servidores e tempos de serviço exponenciais.',
  timeUnit: 'min',
  parameters: {
    TempoEntreChegadas: { default: 1, description: 'Média do tempo entre chegadas.' },
    TempoServico: { default: 0.8, description: 'Média do tempo de serviço.' },
    Servidores: { default: 1, integer: true, description: 'Número de servidores.' },
  },
  study: defaultStudy([
    { param: 'TempoEntreChegadas', min: 0.5, max: 2 },
    { param: 'TempoServico', min: 0.1, max: 2 },
    { param: 'Servidores', min: 1, max: 5, integer: true },
  ]),
  objects: [
    {
      id: 'Chegadas',
      type: 'Source',
      properties: { InterarrivalTime: { dist: 'exponential', mean: { param: 'TempoEntreChegadas' } } },
      position: { x: 0, y: 0 },
    },
    {
      id: 'Posto',
      type: 'Server',
      properties: {
        Capacity: { param: 'Servidores' },
        ProcessingTime: { dist: 'exponential', mean: { param: 'TempoServico' } },
      },
      position: { x: 200, y: 0 },
    },
    { id: 'Saida', type: 'Sink', position: { x: 400, y: 0 } },
  ],
  links: [
    { from: 'Chegadas', to: 'Posto' },
    { from: 'Posto', to: 'Saida' },
  ],
};

/** Resultados teóricos da fila M/M/c em regime estacionário (fórmula de Erlang C). */
export function mmcTheory(meanInterarrival: number, meanService: number, c: number) {
  const lambda = 1 / meanInterarrival;
  const mu = 1 / meanService;
  const a = lambda / mu;
  const rho = a / c;
  if (rho >= 1) return null;
  let sum = 0;
  let term = 1;
  for (let k = 0; k < c; k++) {
    if (k > 0) term *= a / k;
    sum += term;
  }
  const last = (term * a) / c; // a^c / c!
  const p0 = 1 / (sum + last / (1 - rho));
  const pWait = (last / (1 - rho)) * p0;
  const wq = pWait / (c * mu - lambda);
  return {
    utilization: rho,
    waitingTime: wq,
    timeInSystem: wq + 1 / mu,
    queueLength: lambda * wq,
    inSystem: lambda * (wq + 1 / mu),
  };
}

/** Linha com dois postos em série e uma inspeção que devolve parte das peças ao posto 2. */
export const LINE2_MODEL: Model = {
  format: MODEL_FORMAT,
  formatVersion: MODEL_FORMAT_VERSION,
  name: 'Linha com dois postos',
  description: 'Duas operações em série, com operadores variáveis em cada posto, 10% de retrabalho no posto 2 e tempos de deslocação entre postos.',
  timeUnit: 'min',
  parameters: {
    TempoEntreChegadas: { default: 5, description: 'Média do tempo entre chegadas de peças.' },
    Operadores1: { default: 1, integer: true, description: 'Operadores no posto 1.' },
    Operadores2: { default: 2, integer: true, description: 'Operadores no posto 2.' },
  },
  study: defaultStudy([
    { param: 'TempoEntreChegadas', min: 3, max: 8 },
    { param: 'Operadores1', min: 1, max: 4, integer: true },
    { param: 'Operadores2', min: 1, max: 4, integer: true },
  ]),
  objects: [
    { id: 'Entrada', type: 'Source', properties: { InterarrivalTime: { dist: 'exponential', mean: { param: 'TempoEntreChegadas' } } }, position: { x: 0, y: 0 } },
    {
      id: 'Posto1',
      type: 'Server',
      properties: { Capacity: { param: 'Operadores1' }, ProcessingTime: { dist: 'triangular', min: 2, mode: 4, max: 6 } },
      position: { x: 220, y: 0 },
    },
    {
      id: 'Posto2',
      type: 'Server',
      properties: { Capacity: { param: 'Operadores2' }, ProcessingTime: { dist: 'lognormal', mean: 7, std: 2 } },
      position: { x: 440, y: 0 },
    },
    { id: 'Inspecao', type: 'Server', properties: { Capacity: 1, ProcessingTime: { dist: 'uniform', min: 0.5, max: 1.5 } }, position: { x: 660, y: 0 } },
    { id: 'Saida', type: 'Sink', position: { x: 880, y: 0 } },
  ],
  links: [
    { from: 'Entrada', to: 'Posto1', travelTime: 1 },
    { from: 'Posto1', to: 'Posto2', travelTime: 1 },
    { from: 'Posto2', to: 'Inspecao', travelTime: 1 },
    { from: 'Inspecao', to: 'Saida', weight: 9, travelTime: 1 },
    { from: 'Inspecao', to: 'Posto2', weight: 1, travelTime: 2 },
  ],
};

/** Banco com 2 caixas: M/M/2 feito com os blocos Criar, Processo e Eliminar. */
export const BANK_MODEL: Model = {
  format: MODEL_FORMAT,
  formatVersion: MODEL_FORMAT_VERSION,
  name: 'Banco com 2 caixas',
  description: 'Clientes chegam ao acaso e são atendidos por duas caixas (fila M/M/2).',
  timeUnit: 'min',
  parameters: {
    NumeroCaixas: { default: 2, integer: true, description: 'Número de caixas abertas.' },
  },
  resources: { Caixa: { capacity: { param: 'NumeroCaixas' } } },
  study: defaultStudy([{ param: 'NumeroCaixas', min: 1, max: 4, integer: true }]),
  objects: [
    { id: 'Chegada', type: 'Criar', properties: { TipoEntidade: 'Cliente', Intervalo: 'EXPO(1)' }, position: { x: 0, y: 0 } },
    { id: 'Atendimento', type: 'Processo', properties: { Recurso: 'Caixa', Duracao: 'EXPO(1.6)' }, position: { x: 200, y: 0 } },
    { id: 'Saida', type: 'Eliminar', position: { x: 400, y: 0 } },
  ],
  links: [
    { from: 'Chegada', to: 'Atendimento' },
    { from: 'Atendimento', to: 'Saida' },
  ],
};

/** Oficina com urgências: dois tipos de entidade e fila por prioridade. */
export const WORKSHOP_MODEL: Model = {
  format: MODEL_FORMAT,
  formatVersion: MODEL_FORMAT_VERSION,
  name: 'Oficina com urgências',
  description: 'Reparações normais e urgentes partilham um mecânico; as urgentes passam à frente na fila (menor valor de prioridade primeiro).',
  timeUnit: 'h',
  resources: { Mecanico: { capacity: 1 } },
  attributes: { prioridade: 2 },
  objects: [
    { id: 'Normais', type: 'Criar', properties: { TipoEntidade: 'Normal', Intervalo: 'EXPO(2)' }, position: { x: 0, y: -60 } },
    { id: 'Urgentes', type: 'Criar', properties: { TipoEntidade: 'Urgente', Intervalo: 'EXPO(6)' }, position: { x: 0, y: 80 } },
    { id: 'MarcarNormal', type: 'Atribuir', properties: { Atribuicoes: [{ kind: 'attribute', target: 'prioridade', value: 2 }] }, position: { x: 190, y: -60 } },
    { id: 'MarcarUrgente', type: 'Atribuir', properties: { Atribuicoes: [{ kind: 'attribute', target: 'prioridade', value: 1 }] }, position: { x: 190, y: 80 } },
    {
      id: 'Reparacao',
      type: 'Processo',
      properties: { Recurso: 'Mecanico', Duracao: 'TRIA(0.5, 1, 1.5)', Disciplina: 'LVF', AtributoFila: 'prioridade' },
      position: { x: 390, y: 10 },
    },
    { id: 'Saida', type: 'Eliminar', position: { x: 590, y: 10 } },
  ],
  links: [
    { from: 'Normais', to: 'MarcarNormal' },
    { from: 'Urgentes', to: 'MarcarUrgente' },
    { from: 'MarcarNormal', to: 'Reparacao' },
    { from: 'MarcarUrgente', to: 'Reparacao' },
    { from: 'Reparacao', to: 'Saida' },
  ],
};

/** Call center com desistências: quem encontra a fila cheia desiste. */
export const CALLCENTER_MODEL: Model = {
  format: MODEL_FORMAT,
  formatVersion: MODEL_FORMAT_VERSION,
  name: 'Call center com desistências',
  description: 'Se já houver 5 ou mais chamadas em espera, a chamada desiste. Conta as desistências e o tempo de espera das atendidas.',
  timeUnit: 'min',
  parameters: { Operadores: { default: 3, integer: true, description: 'Operadores de serviço.' } },
  resources: { Operador: { capacity: { param: 'Operadores' } } },
  study: defaultStudy([{ param: 'Operadores', min: 1, max: 6, integer: true }]),
  objects: [
    { id: 'Chamadas', type: 'Criar', properties: { TipoEntidade: 'Chamada', Intervalo: 'EXPO(1)' }, position: { x: 0, y: 0 } },
    {
      id: 'FilaCheia',
      type: 'Decidir',
      properties: { Modo: 'Condicao', Ramos: [{ name: 'Desiste', value: 'NEF(Fila_Atendimento) >= 5' }] },
      position: { x: 190, y: 0 },
    },
    { id: 'Atendimento', type: 'Processo', properties: { Recurso: 'Operador', Duracao: 'EXPO(2.8)' }, position: { x: 400, y: 90 } },
    { id: 'Atendidas', type: 'Eliminar', position: { x: 600, y: 90 } },
    { id: 'Desistencias', type: 'Registar', properties: { Nome: 'Desistencias', Tipo: 'Contagem' }, position: { x: 400, y: -80 } },
    { id: 'Perdidas', type: 'Eliminar', position: { x: 600, y: -80 } },
  ],
  links: [
    { from: 'Chamadas', to: 'FilaCheia' },
    { from: 'FilaCheia', fromPort: 'Desiste', to: 'Desistencias' },
    { from: 'FilaCheia', fromPort: 'Senao', to: 'Atendimento' },
    { from: 'Desistencias', to: 'Perdidas' },
    { from: 'Atendimento', to: 'Atendidas' },
  ],
};

/** Montagem e expedição: Sincronizar, Juntar flexível por sinal, Sinal e Separar. */
export const ASSEMBLY_MODEL: Model = {
  format: MODEL_FORMAT,
  formatVersion: MODEL_FORMAT_VERSION,
  name: 'Montagem e expedição',
  description:
    'Cada kit junta uma peça e uma caixa; o armazém só guarda 5 caixas e devolve as restantes. Os kits montados esperam pelo camião, que chega a cada 15 min e leva tudo o que lá estiver (até 20). No destino, o lote é desfeito.',
  timeUnit: 'min',
  parameters: { IntervaloCamiao: { default: 15, description: 'Tempo entre camiões.' } },
  resources: { Montador: { capacity: 1 } },
  study: defaultStudy([{ param: 'IntervaloCamiao', min: 5, max: 30 }]),
  objects: [
    { id: 'Pecas', type: 'Criar', properties: { TipoEntidade: 'Peca', Intervalo: 'EXPO(1)' }, position: { x: 0, y: -40 } },
    { id: 'Caixas', type: 'Criar', properties: { TipoEntidade: 'Caixa', Intervalo: 'EXPO(0.7)' }, position: { x: -190, y: 110 } },
    {
      id: 'Armazem',
      type: 'Decidir',
      properties: { Modo: 'Condicao', Ramos: [{ name: 'TemLugar', value: 'NEF(Fila_Kit_2) < 5' }] },
      position: { x: 0, y: 110 },
    },
    { id: 'Devolvidas', type: 'Eliminar', position: { x: 0, y: 230 } },
    { id: 'Kit', type: 'Sincronizar', properties: { Agrupar: 'Sim' }, position: { x: 190, y: 0 } },
    { id: 'Montagem', type: 'Processo', properties: { Recurso: 'Montador', Duracao: 'TRIA(0.5, 0.7, 0.9)' }, position: { x: 370, y: 0 } },
    {
      id: 'Carga',
      type: 'Juntar',
      properties: { Tamanho: 20, Flexivel: 'Sim', CodigoSinal: 1 },
      position: { x: 550, y: 0 },
    },
    { id: 'Transporte', type: 'Esperar', properties: { Duracao: 'UNIF(4, 6)' }, position: { x: 730, y: 0 } },
    { id: 'Descarga', type: 'Separar', position: { x: 910, y: 0 } },
    { id: 'TempoTotal', type: 'Registar', properties: { Nome: 'TempoKit', Tipo: 'Intervalo' }, position: { x: 1090, y: 0 } },
    { id: 'Entregues', type: 'Eliminar', position: { x: 1270, y: 0 } },
    { id: 'Camiao', type: 'Criar', properties: { TipoEntidade: 'Camiao', Intervalo: 'IntervaloCamiao', PrimeiraChegada: 'IntervaloCamiao' }, position: { x: 370, y: 150 } },
    { id: 'Chegou', type: 'Sinal', properties: { CodigoSinal: 1 }, position: { x: 550, y: 150 } },
    { id: 'Parte', type: 'Eliminar', position: { x: 730, y: 150 } },
  ],
  links: [
    { from: 'Pecas', to: 'Kit', toPort: '1' },
    { from: 'Caixas', to: 'Armazem' },
    { from: 'Armazem', fromPort: 'TemLugar', to: 'Kit', toPort: '2' },
    { from: 'Armazem', fromPort: 'Senao', to: 'Devolvidas' },
    { from: 'Kit', fromPort: '1', to: 'Montagem' },
    { from: 'Montagem', to: 'Carga' },
    { from: 'Carga', to: 'Transporte' },
    { from: 'Transporte', to: 'Descarga' },
    { from: 'Descarga', to: 'TempoTotal' },
    { from: 'TempoTotal', to: 'Entregues' },
    { from: 'Camiao', to: 'Chegou' },
    { from: 'Chegou', to: 'Parte' },
  ],
};

export const EXAMPLE_MODELS: Model[] = [BANK_MODEL, WORKSHOP_MODEL, CALLCENTER_MODEL, ASSEMBLY_MODEL, MMC_MODEL, LINE2_MODEL];
