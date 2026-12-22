/**
 * Textos de ajuda da interface, em português e inglês: o que faz cada bloco, o que representa
 * cada propriedade e o que devolve cada função das expressões. Usados no separador Ajuda das
 * Definições, na janela Ajuda e nas pop-ups dos títulos das propriedades.
 */
import { FLOW_BLOCKS, MATH_FUNCS, QUEUE_FUNCS, RANDOM_FUNCS, RESOURCE_FUNCS, type PropertyDef } from '../engine';
import { tr } from './i18n';

/** [português, inglês] */
export type Text2 = readonly [string, string];
const t2 = (x: Text2): string => tr(x[0], x[1]);

// ---------- blocos ----------

export const BLOCK_HELP: Record<string, Text2> = {
  Criar: [
    'Faz entrar entidades no sistema. A primeira chega no instante indicado e as seguintes separadas pelo intervalo entre chegadas, até ao máximo de chegadas (se houver).',
    'Brings entities into the system. The first arrives at the given time and the next ones are separated by the time between arrivals, up to the maximum number of arrivals (if any).',
  ],
  Processo: [
    'Representa uma atividade com recurso: a entidade espera na fila até haver unidades livres, ocupa-as, demora a duração indicada e liberta-as. A Ação permite fazer só parte destes passos.',
    'Represents an activity with a resource: the entity waits in the queue until units are free, seizes them, takes the given duration and releases them. The Action lets it do only some of these steps.',
  ],
  Decidir: [
    'Escolhe por que saída segue cada entidade. Por probabilidade, sorteia um ramo; por condição, segue o primeiro ramo verdadeiro. Se nenhum servir, sai por Senão.',
    'Chooses the output each entity follows. By probability, it draws a branch at random; by condition, it follows the first true branch. If none applies, the entity leaves through Else.',
  ],
  Reter: [
    'Retém as entidades numa fila até uma condição ser verdadeira, chegar um sinal com o código certo ou passar um tempo máximo.',
    'Holds entities in a queue until a condition is true, a signal with the right code arrives or a maximum time passes.',
  ],
  Sinal: [
    'Quando uma entidade passa, envia um código que liberta as entidades à espera dele nos blocos Reter (modo sinal) e forma os lotes dos Juntar flexíveis. A entidade segue sem esperar.',
    'When an entity passes, it sends a code that releases the entities waiting for it in Hold blocks (signal mode) and forms the batches of flexible Batch blocks. The entity moves on without waiting.',
  ],
  Sincronizar: [
    'Tem várias entradas, cada uma com a sua fila. Quando há uma entidade em cada entrada, saem todas no mesmo instante, separadas ou juntas num grupo.',
    'Has several inputs, each with its own queue. When there is an entity at every input, they all leave at the same time, separately or joined into a group.',
  ],
  Juntar: [
    'Acumula entidades na fila até completar um lote. O lote segue como uma só entidade. Se for flexível, pode formar-se antes de estar completo.',
    'Accumulates entities in the queue until a batch is complete. The batch moves on as a single entity. If flexible, it can be formed before it is complete.',
  ],
  Separar: [
    'Desfaz um lote temporário, devolvendo as entidades que o formavam, ou cria cópias da entidade, que saem por uma saída própria.',
    'Splits a temporary batch, giving back the entities that formed it, or creates copies of the entity, which leave through their own output.',
  ],
  Atribuir: [
    'Muda, sem gastar tempo, o valor de variáveis globais e de atributos da entidade que passa. As atribuições fazem-se por ordem, de cima para baixo.',
    'Changes, taking no time, the value of global variables and of attributes of the passing entity. Assignments are made in order, from top to bottom.',
  ],
  Ocupar: [
    'A entidade espera na fila até haver unidades livres do recurso, ocupa-as e segue. As unidades ficam ocupadas até passar num Libertar.',
    'The entity waits in the queue until units of the resource are free, seizes them and moves on. The units stay busy until it passes through a Release.',
  ],
  Libertar: [
    'Devolve unidades de um recurso ocupadas antes, que ficam logo disponíveis para quem está à espera. Não gasta tempo.',
    'Returns units of a resource seized earlier, which become available at once to whoever is waiting. It takes no time.',
  ],
  Esperar: [
    'Atrasa cada entidade durante a duração indicada. Não usa recursos nem tem fila: podem lá estar várias entidades ao mesmo tempo.',
    'Delays each entity for the given duration. It uses no resources and has no queue: several entities can be there at the same time.',
  ],
  Registar: [
    'Recolhe uma observação sempre que passa uma entidade: um intervalo de tempo, o tempo entre passagens, uma contagem ou o valor de uma expressão. Aparece nos resultados com o nome indicado.',
    'Collects an observation whenever an entity passes: a time interval, the time between passages, a count or the value of an expression. It appears in the results under the given name.',
  ],
  Subprocesso: [
    'Agrupa um fluxo numa só caixa, para simplificar o modelo. Abra-o com ⤢: as entidades entram pela Entrada e voltam ao fluxo de fora pela Saída.',
    'Groups a flow into a single box, to simplify the model. Open it with ⤢: entities come in through the Entry and return to the outer flow through the Exit.',
  ],
  EntradaSub: [
    'Ponto por onde as entidades entram no subprocesso. Ligue-o ao primeiro bloco de dentro.',
    'Point where entities enter the subprocess. Connect it to the first block inside.',
  ],
  SaidaSub: [
    'Ponto por onde as entidades saem do subprocesso e continuam no fluxo de fora.',
    'Point where entities leave the subprocess and continue in the outer flow.',
  ],
  Eliminar: [
    'Fim do fluxo: a entidade sai do sistema e regista-se o tempo que lá passou.',
    'End of the flow: the entity leaves the system and the time it spent there is recorded.',
  ],
  Source: [
    'Objeto que cria entidades com um intervalo entre chegadas e as envia pela ligação de saída.',
    'Object that creates entities with a time between arrivals and sends them through the output connection.',
  ],
  Server: [
    'Posto com capacidade própria: as entidades esperam em fila, são processadas e seguem.',
    'Station with its own capacity: entities wait in a queue, are processed and move on.',
  ],
  Sink: [
    'Saída do sistema: regista o tempo em sistema e elimina as entidades.',
    'System exit: records the time in system and disposes of the entities.',
  ],
};

