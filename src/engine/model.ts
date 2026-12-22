/**
 * Formato aberto dos modelos (JSON).
 *
 * Um modelo tem:
 *  - parameters: parâmetros externos, com valor por omissão e limites (os limites servem
 *    mais tarde para a geração automática de cenários);
 *  - objectTypes: tipos de objeto do próprio modelo (opcional), que podem herdar de outros;
 *  - objects: instâncias dos tipos, com valores para as propriedades;
 *  - links: ligações entre objetos, por onde as entidades seguem.
 *
 * Os tipos de base (Source, Server, Sink) estão em library.ts e são escritos neste
 * mesmo formato, como dados, tal como os tipos do utilizador.
 */
import type { DistSpec } from './distributions';
import { compile, references } from './expressions';

import { flattenModel, subprocessErrors } from './subprocess';
import { PICTURE_ATTRIBUTE } from './pictures';

export const MODEL_FORMAT = 'research4des-model';
export const MODEL_FORMAT_VERSION = 1;

/** Valor de uma propriedade ou argumento de um passo. Texto = expressão (ex.: "EXPO(5)"). */
export type ValueExpr =
  | number
  | null
  | string
  | { param: string }
  | { prop: string }
  | { state: string }
  | { entityState: string }
  | { var: SystemVar }
  | { op: '+' | '-' | '*' | '/' | 'min' | 'max'; args: ValueExpr[] }
  | DistExpr;

/** Variáveis do sistema que os processos podem ler. */
export type SystemVar = 'now' | 'entityAge' | 'queueLength' | 'busy' | 'capacity';
export const SYSTEM_VARS: SystemVar[] = ['now', 'entityAge', 'queueLength', 'busy', 'capacity'];

export type CompareOp = '<' | '<=' | '>' | '>=' | '==' | '!=';

/** Distribuição cujos argumentos podem ser expressões (por exemplo, um parâmetro). */
export type DistExpr = { dist: DistSpec['dist']; [arg: string]: ValueExpr | ValueExpr[] | string };

/** Texto literal ou referência a uma propriedade de texto do objeto. */
export type TextRef = string | { prop: string };

/** Ramo do bloco Decidir: probabilidade (modo probabilidade) ou condição (modo condição). */
export interface Branch {
  name: string;
  value: ValueExpr;
}

/** Tipo de atribuição: atributo da entidade (característica de cada entidade) ou variável global do modelo. */
export type AssignmentKind = 'attribute' | 'variable';

/** Atribuição do bloco Atribuir: tipo, alvo (atributo ou variável) e expressão. */
export interface Assignment {
  /** Sem tipo (modelos antigos): é variável se houver uma variável global com esse nome. */
  kind?: AssignmentKind;
  target: string;
  value: ValueExpr;
}

/** Tipo efetivo de uma atribuição. */
export function assignmentKind(a: Assignment, variables: Record<string, unknown> | undefined): AssignmentKind {
  if (a.kind === 'attribute' || a.kind === 'variable') return a.kind;
  return variables && a.target in variables ? 'variable' : 'attribute';
}

/** Nomes que não podem ser alvo de um Atribuir (são do sistema). */
export const RESERVED_ATTRIBUTES = ['createTime', 'entityType'];

/** Valor guardado numa propriedade. */
export type PropValue = ValueExpr | Branch[] | Assignment[];

export const QUEUE_DISCIPLINES = ['FIFO', 'LIFO', 'LVF', 'HVF'] as const;
export type QueueDiscipline = (typeof QUEUE_DISCIPLINES)[number];

