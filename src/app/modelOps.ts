/**
 * Operações de edição sobre o modelo (sem DOM, testáveis).
 * Todas alteram o modelo recebido no próprio sítio.
 */
import {
  BASE_LIBRARY,
  copyType,
  MODEL_FORMAT,
  MODEL_FORMAT_VERSION,
  resolveType,
  typeMap,
  type Model,
  type ObjectTypeDef,
  type ParameterDef,
  type PropertyDef,
  type Step,
  type ResolvedType,
  type ValueExpr,
} from '../engine';

export function newModel(name = 'Modelo sem nome'): Model {
  return { format: MODEL_FORMAT, formatVersion: MODEL_FORMAT_VERSION, name, timeUnit: 'min', parameters: {}, objects: [], links: [] };
}

export function getType(model: Model, typeName: string): ResolvedType {
  return resolveType(typeName, typeMap(model, BASE_LIBRARY));
}

/** Nomes dos tipos disponíveis (biblioteca de base e tipos do modelo). */
export function availableTypes(model: Model): string[] {
  return [...typeMap(model, BASE_LIBRARY).keys()];
}

/** Um tipo aceita entidades se tiver processo OnEntered; envia se o processo tiver transfer. */
export function ports(model: Model, typeName: string): { input: boolean; output: boolean } {
  const t = getType(model, typeName);
  const hasTransfer = JSON.stringify(t.processes).includes('"transfer"');
  return { input: !!t.processes.OnEntered, output: hasTransfer };
}

const ID_RE = /^[\p{L}_][\p{L}\p{N}_]*$/u;

export function isValidId(id: string): boolean {
  return ID_RE.test(id);
}

export function uniqueId(model: Model, base: string): string {
  const taken = new Set(model.objects.map((o) => o.id));
  for (let i = 1; ; i++) {
    const id = `${base}${i}`;
    if (!taken.has(id)) return id;
  }
}

export function addObject(model: Model, type: string, x: number, y: number): string {
  const id = uniqueId(model, type);
  model.objects.push({ id, type, position: { x: Math.round(x), y: Math.round(y) } });
  return id;
}

export function removeObject(model: Model, id: string): void {
  model.objects = model.objects.filter((o) => o.id !== id);
  model.links = model.links.filter((l) => l.from !== id && l.to !== id);
}

export function renameObject(model: Model, id: string, newId: string): string | null {
  if (id === newId) return null;
  if (!isValidId(newId)) return 'O nome só pode ter letras, números e _, e não pode começar por número.';
  if (model.objects.some((o) => o.id === newId)) return `Já existe um objeto chamado ${newId}.`;
  const obj = model.objects.find((o) => o.id === id);
  if (!obj) return `Objeto inexistente: ${id}`;
  obj.id = newId;
  for (const l of model.links) {
    if (l.from === id) l.from = newId;
    if (l.to === id) l.to = newId;
  }
  return null;
}

export function moveObject(model: Model, id: string, x: number, y: number): void {
  const obj = model.objects.find((o) => o.id === id);
  if (obj) obj.position = { ...(obj.position ?? { x: 0, y: 0 }), x: Math.round(x), y: Math.round(y) };
}

export function addLink(model: Model, from: string, to: string): string | null {
  if (from === to) return 'Um objeto não pode ligar a si próprio.';
  const a = model.objects.find((o) => o.id === from);
  const b = model.objects.find((o) => o.id === to);
  if (!a || !b) return 'Objeto inexistente.';
  if (!ports(model, a.type).output) return `${from} não tem saída.`;
  if (!ports(model, b.type).input) return `${to} não recebe entidades.`;
  if (model.links.some((l) => l.from === from && l.to === to)) return 'Essa ligação já existe.';
  model.links.push({ from, to });
  return null;
}

export function removeLink(model: Model, index: number): void {
  model.links.splice(index, 1);
}

/** Define o valor de uma propriedade; undefined volta ao valor por omissão do tipo. */
export function setProperty(model: Model, id: string, prop: string, value: ValueExpr | undefined): void {
  const obj = model.objects.find((o) => o.id === id);
  if (!obj) return;
  const props = { ...(obj.properties ?? {}) };
  if (value === undefined) delete props[prop];
  else props[prop] = value;
  obj.properties = Object.keys(props).length ? props : undefined;
  if (!obj.properties) delete obj.properties;
}

