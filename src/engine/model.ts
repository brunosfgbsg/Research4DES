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

export const MODEL_FORMAT = 'research4des-model';
export const MODEL_FORMAT_VERSION = 1;

/** Valor de uma propriedade ou argumento de um passo. */
export type ValueExpr =
  | number
  | null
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

/** Passos da linguagem de processos. */
export type Step =
  | { step: 'delay'; time: ValueExpr }
  | { step: 'seize'; units?: ValueExpr }
  | { step: 'release'; units?: ValueExpr }
  | { step: 'transfer' }
  | { step: 'destroy' }
  | { step: 'create'; steps: Step[] }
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
  | { step: 'execute'; process: string }
  | { step: 'tally'; name: string; value: ValueExpr };

export const STEP_KINDS = ['delay', 'seize', 'release', 'transfer', 'destroy', 'create', 'repeat', 'assign', 'decide', 'execute', 'tally'] as const;

export interface PropertyDef {
  default: ValueExpr;
  description?: string;
  /** Tipo indicativo, para o editor: número, inteiro ou distribuição. */
  kind?: 'number' | 'integer' | 'distribution';
}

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
}

export interface ParameterDef {
  default: number;
  min?: number;
  max?: number;
  integer?: boolean;
  description?: string;
}

export interface ObjectInstance {
  id: string;
  type: string;
  properties?: Record<string, ValueExpr>;
  /** Posição no ecrã (fluxo 2D) e na cena 3D; o motor ignora. */
  position?: { x: number; y: number; z?: number };
  /** Aspeto na vista 3D; o motor ignora. */
  visual?: VisualSpec;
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
  objectTypes?: ObjectTypeDef[];
  objects: ObjectInstance[];
  links: Link[];
}

/** Tipo já resolvido: com tudo o que herdou dos pais. */
export interface ResolvedType {
  name: string;
  lineage: string[];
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
  const errors: string[] = [];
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
          if (!(st.process in t.processes)) errors.push(`${where(proc)}: chama o processo inexistente ${st.process}`);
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