/** Passos da linguagem de processos. */
export type Step =
  | { step: 'delay'; time: ValueExpr }
  | {
      step: 'seize';
      /** Recurso global; sem recurso, usa a capacidade do próprio objeto. */
      resource?: TextRef;
      units?: ValueExpr;
      /** Disciplina da fila (FIFO, LIFO, LVF, HVF) e atributo usado por LVF/HVF. */
      discipline?: TextRef;
      attribute?: TextRef;
    }
  | { step: 'release'; resource?: TextRef; units?: ValueExpr }
  | { step: 'transfer'; port?: TextRef }
  | { step: 'destroy' }
  | { step: 'create'; entityType?: TextRef; steps: Step[] }
  /** Escolhe a saída: por probabilidade ou pela primeira condição verdadeira; senão, a saída "Senao". */
  | { step: 'route'; mode: TextRef; branches: { prop: string } }
  /** Executa uma lista de atribuições guardada numa propriedade. */
  | { step: 'assignList'; from: { prop: string } }
  /** Regista uma estatística de observação (Intervalo, EntrePassagens, Contagem, Expressao). */
  | { step: 'record'; name: TextRef; kind: TextRef; since?: TextRef; value?: ValueExpr }
  | { step: 'repeat'; count?: ValueExpr; steps: Step[] }
  | { step: 'assign'; state?: string; entityState?: string; value: ValueExpr }
  | {
      step: 'decide';
      /** Probabilidade de seguir por "then" (0 a 1). Usada se não houver condição. */
      probability?: ValueExpr;
      condition?: { left: ValueExpr; op: CompareOp; right: ValueExpr };
      then: Step[];
      else?: Step[];
    }
  | { step: 'execute'; process: TextRef }
  | { step: 'tally'; name: string; value: ValueExpr }
  /** Retém a entidade na fila do objeto até à condição, ao sinal ou ao fim do tempo máximo. */
  | {
      step: 'hold';
      mode: TextRef;
      condition?: ValueExpr;
      signal?: ValueExpr;
      maxTime?: ValueExpr;
      /** Entidades a libertar de cada vez (modos condição e tempo). */
      release?: ValueExpr;
      discipline?: TextRef;
      attribute?: TextRef;
    }
  /** Envia um sinal: liberta as entidades que esperam por este código (Reter e Juntar flexível). */
  | { step: 'signal'; code: ValueExpr; limit?: ValueExpr }
  /** Espera por uma entidade em cada entrada e deixa-as sair juntas (Sincronizar). */
  | { step: 'match'; inputs: ValueExpr; by?: TextRef; attribute?: TextRef; group?: TextRef; groupKind?: TextRef }
  /** Forma lotes (Juntar). */
  | {
      step: 'batch';
      size: ValueExpr;
      by?: TextRef;
      attribute?: TextRef;
      kind?: TextRef;
      flexible?: TextRef;
      condition?: ValueExpr;
      signal?: ValueExpr;
      maxTime?: ValueExpr;
      discipline?: TextRef;
      queueAttribute?: TextRef;
    }
  /** Desfaz um lote ou duplica a entidade (Separar). */
  | { step: 'separate'; mode: TextRef; copies?: ValueExpr };

export const STEP_KINDS = [
  'delay', 'seize', 'release', 'transfer', 'destroy', 'create', 'repeat', 'assign', 'decide', 'execute', 'tally',
  'route', 'assignList', 'record', 'hold', 'signal', 'match', 'batch', 'separate',
] as const;

export type PropertyKind =
  | 'number'
  | 'integer'
  | 'distribution'
  | 'expression'
  | 'text'
  | 'choice'
  | 'resource'
  | 'branches'
  | 'assignments';

export interface PropertyDef {
  default: PropValue;
  description?: string;
  /** Nome a mostrar no editor (por omissão, o nome da propriedade). */
  label?: string;
  /** Tipo, para o editor e para a validação. */
  kind?: PropertyKind;
  /** Opções de uma propriedade do tipo "choice". */
  choices?: { value: string; label: string }[];
  /** Só mostrar no editor quando outra propriedade tem um destes valores. */
  showIf?: { prop: string; in: string[] };
}

/** Propriedades cujo valor é texto literal (não expressão). */
export const TEXT_KINDS: PropertyKind[] = ['text', 'choice', 'resource'];

export interface ObjectTypeDef {
  name: string;
  /** Tipo pai. O filho herda propriedades, estados e processos, e pode substituí-los. */
  extends?: string;
  description?: string;
  properties?: Record<string, PropertyDef>;
  states?: Record<string, number>;
  /**
   * Processos por nome. Nomes com significado para o motor:
   *  - OnRunStart: corre uma vez no início de cada réplica (ex.: chegadas da Source);
   *  - OnEntered: corre para cada entidade que chega ao objeto.
   */
  processes?: Record<string, Step[]>;
  /** Nome da propriedade que dá a capacidade usada por seize/release (por omissão, Capacity). */
  capacityProperty?: string;
  /** Apresentação no editor. */
  label?: string;
  icon?: string;
  group?: 'fluxo' | 'objetos' | 'interno';
  shape?: 'box' | 'diamond';
  /** Saídas com nome. Sem isto, um tipo com transfer tem uma saída. "prop" junta os nomes dos ramos de uma propriedade. */
  outputs?: OutputsSpec;
  /** Entradas numeradas (1..N, com N dado por uma propriedade), como no Sincronizar. */
  inputs?: { numbered: string };
}