// ---------- propriedades dos blocos ----------

/** Chave "Bloco.Propriedade"; "*.Propriedade" serve para todos os blocos que a têm. */
export const PROP_HELP: Record<string, Text2> = {
  '*.Disciplina': [
    'Ordem por que são servidas as entidades em fila: chegada (FIFO), a última primeiro (LIFO) ou pelo valor de um atributo.',
    'Order in which queued entities are served: arrival (FIFO), last one first (LIFO) or by the value of an attribute.',
  ],
  '*.AtributoFila': [
    'Atributo que define a prioridade na fila, do menor para o maior valor ou ao contrário, conforme a disciplina.',
    'Attribute that sets the priority in the queue, from lowest to highest value or the other way round, depending on the discipline.',
  ],
  '*.Recurso': ['Recurso do modelo que este bloco usa. A capacidade define-se no separador Modelo.', 'Model resource this block uses. Its capacity is set in the Model tab.'],
  'Processo.Acao': [
    'Passos que o bloco faz: ocupar o recurso, esperar e libertá-lo, ou só parte deles.',
    'Steps the block performs: seize the resource, delay and release it, or only some of them.',
  ],
  'Processo.Quantidade': ['Unidades do recurso que cada entidade ocupa ou liberta.', 'Units of the resource each entity seizes or releases.'],
  'Processo.Duracao': ['Tempo que a atividade demora para cada entidade.', 'Time the activity takes for each entity.'],
  'Criar.TipoEntidade': ['Nome do tipo das entidades criadas. Os resultados são separados por tipo.', 'Name of the type of the created entities. Results are split by type.'],
  'Criar.Intervalo': ['Tempo entre duas chegadas seguidas.', 'Time between two consecutive arrivals.'],
  'Criar.PrimeiraChegada': ['Instante da simulação em que ocorre a primeira chegada.', 'Simulation time at which the first arrival happens.'],
  'Criar.Lote': ['Quantas entidades entram ao mesmo tempo em cada chegada.', 'How many entities come in at the same time at each arrival.'],
  'Criar.MaximoChegadas': ['Número de chegadas depois do qual o bloco deixa de criar entidades. Vazio = sem limite.', 'Number of arrivals after which the block stops creating entities. Empty = no limit.'],
  'Decidir.Modo': ['Como se escolhe o ramo: por sorteio ou testando condições.', 'How the branch is chosen: at random or by testing conditions.'],
  'Decidir.Ramos': [
    'Saídas possíveis. Cada ramo tem um nome (o da saída) e uma probabilidade de 0 a 1 ou uma condição.',
    'Possible outputs. Each branch has a name (that of the output) and a probability from 0 to 1 or a condition.',
  ],
  'Reter.Modo': ['O que liberta as entidades retidas: uma condição, um sinal ou a passagem do tempo.', 'What releases the held entities: a condition, a signal or the passing of time.'],
  'Reter.Condicao': [
    'Expressão lógica. As entidades passam quando for verdadeira. Usa os atributos da primeira da fila.',
    'Logical expression. Entities go through when it is true. It uses the attributes of the first in the queue.',
  ],
  'Reter.CodigoSinal': ['Número do sinal por que a entidade espera. É avaliado quando ela chega.', 'Number of the signal the entity waits for. It is evaluated when the entity arrives.'],
  'Reter.TempoMaximo': ['Tempo ao fim do qual a entidade é libertada.', 'Time after which the entity is released.'],
  'Reter.Libertar': ['Quantas entidades saem da fila de cada vez que há libertação.', 'How many entities leave the queue each time there is a release.'],
  'Sinal.CodigoSinal': ['Número do sinal enviado. Só reagem os blocos à espera deste código.', 'Number of the signal sent. Only blocks waiting for this code react.'],
  'Sinal.MaximoLibertar': ['Máximo de entidades que cada bloco Reter liberta com este sinal. Vazio = todas.', 'Maximum number of entities each Hold block releases with this signal. Empty = all.'],
  'Sincronizar.Entradas': ['Quantas entradas tem o bloco. É preciso uma entidade em cada uma.', 'How many inputs the block has. One entity is needed at each of them.'],
  'Sincronizar.Modo': [
    'Se combina quaisquer entidades ou só as que têm o mesmo valor num atributo (por exemplo, o número da encomenda).',
    'Whether it matches any entities or only those with the same value of an attribute (for example, the order number).',
  ],
  'Sincronizar.Atributo': ['Atributo cujo valor tem de ser igual nas entidades a sincronizar.', 'Attribute whose value must be equal in the entities to match.'],
  'Sincronizar.Agrupar': ['Se as entidades saem separadas, cada uma pela sua saída, ou juntas como uma só.', 'Whether entities leave separately, each through its own output, or together as one.'],
  'Sincronizar.TipoGrupo': [
    'Temporário: o Separar pode devolver as entidades. Permanente: fica só uma e as outras saem do sistema.',
    'Temporary: Separate can give the entities back. Permanent: only one stays and the others leave the system.',
  ],
  'Juntar.Tamanho': ['Número de entidades que completam um lote.', 'Number of entities that complete a batch.'],
  'Juntar.Modo': ['Se junta quaisquer entidades ou só as que têm o mesmo valor num atributo.', 'Whether it batches any entities or only those with the same value of an attribute.'],
  'Juntar.Atributo': ['Atributo cujo valor tem de ser igual em todas as entidades do lote.', 'Attribute whose value must be equal in all entities of the batch.'],
  'Juntar.TipoLote': [
    'Temporário: o Separar pode desfazer o lote. Permanente: fica só uma entidade e as outras saem do sistema.',
    'Temporary: Separate can split the batch. Permanent: only one entity stays and the others leave the system.',
  ],
  'Juntar.Flexivel': ['Permite formar o lote incompleto, por condição, sinal ou tempo máximo.', 'Allows an incomplete batch to be formed, by condition, signal or maximum time.'],
  'Juntar.Condicao': ['Quando esta expressão for verdadeira, forma o lote com as entidades que já lá estão. Vazio = não se usa.', 'When this expression is true, the batch is formed with the entities already there. Empty = not used.'],
  'Juntar.CodigoSinal': ['Código do sinal que forma o lote antes de estar completo. Vazio = não se usa.', 'Code of the signal that forms the batch before it is complete. Empty = not used.'],
  'Juntar.TempoMaximo': ['Tempo, desde a chegada da primeira entidade do lote, ao fim do qual ele se forma. Vazio = não se usa.', 'Time, since the arrival of the first entity of the batch, after which it is formed. Empty = not used.'],
  'Separar.Acao': ['Se desfaz um lote ou se duplica a entidade.', 'Whether it splits a batch or duplicates the entity.'],
  'Separar.Copias': ['Quantas cópias se criam, além da entidade original.', 'How many copies are created, besides the original entity.'],
  'Atribuir.Atribuicoes': [
    'Lista de valores a mudar. Em cada linha escolha atributo ou variável, qual, e o novo valor (número ou expressão).',
    'List of values to change. In each row choose attribute or variable, which one, and the new value (number or expression).',
  ],
  'Ocupar.Quantidade': ['Unidades do recurso que cada entidade ocupa.', 'Units of the resource each entity seizes.'],
  'Libertar.Quantidade': ['Unidades do recurso que cada entidade devolve.', 'Units of the resource each entity returns.'],
  'Esperar.Duracao': ['Tempo que cada entidade fica no bloco.', 'Time each entity stays in the block.'],
  'Registar.Nome': ['Nome com que a estatística aparece nos resultados.', 'Name under which the statistic appears in the results.'],
  'Registar.Tipo': ['O que se regista: um intervalo de tempo, o tempo entre passagens, uma contagem ou uma expressão.', 'What is recorded: a time interval, the time between passages, a count or an expression.'],
  'Registar.Desde': [
    'Atributo ou variável com o instante inicial do intervalo. createTime é o instante em que a entidade foi criada.',
    'Attribute or variable with the start time of the interval. createTime is the time the entity was created.',
  ],
  'Registar.Expressao': ['Valor registado de cada vez que passa uma entidade.', 'Value recorded each time an entity passes.'],
  'Source.InterarrivalTime': ['Tempo entre duas chegadas seguidas.', 'Time between two consecutive arrivals.'],
  'Source.FirstArrival': ['Instante da simulação em que ocorre a primeira chegada.', 'Simulation time at which the first arrival happens.'],
  'Source.EntitiesPerArrival': ['Quantas entidades entram ao mesmo tempo em cada chegada.', 'How many entities come in at the same time at each arrival.'],
  'Source.MaxArrivals': ['Número de chegadas depois do qual deixa de criar entidades. Vazio = sem limite.', 'Number of arrivals after which it stops creating entities. Empty = no limit.'],
  'Server.Capacity': ['Quantas entidades podem ser processadas ao mesmo tempo (por exemplo, operadores).', 'How many entities can be processed at the same time (for example, operators).'],
  'Server.ProcessingTime': ['Tempo de processamento de cada entidade.', 'Processing time of each entity.'],
};

