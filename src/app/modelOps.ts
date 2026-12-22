/**
 * Operações de edição sobre o modelo (sem DOM, testáveis).
 * Todas alteram o modelo recebido no próprio sítio.
 */
import {
  BASE_LIBRARY,
  copyType,
  defaultStudy,
  hasInput,
  isSubBoundary,
  newSubFlow,
  SUB_TYPE,
  inputPorts,
  instanceProps,
  MODEL_FORMAT,
  outputPorts,
  MODEL_FORMAT_VERSION,
  resolveType,
  typeMap,
  type Model,
  type ObjectTypeDef,
  type ParameterDef,
  type PropValue,
  type PropertyDef,
  type Step,
  type ResolvedType,
  type ValueExpr,
} from '../engine';
import { nameBase } from './names';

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
  return { input: hasInput(t), output: outputPorts(t, instanceProps(t, { id: '', type: typeName })).length > 0 };
}

/** Entrada e nomes das saídas de um objeto concreto (o Decidir tem uma saída por ramo). */
export function objectPorts(model: Model, id: string): { input: boolean; inputs: string[]; outputs: string[] } {
  const obj = model.objects.find((o) => o.id === id);
  if (!obj) return { input: false, inputs: [], outputs: [] };
  const t = getType(model, obj.type);
  const props = instanceProps(t, obj);
  return { input: hasInput(t), inputs: inputPorts(t, props), outputs: outputPorts(t, props) };
}

/** Uma saída guarda o nome no link quando não é a saída única "out". */
const keepPort = (outputs: string[], port: string) => outputs.length > 1 || port !== 'out';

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

/**
 * Acrescenta um objeto. Um bloco que precisa de recurso fica logo com um: o Processo cria
 * o seu próprio (como no Arena); o Ocupar e o Libertar usam o primeiro recurso do modelo.
 */
export function addObject(model: Model, type: string, x: number, y: number): string {
  const t = getType(model, type);
  // os tipos de base ganham nome na língua da interface; os tipos do utilizador mantêm o seu
  const id = uniqueId(model, t.lineage[0] === type ? nameBase(type) : type);
  const obj: Model['objects'][number] = { id, type, position: { x: Math.round(x), y: Math.round(y) } };
  if (type === SUB_TYPE) obj.sub = newSubFlow();
  model.objects.push(obj);
  localizeDefaults(t, obj);
  for (const [k, def] of Object.entries(t.properties)) {
    if (def.kind !== 'resource' || def.default) continue;
    const existing = Object.keys(model.resources ?? {});
    let r = t.lineage[0] === 'Processo' || !existing.length ? '' : existing[0];
    if (!r) {
      r = `${nameBase('Recurso_')}${id}`;
      while (dataNames(model).has(r)) r += '_';
      setData(model, 'resources', r, 1);
    }
    obj.properties = { ...(obj.properties ?? {}), [k]: r };
  }
  return id;
}

/**
 * Com a interface em inglês, os textos por omissão que viram nomes no modelo (tipo de entidade,
 * nome da estatística, atributo do Atribuir, ramos do Decidir) ficam também em inglês.
 */
function localizeDefaults(t: ResolvedType, obj: Model['objects'][number]): void {
  const set = (k: string, v: PropValue) => (obj.properties = { ...(obj.properties ?? {}), [k]: v });
  for (const [k, def] of Object.entries(t.properties)) {
    const d = def.default;
    if (typeof d === 'string' && (def.kind === 'text') && /^[\p{L}_]+\d*$/u.test(d)) {
      const m = /^(.*?)(\d*)$/u.exec(d)!;
      const v = nameBase(m[1]) + m[2];
      if (v !== d) set(k, v);
    } else if (Array.isArray(d) && d.length && (def.kind === 'assignments' || def.kind === 'branches')) {
      let changed = false;
      const list = (d as unknown as Record<string, unknown>[]).map((x) => {
        const key = def.kind === 'assignments' ? 'target' : 'name';
        const cur = String(x[key] ?? '');
        const m = /^(.*?)(\d*)$/u.exec(cur)!;
        const v = nameBase(m[1]) + m[2];
        if (v === cur) return x;
        changed = true;
        return { ...x, [key]: v };
      });
      if (changed) set(k, list as unknown as PropValue);
    }
  }
}