export interface OutputsSpec {
  fixed?: string[];
  fromProp?: string;
  extra?: string[];
  /** Saídas 1..N, com N dado por esta propriedade. */
  numbered?: string;
  /** Saídas fixas quando uma propriedade tem um dado valor (tem prioridade). */
  when?: { prop: string; map: Record<string, string[]> };
}

export interface ParameterDef {
  default: number;
  integer?: boolean;
  description?: string;
}

export interface ObjectInstance {
  id: string;
  type: string;
  properties?: Record<string, PropValue>;
  /** Posição no ecrã (fluxo 2D) e na cena 3D; o motor ignora. */
  position?: { x: number; y: number; z?: number };
  /** Aspeto na vista 3D; o motor ignora. */
  visual?: VisualSpec;
  /** Fluxo interno, nos blocos Subprocesso (ver subprocess.ts). */
  sub?: { objects: ObjectInstance[]; links: Link[] };
}

export interface VisualSpec {
  /** Endereço de um modelo glTF/GLB. Sem modelo, usa a forma de base do tipo. */
  model?: string;
  /** Escala uniforme (1 = tamanho normalizado). */
  scale?: number;
  /** Rotação em torno do eixo vertical, em graus. */
  rotation?: number;
  /** Deslocamento em relação à posição do bloco, em metros. */
  offset?: { x: number; y: number; z: number };
}

export interface Link {
  from: string;
  to: string;
  /** Saída de origem, nos objetos com várias saídas (ex.: ramos do Decidir). */
  fromPort?: string;
  /** Entrada de destino, nos objetos com entradas numeradas (ex.: Sincronizar). */
  toPort?: string;
  /** Peso para escolher entre várias saídas (por omissão 1). */
  weight?: number;
  /** Tempo de deslocação ao longo da ligação (por omissão 0). */
  travelTime?: ValueExpr;
}

export interface Model {
  format: typeof MODEL_FORMAT;
  formatVersion: number;
  name: string;
  description?: string;
  /** Unidade de tempo, só informativa (ex.: "min"). */
  timeUnit?: string;
  /** Aspeto das entidades na vista 3D. */
  entityVisual?: VisualSpec;
  parameters?: Record<string, ParameterDef>;
  /** Estudo de cenários (fatores, objetivo, restrições e desenho). */
  study?: import('./scenarios').StudyDef;
  /** Experiências tradicionais (cenários escritos à mão). */
  experiment?: import('./tradExperiment').TradExperiment;
  /** Recursos globais (usados pelos blocos Processo, Ocupar e Libertar). */
  resources?: Record<string, { capacity: ValueExpr; description?: string }>;
  /** Variáveis globais e o seu valor inicial; uma expressão é calculada no início de cada réplica. */
  variables?: Record<string, InitialValue>;
  /** Atributos declarados das entidades e o seu valor inicial; uma expressão é calculada quando cada entidade é criada. */
  attributes?: Record<string, InitialValue>;
  objectTypes?: ObjectTypeDef[];
  objects: ObjectInstance[];
  links: Link[];
}

/** Valor inicial de uma variável ou atributo: número ou expressão (ex.: "UNIF(1, 5)"). */
export type InitialValue = number | string;