export function setParameter(model: Model, name: string, def: ParameterDef): void {
  model.parameters = { ...(model.parameters ?? {}), [name]: def };
}

export function renameParameter(model: Model, name: string, newName: string): string | null {
  if (name === newName) return null;
  if (!isValidId(newName)) return 'Nome inválido.';
  const params = model.parameters ?? {};
  if (newName in params) return `Já existe o parâmetro ${newName}.`;
  const rebuilt: Record<string, ParameterDef> = {};
  for (const [k, v] of Object.entries(params)) rebuilt[k === name ? newName : k] = v;
  model.parameters = rebuilt;
  replaceParamRefs(model.objects, name, newName);
  replaceParamRefs(model.objectTypes, name, newName);
  return null;
}

/** Remove um parâmetro; as referências passam a usar o valor por omissão do parâmetro. */
export function removeParameter(model: Model, name: string): void {
  const def = model.parameters?.[name];
  if (!def || !model.parameters) return;
  delete model.parameters[name];
  replaceParamRefs(model.objects, name, def.default);
  replaceParamRefs(model.objectTypes, name, def.default);
}

/** Lista os objetos que usam um parâmetro. */
export function parameterUsage(model: Model, name: string): string[] {
  return model.objects.filter((o) => JSON.stringify(o.properties ?? {}).includes(`{"param":"${name}"}`)).map((o) => o.id);
}

function replaceParamRefs(x: unknown, name: string, replacement: string | number): void {
  if (Array.isArray(x)) {
    x.forEach((v, i) => {
      if (isParamRef(v, name)) x[i] = typeof replacement === 'string' ? { param: replacement } : replacement;
      else replaceParamRefs(v, name, replacement);
    });
  } else if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>;
    for (const [k, v] of Object.entries(o)) {
      if (isParamRef(v, name)) o[k] = typeof replacement === 'string' ? { param: replacement } : replacement;
      else replaceParamRefs(v, name, replacement);
    }
  }
}

function isParamRef(v: unknown, name: string): boolean {
  return !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 && (v as { param?: string }).param === name;
}

/** Lê um modelo de texto JSON e confirma que é deste formato. */
export function parseModel(text: string): Model {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('O ficheiro não é JSON válido.');
  }
  const m = data as Model;
  if (!m || m.format !== MODEL_FORMAT) throw new Error('O ficheiro não é um modelo Research4DES.');
  if (!Array.isArray(m.objects) || !Array.isArray(m.links)) throw new Error('O modelo não tem objetos ou ligações.');
  if (m.formatVersion > MODEL_FORMAT_VERSION) throw new Error('O modelo foi gravado numa versão mais recente da app.');
  return m;
}

/** Converte texto escrito pelo utilizador num valor: número ou nome de parâmetro. */
export function parseScalar(text: string, model: Model): ValueExpr | Error {
  const t = text.trim();
  if (t === '') return null;
  const n = Number(t.replace(',', '.'));
  if (Number.isFinite(n)) return n;
  if (t in (model.parameters ?? {})) return { param: t };
  return new Error(`"${t}" não é um número nem um parâmetro do modelo.`);
}

export function formatScalar(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'object' && 'param' in (v as object)) return String((v as { param: string }).param);
  return JSON.stringify(v);
}