/** Cria uma cópia de um objeto (mesmas propriedades), um pouco ao lado. Devolve o nome novo. */
export function duplicateObject(model: Model, src: Model['objects'][number]): string {
  const base = src.id.replace(/\d+$/, '') || src.type;
  const id = uniqueId(model, base);
  const p = src.position ?? { x: 0, y: 0 };
  const copy = JSON.parse(JSON.stringify({ ...src, id })) as Model['objects'][number];
  copy.position = { ...p, x: p.x + 40, y: p.y + 40 };
  model.objects.push(copy);
  return id;
}

/**
 * Insere um objeto sem ligações no meio de uma ligação: A → B passa a A → X → B.
 * Devolve uma mensagem de erro, ou null.
 */
export function insertOnLink(model: Model, index: number, id: string): string | null {
  const l = model.links[index];
  if (!l || l.from === id || l.to === id) return 'Ligação inválida.';
  const p = objectPorts(model, id);
  if (!p.input || !p.outputs.length) return `${id} precisa de entrada e saída para ficar no meio de uma ligação.`;
  // um bloco já ligado sai do sítio onde estava: se tinha uma entrada e uma saída, o antes e o depois voltam a ligar-se
  const ins = model.links.filter((x) => x.to === id);
  const outs = model.links.filter((x) => x.from === id);
  if (ins.length || outs.length) {
    if (ins.length === 1 && outs.length === 1 && ins[0].from !== outs[0].to) {
      const a = ins[0];
      const b = outs[0];
      a.to = b.to;
      if (b.toPort) a.toPort = b.toPort;
      else delete a.toPort;
    }
    model.links = model.links.filter((x) => x.from !== id && x.to !== id);
  }
  const { to, toPort, travelTime } = l;
  delete l.toPort;
  delete l.travelTime;
  l.to = id;
  const out: Model['links'][number] = { from: id, to };
  if (keepPort(p.outputs, p.outputs[0])) out.fromPort = p.outputs[0];
  if (toPort) out.toPort = toPort;
  if (travelTime !== undefined) out.travelTime = travelTime;
  model.links.splice(model.links.indexOf(l) + 1, 0, out);
  return null;
}

export function removeObject(model: Model, id: string): void {
  if (isSubBoundary(model.objects.find((o) => o.id === id)?.type ?? '')) return;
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
  // a fila e o recurso próprio do objeto têm o nome dele
  renameInExpressions(model, `Fila_${id}`, `Fila_${newId}`);
  if (!model.resources?.[id]) renameInExpressions(model, id, newId);
  return null;
}

export function moveObject(model: Model, id: string, x: number, y: number): void {
  const obj = model.objects.find((o) => o.id === id);
  if (obj) obj.position = { ...(obj.position ?? { x: 0, y: 0 }), x: Math.round(x), y: Math.round(y) };
}

/**
 * Liga duas saídas. Nos blocos do fluxo do processo cada saída tem uma só ligação:
 * ligar uma saída já ligada substitui a ligação anterior.
 */