/** Tipo já resolvido: com tudo o que herdou dos pais. */
export interface ResolvedType {
  name: string;
  lineage: string[];
  label?: string;
  description?: string;
  icon?: string;
  group?: 'fluxo' | 'objetos' | 'interno';
  shape?: 'box' | 'diamond';
  outputs?: ObjectTypeDef['outputs'];
  inputs?: ObjectTypeDef['inputs'];
  properties: Record<string, PropertyDef>;
  states: Record<string, number>;
  processes: Record<string, Step[]>;
  capacityProperty: string;
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/**
 * Resolve um tipo, juntando a cadeia de herança. O filho substitui propriedades,
 * estados e processos do pai com o mesmo nome.
 */
export function resolveType(name: string, types: Map<string, ObjectTypeDef>, seen: string[] = []): ResolvedType {
  const def = types.get(name);
  if (!def) throw new Error(`Tipo de objeto desconhecido: ${name}`);
  if (seen.includes(name)) throw new Error(`Herança circular: ${[...seen, name].join(' → ')}`);
  const base: ResolvedType = def.extends
    ? resolveType(def.extends, types, [...seen, name])
    : { name, lineage: [], properties: {}, states: {}, processes: {}, capacityProperty: 'Capacity' };
  return {
    name,
    lineage: [...base.lineage, name],
    label: def.extends ? def.label ?? def.name : def.label,
    description: def.description ?? base.description,
    icon: def.icon ?? base.icon,
    group: def.group ?? base.group,
    shape: def.shape ?? base.shape,
    outputs: def.outputs ?? base.outputs,
    inputs: def.inputs ?? base.inputs,
    properties: { ...base.properties, ...clone(def.properties ?? {}) },
    states: { ...base.states, ...(def.states ?? {}) },
    processes: { ...base.processes, ...clone(def.processes ?? {}) },
    capacityProperty: def.capacityProperty ?? base.capacityProperty,
  };
}

/** Deriva um tipo novo: herda tudo e continua a receber as alterações do pai. */
export function deriveType(parent: string, name: string, overrides: Partial<ObjectTypeDef> = {}): ObjectTypeDef {
  return { ...overrides, name, extends: parent };
}

/** Copia um tipo: cópia independente, sem ligação ao original. */
export function copyType(name: string, newName: string, types: Map<string, ObjectTypeDef>): ObjectTypeDef {
  const r = resolveType(name, types);
  return {
    name: newName,
    properties: clone(r.properties),
    states: clone(r.states),
    processes: clone(r.processes),
    capacityProperty: r.capacityProperty,
  };
}

/** Verifica o modelo e devolve a lista de problemas (vazia se estiver bem). */
export function validateModel(model: Model, library: ObjectTypeDef[]): string[] {
  const errors: string[] = subprocessErrors(model);
  model = flattenModel(model);
  if (model.format !== MODEL_FORMAT) errors.push(`Formato desconhecido: ${String(model.format)}`);
  const types = typeMap(model, library);
  const ids = new Set<string>();
  for (const obj of model.objects) {
    if (ids.has(obj.id)) errors.push(`Objeto repetido: ${obj.id}`);
    ids.add(obj.id);
    try {
      const t = resolveType(obj.type, types);
      for (const p of Object.keys(obj.properties ?? {})) {
        if (!(p in t.properties)) errors.push(`${obj.id}: o tipo ${obj.type} não tem a propriedade ${p}`);
      }
    } catch (e) {
      errors.push(`${obj.id}: ${(e as Error).message}`);
    }
  }
  // Processos dos tipos usados
  const checked = new Set<string>();
  for (const obj of model.objects) {
    if (checked.has(obj.type) || !types.has(obj.type)) continue;
    checked.add(obj.type);
    try {
      errors.push(...validateType(resolveType(obj.type, types)));
    } catch {
      /* já reportado */
    }
  }
  for (const l of model.links) {
    if (!ids.has(l.from)) errors.push(`Ligação a partir de objeto inexistente: ${l.from}`);
    if (!ids.has(l.to)) errors.push(`Ligação para objeto inexistente: ${l.to}`);
  }
  // Saídas, expressões e recursos de cada objeto
  const known = knownNames(model);
  for (const obj of model.objects) {
    let t: ResolvedType;
    try {
      t = resolveType(obj.type, types);
    } catch {
      continue;
    }
    const props = instanceProps(t, obj);
    const ports = outputPorts(t, props);
    const out = model.links.filter((l) => l.from === obj.id);
    for (const l of out) {
      const port = l.fromPort ?? 'out';
      if (!ports.includes(port)) errors.push(`${obj.id}: a ligação para ${l.to} sai de uma saída que não existe (${port})`);
    }
    if (t.inputs) {
      const ins = inputPorts(t, props);
      const into = model.links.filter((l) => l.to === obj.id);
      for (const l of into) if (!ins.includes(l.toPort ?? '1')) errors.push(`${obj.id}: a ligação de ${l.from} chega a uma entrada que não existe (${l.toPort})`);
      for (const p of ins) if (!into.some((l) => (l.toPort ?? '1') === p)) errors.push(`${obj.id}: a entrada ${p} não está ligada`);
    }
    if (t.group === 'fluxo') {
      for (const port of ports) {
        const n = out.filter((l) => (l.fromPort ?? 'out') === port).length;
        const nice = port === 'out' ? '' : ` "${port}"`;
        if (n === 0) errors.push(`${obj.id}: a saída${nice} não está ligada`);
        if (n > 1) errors.push(`${obj.id}: a saída${nice} tem mais de uma ligação`);
      }
    }
    for (const [k, def] of Object.entries(t.properties)) {
      if (def.showIf && !def.showIf.in.includes(String(props[def.showIf.prop]))) continue;
      const v = props[k];
      const where = `${obj.id} (${def.label ?? k})`;
      if (def.kind === 'resource') {
        if (!v || typeof v !== 'string') errors.push(`${where}: escolha um recurso`);
        else if (!known.resources.has(v)) errors.push(`${where}: o recurso ${v} não existe`);
      } else if (def.kind === 'branches' && Array.isArray(v)) {
        const names = new Set<string>();
        for (const b of v as Branch[]) {
          if (!b.name) errors.push(`${where}: há um ramo sem nome`);
          if (names.has(b.name)) errors.push(`${where}: ramo repetido ${b.name}`);
          names.add(b.name);
          checkValue(b.value, `${where}, ramo ${b.name}`, known, errors);
        }
      } else if (def.kind === 'assignments' && Array.isArray(v)) {
        for (const a of v as Assignment[]) {
          if (!a.target) errors.push(`${where}: há uma atribuição sem alvo`);
          else if (assignmentKind(a, model.variables) === 'variable') {
            if (!(a.target in (model.variables ?? {})))
              errors.push(`${where}: a variável global "${a.target}" não existe (crie-a no separador Modelo ou escolha Atributo)`);
          } else {
            if (a.target in (model.variables ?? {}))
              errors.push(`${where}: "${a.target}" é uma variável global; um atributo da entidade tem de ter outro nome`);
            if (RESERVED_ATTRIBUTES.includes(a.target)) errors.push(`${where}: ${a.target} é do sistema e não pode ser mudado`);
          }
          checkValue(a.value, `${where}, ${a.target}`, known, errors);
        }
      } else if (!def.kind || !TEXT_KINDS.includes(def.kind)) {
        checkValue(v as ValueExpr, where, known, errors);
      }
    }
  }
  errors.push(...initialValueErrors(model, library).map((e) => e.message));
  // Parâmetros usados mas não declarados
  const declared = new Set(Object.keys(model.parameters ?? {}));
  const used = new Set<string>();
  collectParams(model, used);
  for (const p of used) if (!declared.has(p)) errors.push(`Parâmetro usado mas não declarado: ${p}`);
  return errors;
}

export function typeMap(model: Model, library: ObjectTypeDef[]): Map<string, ObjectTypeDef> {
  const types = new Map<string, ObjectTypeDef>();
  for (const t of library) types.set(t.name, t);
  for (const t of model.objectTypes ?? []) types.set(t.name, t);
  return types;
}

function collectParams(x: unknown, out: Set<string>): void {
  if (Array.isArray(x)) x.forEach((v) => collectParams(v, out));
  else if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>;
    if (typeof o.param === 'string' && Object.keys(o).length === 1) out.add(o.param);
    else Object.values(o).forEach((v) => collectParams(v, out));
  }
}