/**
 * Texto de uma propriedade. lineage: o tipo e os seus antecessores, do mais antigo para o próprio.
 * As propriedades criadas pelo utilizador usam a descrição que tiverem, ou um texto geral.
 */
export function propHelp(lineage: string[], name: string, def?: PropertyDef): string {
  for (const type of [...lineage].reverse()) {
    const x = PROP_HELP[`${type}.${name}`];
    if (x) return t2(x);
  }
  if (PROP_HELP[`*.${name}`]) return t2(PROP_HELP[`*.${name}`]);
  return def?.description || tr('Propriedade criada neste tipo de objeto. Os processos do tipo usam o valor que aqui puser.', 'Property created in this object type. The processes of the type use the value you enter here.');
}

export function blockHelp(name: string, fallback = ''): string {
  return BLOCK_HELP[name] ? t2(BLOCK_HELP[name]) : fallback;
}

// ---------- outros campos dos painéis ----------

export const FIELD_HELP = {
  // objeto e ligação
  objName: ['Nome único do bloco. Aparece na tela e nos resultados; a fila do bloco chama-se Fila_ seguido deste nome.', 'Unique name of the block. It appears on the canvas and in the results; the queue of the block is called Fila_ followed by this name.'],
  visualModel: ['Endereço de um modelo 3D (.glb ou .gltf) para representar o objeto. Vazio = forma de base.', 'Address of a 3D model (.glb or .gltf) to represent the object. Empty = basic shape.'],
  visualScale: ['Tamanho do modelo 3D: 1 é o original, 2 é o dobro.', 'Size of the 3D model: 1 is the original, 2 is double.'],
  visualRotation: ['Ângulo, em graus, a que o modelo 3D é rodado.', 'Angle, in degrees, by which the 3D model is rotated.'],
  linkWeight: [
    'Quando da mesma saída partem várias ligações, a probabilidade de seguir por esta é proporcional ao peso.',
    'When several connections start from the same output, the probability of following this one is proportional to the weight.',
  ],
  linkTravel: ['Tempo que a entidade leva a percorrer a ligação. 0 = passa logo para o bloco seguinte.', 'Time the entity takes to travel the connection. 0 = it goes straight to the next block.'],
  align: ['Alinha ou distribui na tela os blocos selecionados. Não altera a simulação.', 'Aligns or distributes the selected blocks on the canvas. It does not change the simulation.'],
  // modelo
  modelName: ['Nome do modelo. É também o nome do ficheiro ao guardar.', 'Name of the model. It is also the file name when saving.'],
  modelDescription: ['Notas livres sobre o modelo. Não alteram a simulação.', 'Free notes about the model. They do not change the simulation.'],
  modelUnit: ['Unidade de todos os tempos do modelo (por exemplo, min). É só uma etiqueta: a app não converte valores.', 'Unit of all times in the model (for example, min). It is only a label: the app does not convert values.'],
  modelEntity: ['Endereço de um modelo 3D (.glb) para representar as entidades na vista 3D. Vazio = esfera.', 'Address of a 3D model (.glb) to represent the entities in the 3D view. Empty = sphere.'],
  parameters: [
    'Valores de entrada do modelo, que as experiências e a Decisão autónoma podem fazer variar. Usam-se nos blocos pelo nome.',
    'Input values of the model, which experiments and the Autonomous decision can vary. They are used in blocks by name.',
  ],
  paramName: ['Nome por que o parâmetro é usado nas propriedades e nas expressões.', 'Name by which the parameter is used in properties and expressions.'],
  paramValue: ['Valor usado ao correr o modelo.', 'Value used when running the model.'],
  paramInteger: ['Ligado, os cenários gerados na Decisão autónoma só usam valores inteiros (por exemplo, número de operadores).', 'On, the scenarios generated in the Autonomous decision only use integer values (for example, number of operators).'],
  paramDescription: ['Nota sobre o que o parâmetro representa. Não altera a simulação.', 'Note about what the parameter represents. It does not change the simulation.'],
  resources: ['Meios partilhados pelos blocos, como operadores ou máquinas.', 'Means shared by the blocks, such as operators or machines.'],
  resourceName: ['Nome por que o recurso é escolhido nos blocos e usado nas expressões.', 'Name by which the resource is chosen in blocks and used in expressions.'],
  resourceCapacity: ['Quantas unidades do recurso existem. Número ou função, calculada no início de cada réplica. Para ter unidades inteiras, use round().', 'How many units of the resource there are. Number or function, computed at the start of each replication. For whole units, use round().'],
  variables: ['Valores globais do modelo, iguais para todas as entidades. Os blocos Atribuir podem mudá-los.', 'Global values of the model, the same for all entities. Assign blocks can change them.'],
  variableName: ['Nome por que a variável é usada nas expressões e nos blocos Atribuir.', 'Name by which the variable is used in expressions and in Assign blocks.'],
  variableValue: ['Número ou função que dá o valor da variável. É calculado no início de cada réplica.', 'Number or function that gives the value of the variable. It is computed at the start of each replication.'],
  attributes: ['Características de cada entidade: cada uma tem o seu próprio valor.', 'Characteristics of each entity: each one has its own value.'],
  attributeName: ['Nome por que o atributo é usado nas expressões e nos blocos Atribuir.', 'Name by which the attribute is used in expressions and in Assign blocks.'],
  attributeValue: ['Número ou função que dá o valor com que cada entidade começa. É calculado quando ela é criada.', 'Number or function that gives the value each entity starts with. It is computed when the entity is created.'],
  // distribuições
  min: ['Menor valor possível.', 'Lowest possible value.'],
  max: ['Maior valor possível.', 'Highest possible value.'],
  mean: ['Valor médio da distribuição.', 'Mean value of the distribution.'],
  mode: ['Valor mais provável.', 'Most likely value.'],
  std: ['Dispersão dos valores em torno da média.', 'Spread of the values around the mean.'],
  k: ['Número de fases exponenciais somadas. Quanto maior, menor a variabilidade.', 'Number of exponential phases added up. The larger, the lower the variability.'],
  shape: ['Parâmetro que define a forma da curva.', 'Parameter that sets the shape of the curve.'],
  scale: ['Parâmetro que estica ou encolhe a distribuição.', 'Parameter that stretches or shrinks the distribution.'],
  values: ['Valores possíveis, separados por ponto e vírgula.', 'Possible values, separated by semicolons.'],
  probs: ['Probabilidade de cada valor, pela mesma ordem. Têm de somar 1.', 'Probability of each value, in the same order. They must add up to 1.'],
  // editor de tipos
  typeName: ['Nome deste tipo de objeto, como aparece na paleta.', 'Name of this object type, as shown in the palette.'],
  typeProcesses: [
    'Sequências de passos do objeto. OnRunStart corre no início da réplica e OnEntered para cada entidade que chega.',
    'Sequences of steps of the object. OnRunStart runs at the start of the replication and OnEntered for each entity that arrives.',
  ],
  typeProperties: ['Valores que se podem definir em cada objeto deste tipo e que os passos usam.', 'Values that can be set in each object of this type and that the steps use.'],
  typeStates: ['Valores que o objeto guarda e muda durante a simulação.', 'Values the object keeps and changes during the simulation.'],
  stepTime: ['Tempo que a entidade espera neste passo.', 'Time the entity waits in this step.'],
  stepUnits: ['Unidades de capacidade a ocupar ou libertar. Vazio = 1.', 'Units of capacity to seize or release. Empty = 1.'],
  stepCount: ['Quantas vezes se repetem os passos. Vazio = sempre.', 'How many times the steps are repeated. Empty = forever.'],
  stepTarget: ['Onde se guarda o valor: num atributo da entidade ou num estado do objeto.', 'Where the value is stored: in an attribute of the entity or in a state of the object.'],
  stepValue: ['Valor a guardar ou a registar.', 'Value to store or record.'],
  stepDecideType: ['Se o caminho é sorteado ou depende de uma comparação.', 'Whether the path is drawn at random or depends on a comparison.'],
  stepLeft: ['Primeiro valor da comparação.', 'First value of the comparison.'],
  stepOperator: ['Como se comparam os dois valores.', 'How the two values are compared.'],
  stepRight: ['Segundo valor da comparação.', 'Second value of the comparison.'],
  stepProbability: ['Probabilidade, de 0 a 1, de seguir pelos passos de "Se sim".', 'Probability, from 0 to 1, of following the "If yes" steps.'],
  stepProcess: ['Processo deste tipo que é executado antes de continuar.', 'Process of this type that runs before continuing.'],
  stepStatName: ['Nome com que a estatística aparece nos resultados.', 'Name under which the statistic appears in the results.'],
} as const satisfies Record<string, Text2>;