export function addLink(model: Model, from: string, to: string, fromPort?: string, toPort?: string): string | null {
  if (from === to) return 'Um objeto não pode ligar a si próprio.';
  const a = model.objects.find((o) => o.id === from);
  const b = model.objects.find((o) => o.id === to);
  if (!a || !b) return 'Objeto inexistente.';
  const pa = objectPorts(model, from);
  if (!pa.outputs.length) return `${from} não tem saída.`;
  const pb = objectPorts(model, to);
  if (!pb.input) return `${to} não recebe entidades.`;
  // entradas numeradas: a indicada, senão a primeira livre
  let inPort: string | undefined;
  if (pb.inputs.length > 1 || pb.inputs[0] !== 'in') {
    inPort = toPort && pb.inputs.includes(toPort) ? toPort : (pb.inputs.find((p) => !model.links.some((l) => l.to === to && (l.toPort ?? '1') === p)) ?? pb.inputs[0]);
  }
  const single = getType(model, a.type).group === 'fluxo';
  const used = (p: string) => model.links.some((l) => l.from === from && (l.fromPort ?? pa.outputs[0]) === p);
  const port = fromPort ?? (single ? (pa.outputs.find((p) => !used(p)) ?? pa.outputs[0]) : pa.outputs[0]);
  if (!pa.outputs.includes(port)) return `${from} não tem a saída ${port}.`;
  const samePort = (l: { from: string; fromPort?: string }) => l.from === from && (l.fromPort ?? pa.outputs[0]) === port;
  if (model.links.some((l) => samePort(l) && l.to === to && (l.toPort ?? undefined) === inPort)) return 'Essa ligação já existe.';
  if (single) model.links = model.links.filter((l) => !samePort(l));
  const link: Model['links'][number] = { from, to };
  if (keepPort(pa.outputs, port)) link.fromPort = port;
  if (inPort) link.toPort = inPort;
  model.links.push(link);
  return null;
}

export function removeLink(model: Model, index: number): void {
  model.links.splice(index, 1);
}

/**
 * Define o valor de uma propriedade; undefined volta ao valor por omissão do tipo.
 * Se a propriedade define as saídas (ramos do Decidir), as ligações acompanham:
 * um ramo renomeado mantém a ligação, um ramo apagado perde-a.
 */
export function setProperty(model: Model, id: string, prop: string, value: PropValue | undefined): void {
  const obj = model.objects.find((o) => o.id === id);
  if (!obj) return;
  const before = objectPorts(model, id).outputs;
  const props = { ...(obj.properties ?? {}) };
  if (value === undefined) delete props[prop];
  else props[prop] = value;
  obj.properties = Object.keys(props).length ? props : undefined;
  if (!obj.properties) delete obj.properties;
  const ports = objectPorts(model, id);
  // entradas que deixaram de existir perdem a ligação
  if (ports.inputs.length && ports.inputs[0] !== 'in') model.links = model.links.filter((l) => l.to !== id || ports.inputs.includes(l.toPort ?? '1'));
  const after = ports.outputs;
  if (before.join('|') === after.join('|')) return;
  const rename = new Map<string, string>();
  if (before.length === after.length) before.forEach((p, i) => rename.set(p, after[i]));
  model.links = model.links.filter((l) => {
    if (l.from !== id) return true;
    const p = l.fromPort ?? before[0];
    const np = after.includes(p) ? p : rename.get(p);
    if (!np) return false;
    if (keepPort(after, np)) l.fromPort = np;
    else delete l.fromPort;
    return true;
  });
}

// ---------- recursos, variáveis e atributos ----------

export type DataKind = 'resources' | 'variables' | 'attributes';

/** Todos os nomes usados no modelo (parâmetros, recursos, variáveis, atributos). */
export function dataNames(model: Model): Set<string> {
  return new Set([
    ...Object.keys(model.parameters ?? {}),
    ...Object.keys(model.resources ?? {}),
    ...Object.keys(model.variables ?? {}),
    ...Object.keys(model.attributes ?? {}),
  ]);
}