/** Verifica os processos de um tipo: passos, propriedades, estados e processos chamados. */
export function validateType(t: ResolvedType): string[] {
  const errors: string[] = [];
  const where = (proc: string) => `Tipo ${t.name}, processo ${proc}`;
  const checkExpr = (x: unknown, proc: string): void => {
    if (Array.isArray(x)) return x.forEach((v) => checkExpr(v, proc));
    if (!x || typeof x !== 'object') return;
    const o = x as Record<string, unknown>;
    if (typeof o.prop === 'string' && !(o.prop in t.properties)) errors.push(`${where(proc)}: propriedade desconhecida ${o.prop}`);
    if (typeof o.state === 'string' && !(o.state in t.states)) errors.push(`${where(proc)}: estado desconhecido ${o.state}`);
    if (typeof o.var === 'string' && !(SYSTEM_VARS as string[]).includes(o.var)) errors.push(`${where(proc)}: variável desconhecida ${o.var}`);
    Object.values(o).forEach((v) => checkExpr(v, proc));
  };
  const walk = (steps: Step[], proc: string, depth: number): void => {
    if (!Array.isArray(steps)) return void errors.push(`${where(proc)}: lista de passos inválida`);
    for (const st of steps) {
      if (!st || !(STEP_KINDS as readonly string[]).includes((st as { step: string }).step)) {
        errors.push(`${where(proc)}: passo desconhecido ${JSON.stringify((st as { step?: string })?.step)}`);
        continue;
      }
      switch (st.step) {
        case 'create':
        case 'repeat':
          checkExpr(st, proc);
          walk(st.steps, proc, depth + 1);
          break;
        case 'decide':
          checkExpr([st.probability, st.condition], proc);
          walk(st.then, proc, depth + 1);
          if (st.else) walk(st.else, proc, depth + 1);
          break;
        case 'execute':
          if (typeof st.process === 'string' && !(st.process in t.processes)) errors.push(`${where(proc)}: chama o processo inexistente ${st.process}`);
          break;
        case 'assign':
          if (!st.state && !st.entityState) errors.push(`${where(proc)}: assign sem destino`);
          if (st.state && !(st.state in t.states)) errors.push(`${where(proc)}: estado desconhecido ${st.state}`);
          checkExpr(st.value, proc);
          break;
        default:
          checkExpr(st, proc);
      }
    }
  };
  for (const [name, steps] of Object.entries(t.processes)) walk(steps, name, 0);
  return errors;
}