export function uniqueParamName(model: Model, base = 'Parametro'): string {
  const taken = new Set(Object.keys(model.parameters ?? {}));
  for (let i = 1; ; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`;
}

// ---------- tipos de objeto ----------

export function isModelType(model: Model, name: string): boolean {
  return !!model.objectTypes?.some((t) => t.name === name);
}

export function typeDef(model: Model, name: string): ObjectTypeDef | undefined {
  return model.objectTypes?.find((t) => t.name === name);
}

function checkNewTypeName(model: Model, name: string): string | null {
  if (!isValidId(name)) return 'O nome do tipo só pode ter letras, números e _, e não pode começar por número.';
  if (availableTypes(model).includes(name)) return `Já existe o tipo ${name}.`;
  return null;
}

/** Cria um tipo derivado do tipo do objeto e passa o objeto a usá-lo. */
export function deriveTypeForObject(model: Model, objectId: string, name: string): string | null {
  const err = checkNewTypeName(model, name);
  if (err) return err;
  const obj = model.objects.find((o) => o.id === objectId);
  if (!obj) return 'Objeto inexistente.';
  model.objectTypes = [...(model.objectTypes ?? []), { name, extends: obj.type }];
  obj.type = name;
  return null;
}

/** Cria uma cópia independente do tipo do objeto e passa o objeto a usá-la. */
export function copyTypeForObject(model: Model, objectId: string, name: string): string | null {
  const err = checkNewTypeName(model, name);
  if (err) return err;
  const obj = model.objects.find((o) => o.id === objectId);
  if (!obj) return 'Objeto inexistente.';
  const c = copyType(obj.type, name, typeMap(model, BASE_LIBRARY));
  model.objectTypes = [...(model.objectTypes ?? []), c];
  obj.type = name;
  return null;
}

export function renameType(model: Model, name: string, newName: string): string | null {
  if (name === newName) return null;
  const def = typeDef(model, name);
  if (!def) return 'Só é possível renomear tipos do modelo.';
  const err = checkNewTypeName(model, newName);
  if (err) return err;
  def.name = newName;
  for (const t of model.objectTypes ?? []) if (t.extends === name) t.extends = newName;
  for (const o of model.objects) if (o.type === name) o.type = newName;
  return null;
}

export function typeUsage(model: Model, name: string): { objects: string[]; children: string[] } {
  return {
    objects: model.objects.filter((o) => o.type === name).map((o) => o.id),
    children: (model.objectTypes ?? []).filter((t) => t.extends === name).map((t) => t.name),
  };
}

export function removeType(model: Model, name: string): string | null {
  const u = typeUsage(model, name);
  if (u.objects.length || u.children.length) return `O tipo ${name} ainda está a ser usado (${[...u.objects, ...u.children].join(', ')}).`;
  model.objectTypes = (model.objectTypes ?? []).filter((t) => t.name !== name);
  if (!model.objectTypes.length) delete model.objectTypes;
  return null;
}

/** Origem de cada processo do tipo: próprio, herdado ou substituído. */
export function processOrigin(model: Model, typeName: string, proc: string): 'own' | 'inherited' | 'overridden' {
  const def = typeDef(model, typeName);
  const own = !!def?.processes && proc in def.processes;
  if (!def?.extends) return own ? 'own' : 'inherited';
  const parent = getType(model, def.extends);
  if (proc in parent.processes) return own ? 'overridden' : 'inherited';
  return 'own';
}

export function setProcess(model: Model, typeName: string, proc: string, steps: Step[]): string | null {
  const def = typeDef(model, typeName);
  if (!def) return 'Só é possível editar tipos do modelo (derive ou copie primeiro).';
  def.processes = { ...(def.processes ?? {}), [proc]: steps };
  return null;
}

/** Volta a usar o processo do pai (apaga a substituição) ou apaga um processo próprio. */
export function removeProcess(model: Model, typeName: string, proc: string): string | null {
  const def = typeDef(model, typeName);
  if (!def?.processes || !(proc in def.processes)) return null;
  delete def.processes[proc];
  if (!Object.keys(def.processes).length) delete def.processes;
  return null;
}

export function setTypeProperty(model: Model, typeName: string, prop: string, pd: PropertyDef | undefined): string | null {
  const def = typeDef(model, typeName);
  if (!def) return 'Só é possível editar tipos do modelo.';
  if (pd && !isValidId(prop)) return 'Nome de propriedade inválido.';
  const props = { ...(def.properties ?? {}) };
  if (pd) props[prop] = pd;
  else delete props[prop];
  def.properties = Object.keys(props).length ? props : undefined;
  if (!def.properties) delete def.properties;
  return null;
}

export function setTypeState(model: Model, typeName: string, state: string, initial: number | undefined): string | null {
  const def = typeDef(model, typeName);
  if (!def) return 'Só é possível editar tipos do modelo.';
  if (initial !== undefined && !isValidId(state)) return 'Nome de estado inválido.';
  const st = { ...(def.states ?? {}) };
  if (initial !== undefined) st[state] = initial;
  else delete st[state];
  def.states = Object.keys(st).length ? st : undefined;
  if (!def.states) delete def.states;
  return null;
}
