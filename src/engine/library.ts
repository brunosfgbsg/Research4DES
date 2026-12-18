/**
 * Biblioteca de base. Estes tipos são dados no mesmo formato que os tipos do utilizador:
 * podem ser copiados ou derivados, e os seus processos podem ser substituídos.
 */
import type { ObjectTypeDef, PropertyDef } from './model';

const DISCIPLINES = [
  { value: 'FIFO', label: 'FIFO (primeiro a chegar)' },
  { value: 'LIFO', label: 'LIFO (último a chegar)' },
  { value: 'LVF', label: 'Menor valor de atributo' },
  { value: 'HVF', label: 'Maior valor de atributo' },
];

/** Propriedades da fila de um bloco (disciplina e atributo da prioridade). */
function queueProps(showIf?: PropertyDef['showIf']): Record<string, PropertyDef> {
  return {
    Disciplina: { default: 'FIFO', kind: 'choice', label: 'Disciplina da fila', choices: DISCIPLINES, showIf },
    AtributoFila: {
      default: '',
      kind: 'text',
      label: 'Atributo da prioridade',
      description: 'Atributo usado pelas disciplinas de menor ou maior valor.',
      showIf: { prop: 'Disciplina', in: ['LVF', 'HVF'] },
    },
  };
}

const PROCESS_ACTIONS = [
  { value: 'OcuparEsperarLibertar', label: 'Ocupar, esperar e libertar' },
  { value: 'OcuparEsperar', label: 'Ocupar e esperar' },
  { value: 'EsperarLibertar', label: 'Esperar e libertar' },
  { value: 'SoEsperar', label: 'Só esperar' },
];
const USES_RESOURCE = { prop: 'Acao', in: ['OcuparEsperarLibertar', 'OcuparEsperar', 'EsperarLibertar'] };
const SEIZES = { prop: 'Acao', in: ['OcuparEsperarLibertar', 'OcuparEsperar'] };

const seizeStep = { step: 'seize', resource: { prop: 'Recurso' }, units: { prop: 'Quantidade' }, discipline: { prop: 'Disciplina' }, attribute: { prop: 'AtributoFila' } } as const;
const releaseStep = { step: 'release', resource: { prop: 'Recurso' }, units: { prop: 'Quantidade' } } as const;