export type FieldHelpKey = keyof typeof FIELD_HELP;
export const fieldHelp = (k: FieldHelpKey): string => t2(FIELD_HELP[k]);

// ---------- funções das expressões ----------

/** Como se escreve ([pt, en]) e o que devolve. */
export const FUNC_HELP: Record<string, { use: Text2; text: Text2 }> = {
  UNIF: { use: ['UNIF(mín, máx)', 'UNIF(min, max)'], text: ['Valor ao acaso entre o mínimo e o máximo, todos igualmente prováveis.', 'Random value between the minimum and the maximum, all equally likely.'] },
  EXPO: { use: ['EXPO(média)', 'EXPO(mean)'], text: ['Valor ao acaso da distribuição exponencial. Usa-se muito no tempo entre chegadas.', 'Random value from the exponential distribution. Often used for the time between arrivals.'] },
  NORM: { use: ['NORM(média, desvio)', 'NORM(mean, std)'], text: ['Valor ao acaso da distribuição normal. Pode dar valores negativos.', 'Random value from the normal distribution. It can give negative values.'] },
  TRIA: { use: ['TRIA(mín, moda, máx)', 'TRIA(min, mode, max)'], text: ['Valor ao acaso da distribuição triangular. Útil quando só se conhecem o mínimo, o mais provável e o máximo.', 'Random value from the triangular distribution. Useful when only the minimum, the most likely and the maximum are known.'] },
  LOGN: { use: ['LOGN(média, desvio)', 'LOGN(mean, std)'], text: ['Valor ao acaso da distribuição lognormal: sempre positivo, com alguns valores muito altos. A média e o desvio são os da própria variável.', 'Random value from the lognormal distribution: always positive, with a few very high values. The mean and deviation are those of the variable itself.'] },
  ERLA: { use: ['ERLA(média, k)', 'ERLA(mean, k)'], text: ['Valor ao acaso da distribuição Erlang: soma de k fases exponenciais, com a média total indicada.', 'Random value from the Erlang distribution: sum of k exponential phases, with the given total mean.'] },
  WEIB: { use: ['WEIB(forma, escala)', 'WEIB(shape, scale)'], text: ['Valor ao acaso da distribuição Weibull. Usa-se muito no tempo até uma avaria.', 'Random value from the Weibull distribution. Often used for the time to failure.'] },
  GAMM: { use: ['GAMM(forma, escala)', 'GAMM(shape, scale)'], text: ['Valor ao acaso da distribuição gama. A média é forma × escala.', 'Random value from the gamma distribution. The mean is shape × scale.'] },
  NEF: { use: ['NEF(fila)', 'NEF(queue)'], text: ['Número de entidades que estão agora na fila.', 'Number of entities in the queue right now.'] },
  TMF: { use: ['TMF(fila)', 'TMF(queue)'], text: ['Tempo médio de espera na fila, até ao momento.', 'Average waiting time in the queue, so far.'] },
  TXF: { use: ['TXF(fila)', 'TXF(queue)'], text: ['Maior tempo de espera na fila, até ao momento.', 'Longest waiting time in the queue, so far.'] },
  NMF: { use: ['NMF(fila)', 'NMF(queue)'], text: ['Número médio de entidades na fila, até ao momento.', 'Average number of entities in the queue, so far.'] },
  NXF: { use: ['NXF(fila)', 'NXF(queue)'], text: ['Maior número de entidades na fila, até ao momento.', 'Largest number of entities in the queue, so far.'] },
  NTF: { use: ['NTF(fila)', 'NTF(queue)'], text: ['Total de entidades que chegaram à fila, incluindo as que não esperaram.', 'Total number of entities that reached the queue, including those that did not wait.'] },
  NRO: { use: ['NRO(recurso)', 'NRO(resource)'], text: ['Unidades do recurso ocupadas agora.', 'Units of the resource busy right now.'] },
  NRL: { use: ['NRL(recurso)', 'NRL(resource)'], text: ['Unidades do recurso livres agora.', 'Units of the resource free right now.'] },
  CR: { use: ['CR(recurso)', 'CR(resource)'], text: ['Capacidade do recurso: o total de unidades.', 'Capacity of the resource: the total number of units.'] },
  NMO: { use: ['NMO(recurso)', 'NMO(resource)'], text: ['Número médio de unidades ocupadas, até ao momento.', 'Average number of busy units, so far.'] },
  NXO: { use: ['NXO(recurso)', 'NXO(resource)'], text: ['Maior número de unidades ocupadas ao mesmo tempo, até ao momento.', 'Largest number of units busy at the same time, so far.'] },
  TUR: { use: ['TUR(recurso)', 'TUR(resource)'], text: ['Taxa de utilização do recurso, de 0 a 1: ocupação média a dividir pela capacidade.', 'Utilization of the resource, from 0 to 1: average number busy divided by the capacity.'] },
  if: { use: ['if(condição, sim, não)', 'if(condition, yes, no)'], text: ['Devolve o segundo valor se a condição for verdadeira e o terceiro se for falsa.', 'Returns the second value if the condition is true and the third if it is false.'] },
  min: { use: ['min(a, b, …)', 'min(a, b, …)'], text: ['O menor dos valores.', 'The lowest of the values.'] },
  max: { use: ['max(a, b, …)', 'max(a, b, …)'], text: ['O maior dos valores.', 'The highest of the values.'] },
  abs: { use: ['abs(x)', 'abs(x)'], text: ['Valor absoluto: o número sem sinal.', 'Absolute value: the number without its sign.'] },
  round: { use: ['round(x)', 'round(x)'], text: ['Arredonda para o inteiro mais próximo.', 'Rounds to the nearest integer.'] },
  floor: { use: ['floor(x)', 'floor(x)'], text: ['Arredonda para baixo, para o inteiro anterior.', 'Rounds down to the previous integer.'] },
  ceil: { use: ['ceil(x)', 'ceil(x)'], text: ['Arredonda para cima, para o inteiro seguinte.', 'Rounds up to the next integer.'] },
  sqrt: { use: ['sqrt(x)', 'sqrt(x)'], text: ['Raiz quadrada.', 'Square root.'] },
  exp: { use: ['exp(x)', 'exp(x)'], text: ['O número e elevado a x. Não é a distribuição exponencial, que é EXPO.', 'The number e raised to x. It is not the exponential distribution, which is EXPO.'] },
  ln: { use: ['ln(x)', 'ln(x)'], text: ['Logaritmo natural (base e).', 'Natural logarithm (base e).'] },
  log10: { use: ['log10(x)', 'log10(x)'], text: ['Logaritmo de base 10.', 'Base 10 logarithm.'] },
};