export function uniqueDataName(model: Model, base: string): string {
  const taken = dataNames(model);
  for (let i = 1; ; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`;
}

const RESERVED = new Set(['TNOW', 'and', 'or', 'not', 'createTime', 'entityType', 'if', 'min', 'max']);

function checkDataName(model: Model, name: string): string | null {
  if (!isValidId(name)) return 'O nome só pode ter letras, números e _, e não pode começar por número.';
  if (RESERVED.has(name)) return `${name} é uma palavra reservada.`;
  if (dataNames(model).has(name)) return `Já existe ${name} (parâmetro, recurso, variável ou atributo).`;
  return null;
}

/** Acrescenta ou altera um recurso, variável ou atributo. */
export function setData(model: Model, kind: DataKind, name: string, value: number | ValueExpr): void {
  if (kind === 'resources') model.resources = { ...(model.resources ?? {}), [name]: { ...(model.resources?.[name] ?? {}), capacity: value as ValueExpr } };
  else model[kind] = { ...(model[kind] ?? {}), [name]: typeof value === 'string' ? value : Number(value) };
}

export function addData(model: Model, kind: DataKind, name: string, value: number | ValueExpr): string | null {
  const err = checkDataName(model, name);
  if (err) return err;
  setData(model, kind, name, value);
  return null;
}

export function renameData(model: Model, kind: DataKind, name: string, newName: string): string | null {
  if (name === newName) return null;
  const err = checkDataName(model, newName);
  if (err) return err;
  const rec = (model[kind] ?? {}) as Record<string, unknown>;
  const rebuilt: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) rebuilt[k === name ? newName : k] = v;
  (model as unknown as Record<string, unknown>)[kind] = rebuilt;
  renameInExpressions(model, name, newName);
  return null;
}

export function removeData(model: Model, kind: DataKind, name: string): void {
  const rec = model[kind] as Record<string, unknown> | undefined;
  if (!rec) return;
  delete rec[name];
  if (!Object.keys(rec).length) delete model[kind];
}

/** Objetos, recursos, variáveis e atributos que referem um nome (em expressões, recursos ou atribuições). */
export function dataUsage(model: Model, name: string): string[] {
  const re = identRe(name);
  const uses = (x: unknown) => strings(x).some((s) => re.test(s));
  const data = [model.resources, model.variables, model.attributes].flatMap((rec) =>
    Object.entries(rec ?? {})
      .filter(([n, v]) => n !== name && uses(typeof v === 'object' ? v.capacity : v))
      .map(([n]) => n),
  );
  return [...model.objects.filter((o) => uses(o.properties)).map((o) => o.id), ...data];
}

function identRe(name: string): RegExp {
  const e = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}_])${e}(?![\\p{L}\\p{N}_])`, 'u');
}

function strings(x: unknown, out: string[] = []): string[] {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) x.forEach((v) => strings(v, out));
  else if (x && typeof x === 'object') Object.values(x).forEach((v) => strings(v, out));
  return out;
}

/** Substitui um identificador nas propriedades dos objetos, capacidades e valores iniciais, fora das 'cadeias'. */
export function renameInExpressions(model: Model, name: string, newName: string): void {
  const re = new RegExp(identRe(name).source, 'gu');
  const fix = (s: string) =>
    s
      .split(/('[^']*'|"[^"]*")/)
      .map((part, i) => (i % 2 ? part : part.replace(re, newName)))
      .join('');
  const walk = (x: unknown): unknown => {
    if (typeof x === 'string') return fix(x);
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === 'object') {
      const o: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(x)) o[k] = k === 'name' ? v : walk(v); // nomes dos ramos não mudam
      return o;
    }
    return x;
  };
  for (const o of model.objects) if (o.properties) o.properties = walk(o.properties) as typeof o.properties;
  for (const r of Object.values(model.resources ?? {})) if (typeof r.capacity === 'string') r.capacity = fix(r.capacity);
  for (const rec of [model.variables, model.attributes])
    for (const [k, v] of Object.entries(rec ?? {})) if (typeof v === 'string') rec![k] = fix(v);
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
  replaceParamRefs(model.resources, name, newName);
  renameInExpressions(model, name, newName);
  const s = model.study;
  if (s) {
    for (const f of s.factors) if (f.param === name) f.param = newName;
    for (const t of s.objective.terms) if (t.kind === 'param' && t.name === name) t.name = newName;
    if (s.ranges?.[name]) {
      s.ranges[newName] = s.ranges[name];
      delete s.ranges[name];
    }
  }
  return null;
}