/** Os 14 blocos do Fluxo do Processo (como no DES-Simulator), escritos como dados. */
export const FLOW_BLOCKS: ObjectTypeDef[] = [
  {
    name: 'Criar',
    label: 'Criar',
    icon: '▶',
    group: 'fluxo',
    description: 'Faz entrar entidades no sistema.',
    properties: {
      TipoEntidade: { default: 'Cliente', kind: 'text', label: 'Tipo de entidade' },
      Intervalo: { default: 'EXPO(1)', kind: 'expression', label: 'Intervalo entre chegadas' },
      PrimeiraChegada: { default: 0, kind: 'expression', label: 'Primeira chegada' },
      Lote: { default: 1, kind: 'expression', label: 'Tamanho do lote' },
      MaximoChegadas: { default: null, kind: 'expression', label: 'Máximo de chegadas', description: 'Vazio = sem limite.' },
    },
    processes: {
      OnRunStart: [
        { step: 'delay', time: { prop: 'PrimeiraChegada' } },
        {
          step: 'repeat',
          count: { prop: 'MaximoChegadas' },
          steps: [
            { step: 'repeat', count: { prop: 'Lote' }, steps: [{ step: 'create', entityType: { prop: 'TipoEntidade' }, steps: [{ step: 'transfer' }] }] },
            { step: 'delay', time: { prop: 'Intervalo' } },
          ],
        },
      ],
    },
  },
  {
    name: 'Processo',
    label: 'Processo',
    icon: '⚙',
    group: 'fluxo',
    description: 'Ocupar um recurso, esperar e libertar, numa só caixa.',
    properties: {
      Acao: { default: 'OcuparEsperarLibertar', kind: 'choice', label: 'Ação', choices: PROCESS_ACTIONS },
      Recurso: { default: '', kind: 'resource', label: 'Recurso', showIf: USES_RESOURCE },
      Quantidade: { default: 1, kind: 'expression', label: 'Quantidade', showIf: USES_RESOURCE },
      Duracao: { default: 'EXPO(1)', kind: 'expression', label: 'Duração' },
      ...queueProps(SEIZES),
    },
    processes: {
      OnEntered: [{ step: 'execute', process: { prop: 'Acao' } }, { step: 'transfer' }],
      OcuparEsperarLibertar: [seizeStep, { step: 'delay', time: { prop: 'Duracao' } }, releaseStep],
      OcuparEsperar: [seizeStep, { step: 'delay', time: { prop: 'Duracao' } }],
      EsperarLibertar: [{ step: 'delay', time: { prop: 'Duracao' } }, releaseStep],
      SoEsperar: [{ step: 'delay', time: { prop: 'Duracao' } }],
    },
  },
  {
    name: 'Decidir',
    label: 'Decidir',
    icon: '◇',
    group: 'fluxo',
    shape: 'diamond',
    description: 'Escolhe o caminho da entidade, por probabilidade ou por condição.',
    properties: {
      Modo: {
        default: 'Probabilidade',
        kind: 'choice',
        label: 'Modo',
        choices: [
          { value: 'Probabilidade', label: 'Por probabilidade' },
          { value: 'Condicao', label: 'Por condição' },
        ],
      },
      Ramos: { default: [{ name: 'Ramo1', value: 0.5 }], kind: 'branches', label: 'Ramos' },
    },
    outputs: { fromProp: 'Ramos', extra: ['Senao'] },
    processes: { OnEntered: [{ step: 'route', mode: { prop: 'Modo' }, branches: { prop: 'Ramos' } }] },
  },
  {
    name: 'Atribuir',
    label: 'Atribuir',
    icon: '=',
    group: 'fluxo',
    description: 'Calcula valores de variáveis globais e de atributos da entidade.',
    properties: { Atribuicoes: { default: [{ target: 'Atributo1', value: 1 }], kind: 'assignments', label: 'Atribuições' } },
    processes: { OnEntered: [{ step: 'assignList', from: { prop: 'Atribuicoes' } }, { step: 'transfer' }] },
  },
  {
    name: 'Ocupar',
    label: 'Ocupar recurso',
    icon: '⏸',
    group: 'fluxo',
    description: 'Ocupa unidades de um recurso e segue logo para o bloco seguinte.',
    properties: {
      Recurso: { default: '', kind: 'resource', label: 'Recurso' },
      Quantidade: { default: 1, kind: 'expression', label: 'Quantidade' },
      ...queueProps(),
    },
    processes: { OnEntered: [seizeStep, { step: 'transfer' }] },
  },
  {
    name: 'Libertar',
    label: 'Libertar recurso',
    icon: '⏏',
    group: 'fluxo',
    description: 'Devolve unidades de um recurso.',
    properties: {
      Recurso: { default: '', kind: 'resource', label: 'Recurso' },
      Quantidade: { default: 1, kind: 'expression', label: 'Quantidade' },
    },
    processes: { OnEntered: [releaseStep, { step: 'transfer' }] },
  },
  {
    name: 'Esperar',
    label: 'Esperar',
    icon: '⏱',
    group: 'fluxo',
    description: 'Atrasa a entidade durante um tempo.',
    properties: { Duracao: { default: 'EXPO(1)', kind: 'expression', label: 'Duração' } },
    processes: { OnEntered: [{ step: 'delay', time: { prop: 'Duracao' } }, { step: 'transfer' }] },
  },
  {
    name: 'Registar',
    label: 'Registar',
    icon: '✎',
    group: 'fluxo',
    description: 'Regista uma estatística de observação sempre que uma entidade passa.',
    properties: {
      Nome: { default: 'Estatistica1', kind: 'text', label: 'Nome da estatística' },
      Tipo: {
        default: 'Intervalo',
        kind: 'choice',
        label: 'Tipo',
        choices: [
          { value: 'Intervalo', label: 'Intervalo (TNOW − instante guardado)' },
          { value: 'EntrePassagens', label: 'Tempo entre passagens' },
          { value: 'Contagem', label: 'Contagem' },
          { value: 'Expressao', label: 'Expressão' },
        ],
      },
      Desde: { default: 'createTime', kind: 'text', label: 'Desde (atributo ou variável)', showIf: { prop: 'Tipo', in: ['Intervalo'] } },
      Expressao: { default: 0, kind: 'expression', label: 'Expressão', showIf: { prop: 'Tipo', in: ['Expressao'] } },
    },
    processes: {
      OnEntered: [
        { step: 'record', name: { prop: 'Nome' }, kind: { prop: 'Tipo' }, since: { prop: 'Desde' }, value: { prop: 'Expressao' } },
        { step: 'transfer' },
      ],
    },
  },
  {
    name: 'Eliminar',
    label: 'Eliminar',
    icon: '■',
    group: 'fluxo',
    description: 'A entidade sai do sistema.',
    processes: { OnEntered: [{ step: 'destroy' }] },
  },
];

export const BASE_LIBRARY: ObjectTypeDef[] = [
  {
    name: 'Source',
    group: 'objetos',
    icon: '⊕',
    description: 'Cria entidades com um intervalo entre chegadas e envia-as pela ligação de saída.',
    properties: {
      InterarrivalTime: {
        default: { dist: 'exponential', mean: 1 },
        kind: 'distribution',
        description: 'Tempo entre chegadas.',
      },
      FirstArrival: { default: 0, kind: 'distribution', description: 'Instante da primeira chegada.' },
      EntitiesPerArrival: { default: 1, kind: 'integer', description: 'Entidades criadas em cada chegada.' },
      MaxArrivals: { default: null, kind: 'integer', description: 'Número máximo de chegadas (vazio = sem limite).' },
    },
    processes: {
      OnRunStart: [
        { step: 'delay', time: { prop: 'FirstArrival' } },
        {
          step: 'repeat',
          count: { prop: 'MaxArrivals' },
          steps: [
            { step: 'repeat', count: { prop: 'EntitiesPerArrival' }, steps: [{ step: 'create', steps: [{ step: 'transfer' }] }] },
            { step: 'delay', time: { prop: 'InterarrivalTime' } },
          ],
        },
      ],
    },
  },
  {
    name: 'Server',
    group: 'objetos',
    icon: '▣',
    description: 'Posto com capacidade limitada: as entidades esperam em fila, são processadas e seguem.',
    properties: {
      Capacity: { default: 1, kind: 'integer', description: 'Número de unidades (ex.: operadores) em paralelo.' },
      ProcessingTime: {
        default: { dist: 'exponential', mean: 1 },
        kind: 'distribution',
        description: 'Tempo de processamento de cada entidade.',
      },
    },
    processes: {
      OnEntered: [
        { step: 'seize' },
        { step: 'delay', time: { prop: 'ProcessingTime' } },
        { step: 'release' },
        { step: 'transfer' },
      ],
    },
  },
  {
    name: 'Sink',
    group: 'objetos',
    icon: '⊗',
    description: 'Saída do sistema: regista o tempo em sistema e destrói as entidades.',
    processes: {
      OnEntered: [{ step: 'destroy' }],
    },
  },
  ...FLOW_BLOCKS,
];