const VALUE_HELP: { use: Text2; text: Text2 }[] = [
  { use: ['TNOW', 'TNOW'], text: ['Tempo atual da simulação.', 'Current simulation time.'] },
  { use: ['createTime', 'createTime'], text: ['Instante em que a entidade foi criada.', 'Time at which the entity was created.'] },
  { use: ['entityType', 'entityType'], text: ["Tipo da entidade, em texto. Compara-se com o nome entre plicas: entityType == 'Cliente'.", "Type of the entity, as text. Compare it with the name in quotes: entityType == 'Customer'."] },
];

const OPERATOR_HELP: { use: Text2; text: Text2 }[] = [
  { use: ['+  −  *  /', '+  −  *  /'], text: ['Somar, subtrair, multiplicar e dividir.', 'Add, subtract, multiply and divide.'] },
  { use: ['^', '^'], text: ['Potência: 2 ^ 3 = 8.', 'Power: 2 ^ 3 = 8.'] },
  { use: ['%', '%'], text: ['Resto da divisão: 7 % 3 = 1.', 'Remainder of the division: 7 % 3 = 1.'] },
  { use: ['==  <>', '==  <>'], text: ['Igual a e diferente de.', 'Equal to and different from.'] },
  { use: ['<  <=  >  >=', '<  <=  >  >='], text: ['Menor, menor ou igual, maior, maior ou igual.', 'Less, less or equal, greater, greater or equal.'] },
  { use: ['and', 'and'], text: ['Verdadeiro se as duas condições forem verdadeiras.', 'True if both conditions are true.'] },
  { use: ['or', 'or'], text: ['Verdadeiro se pelo menos uma das condições for verdadeira.', 'True if at least one of the conditions is true.'] },
  { use: ['not', 'not'], text: ['Inverte a condição: verdadeiro passa a falso.', 'Inverts the condition: true becomes false.'] },
];