/** Valores das propriedades de um objeto (omissões do tipo + valores da instância). */
export function instanceProps(t: ResolvedType, obj: ObjectInstance): Record<string, PropValue> {
  const props: Record<string, PropValue> = {};
  for (const [k, def] of Object.entries(t.properties)) props[k] = def.default;
  return Object.assign(props, obj.properties ?? {});
}

/** Nomes das saídas de um objeto. Um objeto com uma só saída usa o nome "out". */
export function outputPorts(t: ResolvedType, props: Record<string, PropValue>): string[] {
  if (t.outputs) {
    const w = t.outputs.when;
    if (w && w.map[String(props[w.prop])]) return [...w.map[String(props[w.prop])]];
    if (t.outputs.numbered) return numbered(props[t.outputs.numbered]);
    const fromProp = t.outputs.fromProp && Array.isArray(props[t.outputs.fromProp]) ? (props[t.outputs.fromProp] as Branch[]).map((b) => b.name) : [];
    return [...(t.outputs.fixed ?? []), ...fromProp, ...(t.outputs.extra ?? [])];
  }
  return JSON.stringify(t.processes).includes('"transfer"') ? ['out'] : [];
}

/** Um tipo recebe entidades se tiver o processo OnEntered. */
export function hasInput(t: ResolvedType): boolean {
  return !!t.processes.OnEntered;
}

/** Nomes das entradas: "in", ou 1..N nos objetos com entradas numeradas. */
export function inputPorts(t: ResolvedType, props: Record<string, PropValue>): string[] {
  if (!hasInput(t)) return [];
  return t.inputs ? numbered(props[t.inputs.numbered]) : ['in'];
}

function numbered(v: PropValue | undefined): string[] {
  const n = Math.max(1, Math.min(20, Math.floor(Number(v)) || 1));
  return Array.from({ length: n }, (_, i) => String(i + 1));
}

export interface KnownNames {
  values: Set<string>;
  queues: Set<string>;
  resources: Set<string>;
  variables: Set<string>;
}

/** Nomes que as expressões podem usar. */
export function knownNames(model: Model): KnownNames {
  const values = new Set<string>(['createTime', 'entityType', PICTURE_ATTRIBUTE]);
  Object.keys(model.parameters ?? {}).forEach((n) => values.add(n));
  Object.keys(model.variables ?? {}).forEach((n) => values.add(n));
  Object.keys(model.attributes ?? {}).forEach((n) => values.add(n));
  // atributos criados por blocos Atribuir
  for (const o of model.objects)
    for (const v of Object.values(o.properties ?? {}))
      if (Array.isArray(v)) for (const a of v as Assignment[]) if (a && typeof a.target === 'string' && a.target) values.add(a.target);
  const queues = new Set(model.objects.map((o) => `Fila_${o.id}`));
  // filas das entradas numeradas (Sincronizar): Fila_<objeto>_<n>
  for (const o of model.objects) {
    const n = Number(o.properties?.Entradas ?? (o.type === 'Sincronizar' ? 2 : 0));
    for (let i = 1; i <= n; i++) queues.add(`Fila_${o.id}_${i}`);
  }
  const resources = new Set([...Object.keys(model.resources ?? {}), ...model.objects.map((o) => o.id)]);
  return { values, queues, resources, variables: new Set(Object.keys(model.variables ?? {})) };
}