/** Remove um parâmetro; as referências passam a usar o valor por omissão do parâmetro. */
export function removeParameter(model: Model, name: string): void {
  const def = model.parameters?.[name];
  if (!def || !model.parameters) return;
  delete model.parameters[name];
  replaceParamRefs(model.objects, name, def.default);
  replaceParamRefs(model.objectTypes, name, def.default);
  replaceParamRefs(model.resources, name, def.default);
  if (model.study) {
    model.study.factors = model.study.factors.filter((f) => f.param !== name);
    delete model.study.ranges?.[name];
  }
}

/** Lista os objetos, recursos, variáveis e atributos que usam um parâmetro (como referência ou numa expressão). */
export function parameterUsage(model: Model, name: string): string[] {
  const direct = (x: unknown) => (JSON.stringify(x) ?? '').includes(`{"param":"${name}"}`);
  return [
    ...new Set([
      ...model.objects.filter((o) => direct(o.properties)).map((o) => o.id),
      ...Object.entries(model.resources ?? {}).filter(([, r]) => direct(r.capacity)).map(([n]) => n),
      ...dataUsage(model, name),
    ]),
  ];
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
  return moveParameterLimits(m);
}

/**
 * Até à v0.3.5 o mínimo e o máximo ficavam nos parâmetros do modelo; agora são da Decisão autónoma.
 * Sem estudo gravado, os parâmetros com os dois limites ficam escolhidos para variar, como antes.
 */
export function moveParameterLimits(model: Model): Model {
  const old = Object.entries((model.parameters ?? {}) as Record<string, ParameterDef & { min?: number; max?: number }>).filter(
    ([, p]) => p.min !== undefined || p.max !== undefined,
  );
  if (!old.length) return model;
  const isNew = !model.study;
  const study = (model.study ??= defaultStudy());
  for (const [param, p] of old) {
    const { min, max } = p;
    delete p.min;
    delete p.max;
    if (study.factors.some((f) => f.param === param)) continue;
    if (isNew && min !== undefined && max !== undefined && min < max) study.factors.push({ param, min, max, integer: p.integer || undefined });
    else (study.ranges ??= {})[param] = { min, max };
  }
  return model;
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

/** Converte texto escrito pelo utilizador numa expressão: número, vazio (null) ou texto da expressão. */
export function parseExpression(text: string): number | string | null {
  const t = text.trim();
  if (t === '') return null;
  const n = Number(t.replace(/^(-?\d+),(\d+)$/, '$1.$2'));
  return Number.isFinite(n) ? n : t;
}

/** Mostra um valor como texto de expressão (inclui valores antigos em objeto). */
export function formatExpression(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number' || typeof v === 'string') return String(v);
  const o = v as Record<string, unknown>;
  if ('param' in o) return String(o.param);
  if ('dist' in o) {
    const f = (x: unknown) => formatExpression(x);
    switch (o.dist) {
      case 'exponential': return `EXPO(${f(o.mean)})`;
      case 'uniform': return `UNIF(${f(o.min)}, ${f(o.max)})`;
      case 'triangular': return `TRIA(${f(o.min)}, ${f(o.mode)}, ${f(o.max)})`;
      case 'normal': return `NORM(${f(o.mean)}, ${f(o.std)})`;
      case 'lognormal': return `LOGN(${f(o.mean)}, ${f(o.std)})`;
      case 'erlang': return `ERLA(${f(o.mean)}, ${f(o.k)})`;
      case 'gamma': return `GAMM(${f(o.shape)}, ${f(o.scale)})`;
      case 'weibull': return `WEIB(${f(o.shape)}, ${f(o.scale)})`;
      case 'constant': return f(o.value);
    }
  }
  return JSON.stringify(v);
}

export function formatScalar(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'object' && 'param' in (v as object)) return String((v as { param: string }).param);
  return JSON.stringify(v);
}

