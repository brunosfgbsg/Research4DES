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
      PrimeiraChegada: { default: 0, kind: 'expression', label: 'Primeira chegada', description: 'Instante da primeira chegada.' },
      Lote: { default: 1, kind: 'expression', label: 'Número de entidades por chegada' },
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
    name: 'Reter',
    label: 'Reter',
    icon: '✋',
    group: 'fluxo',
    description: 'Retém as entidades na fila do bloco até a condição ser verdadeira, chegar o sinal ou passar o tempo máximo.',
    properties: {
      Modo: { default: 'Condicao', kind: 'choice', label: 'Esperar por', choices: [
        { value: 'Condicao', label: 'Condição' },
        { value: 'Sinal', label: 'Sinal' },
        { value: 'Tempo', label: 'Tempo máximo de espera' },
      ] },
      Condicao: { default: 'TNOW >= 10', kind: 'expression', label: 'Deixar passar quando', showIf: { prop: 'Modo', in: ['Condicao'] },
        description: 'Expressão lógica, testada depois de cada acontecimento com os atributos da primeira entidade da fila.' },
      CodigoSinal: { default: 1, kind: 'expression', label: 'Código do sinal', showIf: { prop: 'Modo', in: ['Sinal'] },
        description: 'Avaliado à chegada; pode usar atributos da entidade.' },
      TempoMaximo: { default: 'EXPO(1)', kind: 'expression', label: 'Tempo máximo de espera', showIf: { prop: 'Modo', in: ['Tempo'] } },
      Libertar: { default: 1, kind: 'expression', label: 'Entidades a libertar', showIf: { prop: 'Modo', in: ['Condicao', 'Tempo'] } },
      ...queueProps(),
    },
    processes: {
      OnEntered: [
        { step: 'hold', mode: { prop: 'Modo' }, condition: { prop: 'Condicao' }, signal: { prop: 'CodigoSinal' }, maxTime: { prop: 'TempoMaximo' },
          release: { prop: 'Libertar' }, discipline: { prop: 'Disciplina' }, attribute: { prop: 'AtributoFila' } },
        { step: 'transfer' },
      ],
    },
  },
  {
    name: 'Sinal',
    label: 'Sinal',
    icon: '📣',
    group: 'fluxo',
    description: 'Envia um sinal que liberta as entidades à espera desse código (Reter em modo sinal e Juntar flexível). A entidade segue logo.',
    properties: {
      CodigoSinal: { default: 1, kind: 'expression', label: 'Código do sinal' },
      MaximoLibertar: { default: null, kind: 'expression', label: 'Máximo a libertar por bloco', description: 'Vazio = todas.' },
    },
    processes: { OnEntered: [{ step: 'signal', code: { prop: 'CodigoSinal' }, limit: { prop: 'MaximoLibertar' } }, { step: 'transfer' }] },
  },
  {
    name: 'Sincronizar',
    label: 'Sincronizar',
    icon: '🔗',
    group: 'fluxo',
    description: 'Espera por uma entidade em cada entrada e deixa-as sair ao mesmo tempo.',
    inputs: { numbered: 'Entradas' },
    outputs: { numbered: 'Entradas', when: { prop: 'Agrupar', map: { Sim: ['1'] } } },
    properties: {
      Entradas: { default: '2', kind: 'choice', label: 'Número de entradas', choices: ['2', '3', '4', '5'].map((v) => ({ value: v, label: v })) },
      Modo: { default: 'Quaisquer', kind: 'choice', label: 'Sincronizar', choices: [
        { value: 'Quaisquer', label: 'Quaisquer entidades' },
        { value: 'Atributo', label: 'Com o mesmo valor de um atributo' },
      ] },
      Atributo: { default: '', kind: 'text', label: 'Atributo', showIf: { prop: 'Modo', in: ['Atributo'] } },
      Agrupar: { default: 'Nao', kind: 'choice', label: 'Juntar num grupo', choices: [
        { value: 'Nao', label: 'Não: cada uma sai pela saída da sua entrada' },
        { value: 'Sim', label: 'Sim: saem juntas pela saída 1' },
      ] },
      TipoGrupo: { default: 'Temporario', kind: 'choice', label: 'Tipo de grupo', showIf: { prop: 'Agrupar', in: ['Sim'] }, choices: [
        { value: 'Temporario', label: 'Temporário (o Separar devolve-as)' },
        { value: 'Permanente', label: 'Permanente (as outras saem do sistema)' },
      ] },
    },
    processes: {
      OnEntered: [{ step: 'match', inputs: { prop: 'Entradas' }, by: { prop: 'Modo' }, attribute: { prop: 'Atributo' }, group: { prop: 'Agrupar' }, groupKind: { prop: 'TipoGrupo' } }],
    },
  },
  {
    name: 'Juntar',
    label: 'Juntar',
    icon: '📦',
    group: 'fluxo',
    description: 'Forma lotes. O lote segue como uma só entidade: a primeira da fila leva as outras.',
    properties: {
      Tamanho: { default: 2, kind: 'expression', label: 'Tamanho do lote' },
      Modo: { default: 'Quaisquer', kind: 'choice', label: 'Juntar', choices: [
        { value: 'Quaisquer', label: 'Quaisquer entidades' },
        { value: 'Atributo', label: 'Com o mesmo valor de um atributo' },
      ] },
      Atributo: { default: '', kind: 'text', label: 'Atributo', showIf: { prop: 'Modo', in: ['Atributo'] } },
      TipoLote: { default: 'Temporario', kind: 'choice', label: 'Tipo de lote', choices: [
        { value: 'Temporario', label: 'Temporário (o Separar devolve as entidades)' },
        { value: 'Permanente', label: 'Permanente (as outras saem do sistema)' },
      ] },
      Flexivel: { default: 'Nao', kind: 'choice', label: 'Flexível', choices: [
        { value: 'Nao', label: 'Não: espera pelo lote completo' },
        { value: 'Sim', label: 'Sim: forma o lote mais cedo' },
      ] },
      Condicao: { default: null, kind: 'expression', label: 'Condição', showIf: { prop: 'Flexivel', in: ['Sim'] }, description: 'Vazio = não se usa.' },
      CodigoSinal: { default: null, kind: 'expression', label: 'Sinal', showIf: { prop: 'Flexivel', in: ['Sim'] }, description: 'Vazio = não se usa.' },
      TempoMaximo: { default: null, kind: 'expression', label: 'Tempo máximo de espera', showIf: { prop: 'Flexivel', in: ['Sim'] },
        description: 'Desde a chegada da primeira entidade do lote. Vazio = não se usa.' },
      ...queueProps(),
    },
    processes: {
      OnEntered: [
        { step: 'batch', size: { prop: 'Tamanho' }, by: { prop: 'Modo' }, attribute: { prop: 'Atributo' }, kind: { prop: 'TipoLote' }, flexible: { prop: 'Flexivel' },
          condition: { prop: 'Condicao' }, signal: { prop: 'CodigoSinal' }, maxTime: { prop: 'TempoMaximo' }, discipline: { prop: 'Disciplina' }, queueAttribute: { prop: 'AtributoFila' } },
        { step: 'transfer' },
      ],
    },
  },
  {
    name: 'Separar',
    label: 'Separar',
    icon: '✂️',
    group: 'fluxo',
    description: 'Desfaz um lote ou cria cópias da entidade.',
    outputs: { fixed: ['out'], when: { prop: 'Acao', map: { Duplicar: ['Original', 'Copias'] } } },
    properties: {
      Acao: { default: 'Desfazer', kind: 'choice', label: 'Ação', choices: [
        { value: 'Desfazer', label: 'Desfazer o lote' },
        { value: 'Duplicar', label: 'Duplicar a entidade' },
      ] },
      Copias: { default: 1, kind: 'expression', label: 'Número de cópias', showIf: { prop: 'Acao', in: ['Duplicar'] } },
    },
    processes: { OnEntered: [{ step: 'separate', mode: { prop: 'Acao' }, copies: { prop: 'Copias' } }] },
  },
  {
    name: 'Atribuir',
    label: 'Atribuir',
    icon: '=',
    group: 'fluxo',
    description: 'Calcula valores de variáveis globais e de atributos da entidade.',
    properties: { Atribuicoes: { default: [{ kind: 'attribute', target: 'Atributo1', value: 1 }], kind: 'assignments', label: 'Atribuições' } },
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
    name: 'Subprocesso',
    label: 'Subprocesso',
    icon: '▣',
    group: 'fluxo',
    description: 'Contém um fluxo próprio (abra-o com ⤢): a Entrada recebe as entidades e a Saída devolve-as ao fluxo de fora.',
    processes: { OnEntered: [{ step: 'transfer' }] },
  },
  {
    name: 'EntradaSub',
    label: 'Entrada',
    icon: '⇥',
    group: 'interno',
    description: 'Entrada do subprocesso: liga ao primeiro bloco de dentro.',
    processes: { OnRunStart: [{ step: 'create', entityType: 'X', steps: [{ step: 'transfer' }] }] },
  },
  {
    name: 'SaidaSub',
    label: 'Saída',
    icon: '⇤',
    group: 'interno',
    description: 'Saída do subprocesso: as entidades que chegam aqui seguem pela ligação de saída do subprocesso.',
    processes: { OnEntered: [{ step: 'destroy' }] },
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