export interface HelpEntry {
  use: string;
  text: string;
}
export interface HelpGroup {
  title: string;
  note?: string;
  items: HelpEntry[];
}

/** Ajuda de uma função, de um valor do sistema (TNOW…) ou de um operador; null se não existir. */
export function symbolHelp(symbol: string): HelpEntry | null {
  const s = symbol === '!=' ? '<>' : symbol;
  const h = Object.hasOwn(FUNC_HELP, s)
    ? FUNC_HELP[s]
    : [...VALUE_HELP, ...OPERATOR_HELP].find((x) => x.use[0].replace('−', '-').split(/\s+/).includes(s));
  return h ? { use: t2(h.use), text: t2(h.text) } : null;
}

/** Funções, valores e operadores do construtor de expressões, por grupos e na língua da interface. */
export function functionGroups(): HelpGroup[] {
  const entry = (x: { use: Text2; text: Text2 }): HelpEntry => ({ use: t2(x.use), text: t2(x.text) });
  const fns = (names: string[]) => names.map((f) => entry(FUNC_HELP[f]));
  return [
    { title: tr('Aleatórias', 'Random'), note: tr('Cada avaliação dá um valor novo.', 'Each evaluation gives a new value.'), items: fns(RANDOM_FUNCS) },
    {
      title: tr('Filas', 'Queues'),
      note: tr('A fila de um bloco chama-se Fila_ seguido do nome do bloco. No Sincronizar há uma por entrada: Fila_Nome_1, Fila_Nome_2…', 'The queue of a block is called Fila_ followed by the name of the block. Match has one per input: Fila_Name_1, Fila_Name_2…'),
      items: fns(QUEUE_FUNCS),
    },
    { title: tr('Recursos', 'Resources'), items: fns(RESOURCE_FUNCS) },
    { title: tr('Valores', 'Values'), note: tr('Também se podem usar parâmetros, variáveis e atributos, pelo nome.', 'You can also use parameters, variables and attributes, by name.'), items: VALUE_HELP.map(entry) },
    { title: tr('Matemática e lógica', 'Math and logic'), items: [...fns(MATH_FUNCS), ...OPERATOR_HELP.map(entry)] },
  ];
}

/** Blocos da paleta, pela mesma ordem, com a descrição do funcionamento. */
export function blockEntries(): { icon: string; label: string; text: string }[] {
  return FLOW_BLOCKS.filter((b) => b.group === 'fluxo').map((b) => ({ icon: b.icon ?? '', label: b.label ?? b.name, text: blockHelp(b.name, b.description) }));
}