/** Verifica uma expressão (texto) ou as expressões dentro de uma distribuição. */
function checkValue(v: unknown, where: string, known: KnownNames, errors: string[]): void {
  if (typeof v === 'string') {
    try {
      const r = references(v);
      compile(v); // apanha funções desconhecidas e número de argumentos errado
      for (const n of r.names) if (!known.values.has(n)) errors.push(`${where}: nome desconhecido "${n}" na expressão ${v}`);
      for (const q of r.queues) if (!known.queues.has(q)) errors.push(`${where}: fila desconhecida ${q}`);
      for (const res of r.resources) if (!known.resources.has(res)) errors.push(`${where}: recurso desconhecido ${res}`);
    } catch (e) {
      errors.push(`${where}: ${(e as Error).message} em "${v}"`);
    }
  } else if (Array.isArray(v)) v.forEach((x) => checkValue(x, where, known, errors));
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) if (!['prop', 'param', 'state', 'entityState', 'var', 'dist'].includes(k)) checkValue(x, where, known, errors);
}

/** Verifica uma expressão escrita no editor: devolve a primeira mensagem de erro, ou null. */
export function checkExpression(model: Model, src: string): string | null {
  const errors: string[] = [];
  checkValue(src, '', knownNames(model), errors);
  return errors.length ? errors[0].replace(/^: /, '') : null;
}

// ---------- valores iniciais das variáveis e atributos ----------

/** Nomes, filas e recursos usados num valor (texto, ou expressões dentro de um valor em objeto). */
function valueReferences(v: unknown): { names: string[]; resources: string[] } {
  if (typeof v === 'string') {
    try {
      const r = references(v);
      return { names: [...r.names], resources: [...r.resources] };
    } catch {
      return { names: [], resources: [] }; // mal escrita: já é reportada por checkValue
    }
  }
  const out = { names: [] as string[], resources: [] as string[] };
  if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) {
      if (['prop', 'param', 'state', 'entityState', 'var', 'dist'].includes(k)) continue;
      const r = valueReferences(x);
      out.names.push(...r.names);
      out.resources.push(...r.resources);
    }
  return out;
}

/** Ordena os nós de modo a que cada um venha depois daqueles de que depende; indica o primeiro ciclo. */
function dependencyOrder(deps: Map<string, string[]>): { order: string[]; cycle?: string[] } {
  const order: string[] = [];
  const done = new Set<string>();
  const path: string[] = [];
  let cycle: string[] | undefined;
  const visit = (n: string): void => {
    if (done.has(n)) return;
    const at = path.indexOf(n);
    if (at >= 0) {
      cycle ??= [...path.slice(at), n];
      return;
    }
    path.push(n);
    for (const d of deps.get(n) ?? []) if (deps.has(d)) visit(d);
    path.pop();
    done.add(n);
    order.push(n);
  };
  for (const n of deps.keys()) visit(n);
  return { order, cycle };
}

/** O que se calcula no início da réplica: variáveis, capacidades dos recursos e capacidades próprias dos objetos. */
export type StartItem = { kind: 'variable' | 'resource' | 'object'; name: string };

/**
 * Ordem de cálculo no início da réplica. As variáveis podem usar outras variáveis e capacidades (CR),
 * e as capacidades podem usar variáveis. Espera o modelo já sem subprocessos.
 */