export function uniqueParamName(model: Model, base = nameBase('Parametro')): string {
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

export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom' | 'hdist' | 'vdist';

/** Alinha ou distribui os blocos indicados (pelo centro de cada bloco). */
export function alignObjects(model: Model, ids: string[], mode: AlignMode): void {
  const objs = model.objects.filter((o) => ids.includes(o.id));
  if (objs.length < 2) return;
  const P = (o: Model['objects'][number]) => (o.position ??= { x: 0, y: 0 });
  const xs = objs.map((o) => P(o).x);
  const ys = objs.map((o) => P(o).y);
  const set = (o: Model['objects'][number], k: 'x' | 'y', v: number) => (P(o)[k] = Math.round(v));
  const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  if (mode === 'left') objs.forEach((o) => set(o, 'x', Math.min(...xs)));
  else if (mode === 'right') objs.forEach((o) => set(o, 'x', Math.max(...xs)));
  else if (mode === 'hcenter') objs.forEach((o) => set(o, 'x', avg(xs)));
  else if (mode === 'top') objs.forEach((o) => set(o, 'y', Math.min(...ys)));
  else if (mode === 'bottom') objs.forEach((o) => set(o, 'y', Math.max(...ys)));
  else if (mode === 'vcenter') objs.forEach((o) => set(o, 'y', avg(ys)));
  else {
    const k = mode === 'hdist' ? 'x' : 'y';
    const sorted = [...objs].sort((a, b) => P(a)[k] - P(b)[k]);
    const a = P(sorted[0])[k];
    const b = P(sorted[sorted.length - 1])[k];
    sorted.forEach((o, i) => set(o, k, a + ((b - a) * i) / (sorted.length - 1)));
  }
}

/** Primeira saída sem ligação de um bloco, ou null. */
export function freeOutput(model: Model, id: string): string | null {
  try {
    const p = objectPorts(model, id);
    const used = new Set(model.links.filter((l) => l.from === id).map((l) => l.fromPort ?? p.outputs[0]));
    return p.outputs.find((o) => !used.has(o)) ?? null;
  } catch {
    return null;
  }
}

/**
 * Ligação automática de um bloco novo: liga a partir do primeiro candidato (por ordem) que tenha
 * uma saída livre. Devolve o bloco de origem, ou null se não ligou.
 */
export function autoLink(model: Model, newId: string, candidates: (string | null | undefined)[]): string | null {
  let input = false;
  try {
    input = objectPorts(model, newId).input;
  } catch {
    return null;
  }
  if (!input || model.links.some((l) => l.to === newId)) return null;
  for (const c of candidates) {
    if (!c || c === newId || !model.objects.some((o) => o.id === c)) continue;
    const port = freeOutput(model, c);
    if (port === null) continue;
    if (addLink(model, c, newId, port)) continue;
    return c;
  }
  return null;
}

/**
 * Ligação automática da saída de um bloco novo: liga à entrada livre do bloco mais próximo
 * (até `maxDist`), que ainda não tenha nenhuma ligação a entrar. Devolve o bloco de destino, ou null.
 */
export function autoLinkOut(model: Model, newId: string, exclude: (string | null)[] = [], maxDist = 320): string | null {
  const port = freeOutput(model, newId);
  const me = model.objects.find((o) => o.id === newId);
  if (port === null || !me) return null;
  const p0 = me.position ?? { x: 0, y: 0 };
  const free = (id: string) => {
    try {
      const ports = objectPorts(model, id);
      if (!ports.input) return false;
      const incoming = model.links.filter((l) => l.to === id);
      if (ports.inputs.length > 1) return ports.inputs.some((ip) => !incoming.some((l) => (l.toPort ?? ports.inputs[0]) === ip));
      return incoming.length === 0;
    } catch {
      return false;
    }
  };
  const cands = model.objects
    .filter((o) => o.id !== newId && !exclude.includes(o.id) && free(o.id))
    .map((o) => ({ id: o.id, d: Math.hypot((o.position?.x ?? 0) - p0.x, (o.position?.y ?? 0) - p0.y) }))
    .filter((c) => c.d <= maxDist)
    .sort((a, b) => a.d - b.d);
  for (const c of cands) if (!addLink(model, newId, c.id, port)) return c.id;
  return null;
}
