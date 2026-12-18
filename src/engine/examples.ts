/** Modelos de exemplo, usados nos testes e na demonstração. */
import { MODEL_FORMAT, MODEL_FORMAT_VERSION, type Model } from './model';

/** Fila M/M/c: chegadas de Poisson, c servidores com serviço exponencial. */
export const MMC_MODEL: Model = {
  format: MODEL_FORMAT,
  formatVersion: MODEL_FORMAT_VERSION,
  name: 'Fila M/M/c',
  description: 'Chegadas exponenciais, um posto com c servidores e tempos de serviço exponenciais.',
  timeUnit: 'min',
  parameters: {
    TempoEntreChegadas: { default: 1, min: 0.5, max: 2, description: 'Média do tempo entre chegadas.' },
    TempoServico: { default: 0.8, min: 0.1, max: 2, description: 'Média do tempo de serviço.' },
    Servidores: { default: 1, min: 1, max: 5, integer: true, description: 'Número de servidores.' },
  },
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
    TempoEntreChegadas: { default: 5, min: 3, max: 8, description: 'Média do tempo entre chegadas de peças.' },
    Operadores1: { default: 1, min: 1, max: 4, integer: true, description: 'Operadores no posto 1.' },
    Operadores2: { default: 2, min: 1, max: 4, integer: true, description: 'Operadores no posto 2.' },
  },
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
    NumeroCaixas: { default: 2, min: 1, max: 4, integer: true, description: 'Número de caixas abertas.' },
  },
  resources: { Caixa: { capacity: { param: 'NumeroCaixas' } } },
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
    { id: 'MarcarNormal', type: 'Atribuir', properties: { Atribuicoes: [{ target: 'prioridade', value: 2 }] }, position: { x: 190, y: -60 } },
    { id: 'MarcarUrgente', type: 'Atribuir', properties: { Atribuicoes: [{ target: 'prioridade', value: 1 }] }, position: { x: 190, y: 80 } },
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
  parameters: { Operadores: { default: 3, min: 1, max: 6, integer: true, description: 'Operadores de serviço.' } },
  resources: { Operador: { capacity: { param: 'Operadores' } } },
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

export const EXAMPLE_MODELS: Model[] = [BANK_MODEL, WORKSHOP_MODEL, CALLCENTER_MODEL, MMC_MODEL, LINE2_MODEL];