export function startOrder(model: Model, library: ObjectTypeDef[]): { order: StartItem[]; cycle?: string[] } {
  const items = new Map<string, StartItem>();
  const values = new Map<string, unknown>();
  const add = (key: string, item: StartItem, value: unknown) => {
    items.set(key, item);
    values.set(key, value);
  };
  for (const [name, v] of Object.entries(model.variables ?? {})) add(`v:${name}`, { kind: 'variable', name }, v);
  for (const [name, r] of Object.entries(model.resources ?? {})) add(`r:${name}`, { kind: 'resource', name }, r.capacity);
  const types = typeMap(model, library);
  for (const o of model.objects) {
    let t: ResolvedType;
    try {
      t = resolveType(o.type, types);
    } catch {
      continue; // já reportado
    }
    if (!(t.capacityProperty in t.properties)) continue;
    // um recurso global com o mesmo nome tem prioridade nas funções de recursos
    const key = items.has(`r:${o.id}`) ? `o:${o.id}` : `r:${o.id}`;
    add(key, { kind: 'object', name: o.id }, instanceProps(t, o)[t.capacityProperty]);
  }
  const deps = new Map<string, string[]>();
  for (const [key, v] of values) {
    const r = valueReferences(v);
    deps.set(key, [...r.names.map((n) => `v:${n}`), ...r.resources.map((n) => `r:${n}`)]);
  }
  const { order, cycle } = dependencyOrder(deps);
  return { order: order.map((k) => items.get(k)!), cycle: cycle?.map((k) => items.get(k)!.name) };
}

/** Ordem de cálculo dos atributos quando uma entidade é criada (um atributo pode usar outros). */
export function attributeOrder(model: Model): { order: string[]; cycle?: string[] } {
  return dependencyOrder(new Map(Object.entries(model.attributes ?? {}).map(([n, v]) => [n, valueReferences(v).names])));
}

interface InitialValueError {
  /** Recursos, variáveis e atributos a que o problema diz respeito. */
  names: string[];
  message: string;
}

function initialValueErrors(model: Model, library: ObjectTypeDef[]): InitialValueError[] {
  const out: InitialValueError[] = [];
  const known = knownNames(model);
  const check = (name: string, v: InitialValue, where: string): void => {
    const errors: string[] = [];
    if (typeof v !== 'number' && (typeof v !== 'string' || !v.trim())) errors.push(`${where}: indique o valor inicial`);
    else checkValue(v, where, known, errors);
    out.push(...errors.map((message) => ({ names: [name], message })));
  };
  // calculados sem nenhuma entidade: não podem usar atributos
  const noAttributes = (name: string, v: unknown, where: string, what: string): void => {
    for (const n of valueReferences(v).names)
      if (known.values.has(n) && !known.variables.has(n) && !(n in (model.parameters ?? {})))
        out.push({ names: [name], message: `${where}: ${what} não pode usar ${n}, que é de cada entidade` });
  };
  for (const [name, r] of Object.entries(model.resources ?? {})) {
    const where = `Recurso ${name}`;
    const errors: string[] = [];
    checkValue(r.capacity, where, known, errors);
    out.push(...errors.map((message) => ({ names: [name], message })));
    noAttributes(name, r.capacity, where, 'a capacidade');
  }
  for (const [name, v] of Object.entries(model.variables ?? {})) {
    const where = `Variável ${name}`;
    check(name, v, where);
    noAttributes(name, v, where, 'o valor inicial');
  }
  for (const [name, v] of Object.entries(model.attributes ?? {})) check(name, v, `Atributo ${name}`);
  for (const cycle of [startOrder(model, library).cycle, attributeOrder(model).cycle])
    if (cycle) out.push({ names: cycle, message: `Valores iniciais que dependem uns dos outros em círculo: ${cycle.join(' → ')}` });
  return out;
}

/** Verifica a capacidade de um recurso ou o valor inicial de uma variável ou atributo antes de o guardar: primeira mensagem de erro, ou null. */
export function checkInitialValue(
  model: Model,
  library: ObjectTypeDef[],
  kind: 'resources' | 'variables' | 'attributes',
  name: string,
  value: InitialValue,
): string | null {
  const candidate: Model = { ...flattenModel(model), [kind]: { ...(model[kind] ?? {}), [name]: kind === 'resources' ? { ...model.resources?.[name], capacity: value } : value } };
  const prefix = `${{ resources: 'Recurso', variables: 'Variável', attributes: 'Atributo' }[kind]} ${name}: `;
  const err = initialValueErrors(candidate, library).find((e) => e.names.includes(name));
  if (!err) return null;
  return err.message.startsWith(prefix) ? err.message.slice(prefix.length) : err.message;
}
