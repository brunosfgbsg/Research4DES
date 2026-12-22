/**
 * Núcleo do motor: corre uma réplica de um modelo.
 *
 * Funcionamento: cada entidade (ou cada objeto, no caso de processos como o OnRunStart da
 * Source) é conduzida por um "token" que executa os passos do processo do objeto onde está.
 * Um token pára num delay (marca um evento futuro) ou num seize sem capacidade livre (fica
 * na fila do bloco), e continua quando o evento chega ou a capacidade é libertada.
 *
 * Recursos: cada objeto com capacidade (ex.: Server) tem um recurso próprio com o seu nome;
 * os recursos globais do modelo servem os blocos Processo, Ocupar e Libertar.
 * Filas: cada bloco onde se pode esperar tem a fila Fila_<nome do bloco>, com disciplina
 * FIFO, LIFO, LVF (menor valor de atributo primeiro) ou HVF (maior valor primeiro).
 */
import { EventCalendar } from './calendar';
import { sample, type DistSpec } from './distributions';
import { compile, type ExprContext, type Value } from './expressions';
import { DEFAULT_PICTURE, PICTURE_ATTRIBUTE, pictureFor } from './pictures';
import { BASE_LIBRARY } from './library';
import {
  attributeOrder,
  instanceProps,
  resolveType,
  startOrder,
  typeMap,
  validateModel,
  type Assignment,
  assignmentKind,
  type Branch,
  type Link,
  type Model,
  type ObjectTypeDef,
  type PropValue,
  type QueueDiscipline,
  type ResolvedType,
  type Step,
  type TextRef,
  type ValueExpr,
} from './model';
import { RandomStream, seedState } from './rng';
import { flattenModel } from './subprocess';
import { Tally, TimeWeighted } from './statistics';

export const DEFAULT_ENTITY_TYPE = 'Entidade';

export interface Entity {
  id: number;
  createdAt: number;
  type: string;
  /** Atributos da entidade. */
  states: Record<string, Value>;
  /** Lotes ou grupos temporários que esta transporta (Juntar, Sincronizar), um nível por agrupamento; o Separar desfaz o último. */
  batch?: Entity[][];
}

/** Acontecimentos que a animação (2D ou 3D) pode seguir. */
export interface TraceEvent {
  time: number;
  /** 'join': a entidade entrou num lote e deixa de se ver; volta a aparecer com 'create' quando o lote se desfaz. */
  kind: 'create' | 'enter' | 'leave' | 'seize' | 'release' | 'destroy' | 'queue' | 'join';
  object: string;
  entity?: number;
  /** Tipo da entidade. */
  entityType?: string;
  /** Número da figura da entidade (atributo Figura), para a animação. */
  picture?: number;
  /** Em 'leave': objeto de destino e instante de chegada (há tempo de deslocação). */
  to?: string;
  arrive?: number;
}

export interface ReplicationOptions {
  /** Valores dos parâmetros; os que faltarem usam o valor por omissão do modelo. */
  params?: Record<string, number>;
  /** Semente base (inteiro). Sem semente, usa a semente por omissão do MRG32k3a. */
  seed?: number;
  /** Número da réplica (0, 1, 2, ...): escolhe o substream de cada fonte de aleatoriedade. */
  replication?: number;
  /** Duração da réplica, em unidades de tempo do modelo. */
  length: number;
  /** Período de aquecimento: as estatísticas recomeçam neste instante. */
  warmup?: number;
  library?: ObjectTypeDef[];
  trace?: (e: TraceEvent) => void;
  /** Séries ao longo do tempo: média de cada intervalo de amplitude `every`. */
  seriesEvery?: number;
}

/** Séries de uma réplica: nome → média em cada intervalo [kΔ, (k+1)Δ]. */
export interface ReplicationSeries {
  every: number;
  values: Record<string, number[]>;
}

/** Resultados de uma réplica: nome da estatística → valor. */
export type ReplicationResult = Record<string, number>;

interface Frame {
  steps: Step[];
  i: number;
  remaining?: number;
}

interface Token {
  entity: Entity | null;
  obj: ObjRuntime;
  frames: Frame[];
  /** Entrada por onde a entidade chegou (objetos com entradas numeradas). */
  port?: string;
}

interface Waiting {
  token: Token;
  units: number;
  since: number;
  key: number;
  /** Recurso pedido (só nas filas de seize). */
  resource?: ResRt;
  /** Código do sinal por que espera (Reter em modo sinal). */
  code?: number;
  /** Valor do atributo de agrupamento (Juntar e Sincronizar por atributo). */
  group?: Value;
}

/** Bloco que espera por uma condição ou sinal (Reter, Juntar flexível). */
interface Waiter {
  obj: ObjRuntime;
  q: QueueRt;
  kind: 'hold' | 'batch';
  step: Extract<Step, { step: 'hold' }> | Extract<Step, { step: 'batch' }>;
}

interface QueueRt {
  name: string;
  items: Waiting[];
  discipline: QueueDiscipline;
  attribute?: string;
  owner: ObjRuntime;
  length: TimeWeighted;
  wait: Tally;
  entries: number;
}

interface ResRt {
  name: string;
  capacity: number;
  busy: number;
  busyTW: TimeWeighted;
  queues: Set<QueueRt>;
  /** Objeto dono, para os recursos próprios dos objetos com capacidade. */
  owner?: ObjRuntime;
}

interface ObjRuntime {
  id: string;
  type: ResolvedType;
  props: Record<string, PropValue>;
  states: Record<string, number>;
  links: Link[];
  ownResource?: ResRt;
  lastResource?: ResRt;
  st: {
    timeInSystem: Tally;
    custom: Map<string, Tally>;
    entered: number;
    exited: number;
    created: number;
    destroyed: number;
  };
}

interface RecordStat {
  tally: Tally;
  count: number;
  last?: number;
}

interface TypeStat {
  created: number;
  out: number;
  time: Tally;
  wip: TimeWeighted;
}

const MAX_STEPS_PER_EVENT = 1_000_000;

export class Simulation {
  readonly model: Model;
  now = 0;
  private calendar = new EventCalendar();
  private objects = new Map<string, ObjRuntime>();
  private resources = new Map<string, ResRt>();
  private queues = new Map<string, QueueRt>();
  private records = new Map<string, RecordStat>();
  private typeStats = new Map<string, TypeStat>();
  private vars: Record<string, Value> = {};
  private params: Record<string, number>;
  private nextEntityId = 1;
  private wip: TimeWeighted;
  private systemTime = new Tally();
  private trace?: (e: TraceEvent) => void;
  private stepBudget = 0;
  /** Contexto das expressões: entidade e objeto do token em execução. */
  private currentEntity: Entity | null = null;
  private currentObj: ObjRuntime | null = null;
  /** Fonte de aleatoriedade em uso (nome da propriedade, "Decidir", "Ligacoes"…). */
  private currentSource = '';
  /** Fonte de aleatoriedade de um valor do modelo que não pertence a nenhum objeto (variáveis e capacidades). */
  private modelSource = '';
  /** Atributos declarados: os que são números e os que são calculados, pela ordem de cálculo. */
  private fixedAttributes: Record<string, Value> = {};
  private computedAttributes: string[] = [];
  private seedBase: number[] = [];
  private rep = 0;
  private streams = new Map<string, RandomStream>();

  /**
   * Stream de números aleatórios de uma fonte de aleatoriedade: cada propriedade de cada objeto
   * (tempo entre chegadas, tempo de processamento, …), cada decisão e cada escolha de ligação tem o
   * seu. O número do stream vem do nome (objeto/fonte), por isso não depende da ordem dos
   * acontecimentos nem dos outros objetos; a réplica escolhe o substream. Assim, cenários diferentes
   * usam os mesmos números em cada fonte (números aleatórios comuns sincronizados).
   */
  streamFor(objId: string, source: string): RandomStream {
    const key = `${objId}/${source || 'Geral'}`;
    let r = this.streams.get(key);
    if (!r) {
      r = RandomStream.create(this.seedBase, streamIndex(key), this.rep);
      this.streams.set(key, r);
    }
    return r;
  }
  private stream(obj: ObjRuntime, source: string): RandomStream {
    return this.streamFor(obj.id, source);
  }
  private ctx: ExprContext;
  /** Blocos à espera de condição (testados depois de cada acontecimento) e de sinal. */
  private condWaiters = new Map<QueueRt, Waiter>();
  private signalWaiters = new Map<QueueRt, Waiter>();

  constructor(model: Model, opts: Omit<ReplicationOptions, 'length' | 'warmup'> = {}) {
    const library = opts.library ?? BASE_LIBRARY;
    const errors = validateModel(model, library);
    if (errors.length > 0) throw new Error(`Modelo inválido:\n- ${errors.join('\n- ')}`);
    model = flattenModel(model);
    this.model = model;
    this.trace = opts.trace;
    this.seriesEvery = opts.seriesEvery && opts.seriesEvery > 0 ? opts.seriesEvery : 0;

    this.params = {};
    for (const [name, def] of Object.entries(model.parameters ?? {})) this.params[name] = def.default;
    for (const [name, value] of Object.entries(opts.params ?? {})) {
      if (!(name in this.params)) throw new Error(`Parâmetro desconhecido: ${name}`);
      this.params[name] = value;
    }

    this.ctx = {
      now: () => this.now,
      rng: () => {
        if (!this.currentObj) {
          if (this.modelSource) return this.streamFor('Modelo', this.modelSource);
          throw new Error('Número aleatório fora de um objeto');
        }
        return this.stream(this.currentObj, this.currentSource);
      },
      name: (id) => this.lookup(id),
      queueStat: (fn, q) => this.queueStat(fn, q),
      resourceStat: (fn, r) => this.resourceStat(fn, r),
    };

    const types = typeMap(model, library);
    this.seedBase = seedState(opts.seed);
    this.rep = opts.replication ?? 0;
    model.objects.forEach((inst) => {
      const type = resolveType(inst.type, types);
      this.objects.set(inst.id, {
        id: inst.id,
        type,
        props: instanceProps(type, inst),
        states: { ...type.states },
        links: model.links.filter((l) => l.from === inst.id),
        st: { timeInSystem: new Tally(), custom: new Map(), entered: 0, exited: 0, created: 0, destroyed: 0 },
      });
    });
    this.wip = new TimeWeighted();
    // Recursos globais
    for (const name of Object.keys(model.resources ?? {})) {
      const res: ResRt = { name, capacity: Infinity, busy: 0, busyTW: new TimeWeighted(), queues: new Set() };
      this.resources.set(name, res);
    }
    // Recursos próprios dos objetos com capacidade
    for (const o of this.objects.values()) {
      if (o.type.capacityProperty in o.type.properties) {
        const r: ResRt = { name: o.id, capacity: Infinity, busy: 0, busyTW: new TimeWeighted(), queues: new Set(), owner: o };
        o.ownResource = r;
        if (!this.resources.has(o.id)) this.resources.set(o.id, r);
      }
    }
    // Valores iniciais das variáveis e capacidades, cada um depois daqueles de que depende
    for (const { kind, name } of startOrder(model, library).order) {
      if (kind === 'variable') this.vars[name] = this.modelValue(`Variavel_${name}`, model.variables![name]);
      else if (kind === 'resource') this.resources.get(name)!.capacity = this.resourceCapacity(name, model.resources![name].capacity);
      else {
        const o = this.objects.get(name)!;
        o.ownResource!.capacity = this.evalNum({ prop: o.type.capacityProperty }, o, null);
      }
    }
    for (const name of attributeOrder(model).order) {
      const v = model.attributes![name];
      if (typeof v === 'number') this.fixedAttributes[name] = v;
      else this.computedAttributes.push(name);
    }
  }

  /** Capacidade de um recurso, calculada no início da réplica. */
  private resourceCapacity(name: string, value: ValueExpr): number {
    const v = this.modelValue(`Recurso_${name}`, value);
    if (typeof v !== 'number' || !(v >= 0)) throw new Error(`Recurso ${name}: a capacidade calculada foi ${v}; tem de ser um número igual ou superior a zero`);
    return v;
  }

  /** Valor do modelo calculado sem objeto nem entidade. Se for aleatório, usa um stream próprio dessa fonte. */
  private modelValue(source: string, value: ValueExpr): Value {
    this.modelSource = source;
    try {
      return this.evalValue(value, null, null);
    } finally {
      this.modelSource = '';
    }
  }

  /** Valor inicial de um atributo. Se for aleatório, usa um stream próprio desse atributo no objeto que o calcula. */
  private initialAttribute(name: string, obj: ObjRuntime | null, entity: Entity | null): Value {
    const prev = this.currentSource;
    this.currentSource = `Atributo_${name}`;
    try {
      return this.evalValue(this.model.attributes![name], obj, entity);
    } finally {
      this.currentSource = prev;
    }
  }

  private started = false;
  private warmup = 0;
  private seriesEvery = 0;
  private series: Record<string, number[]> = {};
  private seriesLast = new Map<string, number>();
  private samples = 0;

  /** Séries recolhidas (pedidas com seriesEvery). */
  getSeries(): ReplicationSeries | undefined {
    return this.seriesEvery > 0 ? { every: this.seriesEvery, values: this.series } : undefined;
  }

  private sampleSeries(): void {
    const t = this.now;
    const sources: [string, TimeWeighted][] = [['Sistema.EmSistema', this.wip]];
    for (const q of this.queues.values()) sources.push([q.name, q.length]);
    for (const r of this.resources.values()) if (r.queues.size || r.busy || !r.owner) sources.push([`${r.name}.Ocupados`, r.busyTW]);
    for (const [name, tw] of sources) {
      const now = tw.integral(t);
      const prev = this.seriesLast.get(name) ?? 0;
      this.seriesLast.set(name, now);
      const arr = (this.series[name] ??= new Array(this.samples).fill(0));
      arr.push((now - prev) / this.seriesEvery);
    }
    this.samples++;
    for (const arr of Object.values(this.series)) while (arr.length < this.samples) arr.push(0);
  }

  /** Prepara a réplica (eventos iniciais e fim do aquecimento). Chamado por run() ou pela animação. */
  start(warmup = 0): void {
    if (this.started) return;
    this.started = true;
    this.warmup = warmup;
    for (const o of this.objects.values()) {
      const start = o.type.processes.OnRunStart;
      if (start) this.calendar.schedule(0, () => this.execute({ entity: null, obj: o, frames: [{ steps: start, i: 0 }] }));
    }
    if (warmup > 0) this.calendar.schedule(warmup, () => this.resetStatistics(), -1);
    if (this.seriesEvery > 0) {
      const tick = (k: number) => this.calendar.schedule(k * this.seriesEvery, () => {
        this.sampleSeries();
        tick(k + 1);
      }, 10);
      tick(1);
    }
  }

  /** Processa todos os eventos até ao instante t (inclusive) e avança o relógio para t. */
  advanceTo(t: number): void {
    this.start(this.warmup);
    while (this.calendar.peekTime() <= t) {
      const ev = this.calendar.pop()!;
      if (ev.cancelled) continue;
      this.now = ev.time;
      this.stepBudget = MAX_STEPS_PER_EVENT;
      ev.action();
      this.afterEvent();
    }
    if (t > this.now) this.now = t;
  }

  /** Estatísticas no instante atual. */
  results(): ReplicationResult {
    return this.collect(this.warmup);
  }

  /** Corre a réplica até `length` e devolve as estatísticas. */
  run(length: number, warmup = 0): ReplicationResult {
    if (!(length > 0)) throw new Error('A duração da réplica tem de ser positiva.');
    if (warmup < 0 || warmup >= length) throw new Error('O aquecimento tem de estar entre 0 e a duração.');
    this.start(warmup);
    this.advanceTo(length);
    this.now = length;
    return this.collect(warmup);
  }

  /** Estado visível de cada objeto (para animação): fila e unidades ocupadas. */
  objectState(id: string): { queue: number[]; busy: number; capacity: number } | undefined {
    const o = this.objects.get(id);
    if (!o) return undefined;
    const q = this.queues.get(`Fila_${id}`);
    const r = o.ownResource ?? o.lastResource;
    return { queue: q ? q.items.map((w) => w.token.entity?.id ?? -1) : [], busy: r?.busy ?? 0, capacity: r?.capacity ?? Infinity };
  }

  /** Depois de cada acontecimento, testa as condições dos blocos Reter e Juntar flexível. */
  protected afterEvent(): void {
    for (const w of this.condWaiters.values()) {
      for (let guard = 0; w.q.items.length > 0; guard++) {
        if (guard > 100000) throw new Error(`${w.obj.id}: a condição de espera nunca deixa de ser verdadeira`);
        const head = w.q.items[0];
        const cond = this.raw(w.step.condition, w.obj);
        if (cond === null || cond === undefined || cond === '' || !truthy(this.evalValue(cond as ValueExpr, w.obj, head.token.entity))) break;
        if (w.kind === 'batch') {
          this.formBatch(w, this.groupOf(w.q, head.group));
          continue;
        }
        const step = w.step as Extract<Step, { step: 'hold' }>;
        const n = Math.max(1, Math.floor(this.evalNum(step.release ?? 1, w.obj, head.token.entity)));
        const out = w.q.items.slice(0, n);
        for (const x of out) this.unqueue(w.q, x);
        for (const x of out) this.execute(x.token);
      }
    }
  }

  /** Valor tal como está na propriedade (null = campo vazio). */
  private raw(v: ValueExpr | undefined, obj: ObjRuntime): PropValue | undefined {
    if (v && typeof v === 'object' && !Array.isArray(v) && 'prop' in v && Object.keys(v).length === 1) return obj.props[(v as { prop: string }).prop];
    return v;
  }

  private unqueue(q: QueueRt, w: Waiting): void {
    const i = q.items.indexOf(w);
    if (i < 0) return;
    q.items.splice(i, 1);
    q.length.update(q.items.length, this.now);
    q.wait.record(this.now - w.since);
  }

  private groupOf(q: QueueRt, group: Value | undefined): Waiting[] {
    return q.items.filter((x) => x.group === group);
  }

  /** Forma um lote com as entidades indicadas: a primeira leva as outras. */
  private formBatch(w: Waiter, items: Waiting[]): void {
    const step = w.step as Extract<Step, { step: 'batch' }>;
    const size = Math.max(1, Math.floor(this.evalNum(step.size, w.obj, items[0]?.token.entity ?? null)));
    const take = items.slice(0, size);
    if (!take.length) return;
    for (const x of take) this.unqueue(w.q, x);
    const permanent = this.text(step.kind, w.obj) === 'Permanente';
    this.joinInto(w.obj, take[0].token, take.slice(1).map((x) => x.token), permanent);
    this.resume(take[0].token);
  }

  /** Junta as entidades dos tokens ao token que as leva (lote temporário) ou tira-as do sistema (permanente). */
  private joinInto(obj: ObjRuntime, carrier: Token, others: Token[], permanent: boolean): void {
    const ce = carrier.entity!;
    const level: Entity[] = [];
    for (const t of others) {
      const e = t.entity!;
      t.frames = [];
      if (permanent) {
        this.exitEntity(e);
        this.emit('destroy', obj, e);
      } else {
        level.push(e);
        this.emit('join', obj, e);
      }
    }
    if (!permanent) (ce.batch ??= []).push(level); // mesmo vazio: o Separar desfaz este nível e não o anterior
  }

  /** Estatísticas de saída do sistema (e das entidades que leva num lote). */
  private exitEntity(ent: Entity, obj?: ObjRuntime): void {
    const tis = this.now - ent.createdAt;
    obj?.st.timeInSystem.record(tis);
    this.systemTime.record(tis);
    this.wip.add(-1, this.now);
    const ts = this.typeStat(ent.type);
    ts.out++;
    ts.time.record(tis);
    ts.wip.add(-1, this.now);
    for (const level of ent.batch ?? []) for (const m of level) this.exitEntity(m);
  }

  /** Novo token que sai já pela saída indicada (cópias, entidades de um lote desfeito, Sincronizar). */
  private sendOut(entity: Entity, obj: ObjRuntime, port: string, token?: Token): void {
    const t = token ?? { entity, obj, frames: [] };
    t.frames = [{ steps: [{ step: 'transfer', port }], i: 0 }];
    this.resume(t);
  }

  private resetStatistics(): void {
    const t = this.now;
    this.wip.reset(t);
    this.systemTime.reset();
    for (const o of this.objects.values()) {
      o.st.timeInSystem.reset();
      o.st.custom.forEach((x) => x.reset());
      o.st.entered = o.st.exited = o.st.created = o.st.destroyed = 0;
    }
    for (const q of this.queues.values()) {
      q.length.reset(t);
      q.wait.reset();
      q.entries = 0;
    }
    const all = new Set<ResRt>(this.resources.values());
    for (const o of this.objects.values()) if (o.ownResource) all.add(o.ownResource);
    for (const r of all) r.busyTW.reset(t);
    for (const r of this.records.values()) {
      r.tally.reset();
      r.count = 0;
    }
    for (const s of this.typeStats.values()) {
      s.created = s.out = 0;
      s.time.reset();
      s.wip.reset(t);
    }
  }

  private collect(warmup: number): ReplicationResult {
    const t = this.now;
    const r: ReplicationResult = {};
    const span = t - warmup;
    r['Sistema.TempoEmSistema'] = this.systemTime.mean;
    r['Sistema.EmSistemaMedio'] = this.wip.average(t);
    r['Sistema.Saidas'] = this.systemTime.count;
    r['Sistema.Debito'] = this.systemTime.count / span;
    const ownQueues = new Set<string>();
    for (const o of this.objects.values()) {
      const id = o.id;
      if (o.type.processes.OnRunStart || o.st.created > 0) r[`${id}.Criadas`] = o.st.created;
      if (o.ownResource) {
        const res = o.ownResource;
        const q = this.queues.get(`Fila_${id}`);
        if (q) ownQueues.add(q.name);
        r[`${id}.Utilizacao`] = Number.isFinite(res.capacity) ? res.busyTW.average(t) / res.capacity : NaN;
        r[`${id}.EmServicoMedio`] = res.busyTW.average(t);
        r[`${id}.FilaMedia`] = q ? q.length.average(t) : 0;
        r[`${id}.FilaMaxima`] = q ? q.length.max : 0;
        r[`${id}.TempoEspera`] = q ? q.wait.mean : NaN;
        r[`${id}.Processadas`] = o.st.exited;
      }
      for (const [name, x] of o.st.custom) r[`${id}.${name}`] = x.mean;
      if (o.st.destroyed > 0 || o.st.timeInSystem.count > 0) {
        r[`${id}.Destruidas`] = o.st.destroyed;
        r[`${id}.TempoEmSistema`] = o.st.timeInSystem.mean;
      }
    }
    for (const q of this.queues.values()) {
      if (ownQueues.has(q.name)) continue;
      r[`${q.name}.NumeroMedio`] = q.length.average(t);
      r[`${q.name}.NumeroMaximo`] = q.length.max;
      r[`${q.name}.TempoMedio`] = q.wait.count ? q.wait.mean : 0;
      r[`${q.name}.TempoMaximo`] = q.wait.count ? q.wait.max : 0;
      r[`${q.name}.Entradas`] = q.entries;
    }
    for (const [name, res] of this.resources) {
      if (res.owner) continue;
      r[`${name}.Utilizacao`] = res.capacity > 0 ? res.busyTW.average(t) / res.capacity : NaN;
      r[`${name}.OcupadosMedio`] = res.busyTW.average(t);
      r[`${name}.OcupadosMaximo`] = res.busyTW.max;
    }
    for (const [name, s] of this.records) {
      if (s.tally.count === 0 && s.count > 0) {
        r[`${name}.Contagem`] = s.count;
        continue;
      }
      r[`${name}.Media`] = s.tally.mean;
      r[`${name}.DesvioPadrao`] = s.tally.variance ** 0.5;
      r[`${name}.Minimo`] = s.tally.count ? s.tally.min : NaN;
      r[`${name}.Maximo`] = s.tally.count ? s.tally.max : NaN;
      r[`${name}.Observacoes`] = s.tally.count;
    }
    if ([...this.typeStats.keys()].some((k) => k !== DEFAULT_ENTITY_TYPE)) {
      for (const [name, s] of this.typeStats) {
        r[`Tipo_${name}.TempoEmSistema`] = s.time.mean;
        r[`Tipo_${name}.EmSistemaMedio`] = s.wip.average(t);
        r[`Tipo_${name}.Criadas`] = s.created;
        r[`Tipo_${name}.Saidas`] = s.out;
      }
    }
    return r;
  }

  // ---------- expressões ----------

  private lookup(id: string): Value {
    const e = this.currentEntity;
    if (e) {
      if (id === 'createTime') return e.createdAt;
      if (id === 'entityType') return e.type;
      if (id in e.states) return e.states[id];
    }
    if (id in this.vars) return this.vars[id];
    if (id in this.params) return this.params[id];
    if (this.model.attributes && id in this.model.attributes) return this.initialAttribute(id, this.currentObj, null);
    if (id === 'createTime' || id === 'entityType') throw new Error(`${id} só existe quando há uma entidade`);
    // atributo ainda não atribuído a esta entidade
    if (e) return 0;
    throw new Error(`Nome desconhecido: ${id}`);
  }

  private queueStat(fn: string, name: string): number {
    const q = this.queues.get(name);
    if (!q) return 0;
    switch (fn) {
      case 'NEF':
        return q.items.length;
      case 'TMF':
        return q.wait.count ? q.wait.mean : 0;
      case 'TXF':
        return q.wait.count ? q.wait.max : 0;
      case 'NMF':
        return q.length.average(this.now);
      case 'NXF':
        return q.length.max;
      case 'NTF':
        return q.entries;
    }
    throw new Error(`Função de fila desconhecida ${fn}`);
  }

  private resourceStat(fn: string, name: string): number {
    const r = this.resources.get(name);
    if (!r) throw new Error(`Recurso desconhecido: ${name}`);
    switch (fn) {
      case 'NRO':
        return r.busy;
      case 'NRL':
        return r.capacity - r.busy;
      case 'CR':
        return r.capacity;
      case 'NMO':
        return r.busyTW.average(this.now);
      case 'NXO':
        return r.busyTW.max;
      case 'TUR':
        return r.capacity > 0 ? r.busyTW.average(this.now) / r.capacity : 0;
    }
    throw new Error(`Função de recurso desconhecida ${fn}`);
  }

  /** Avalia uma expressão (número, texto, distribuição, referência) no contexto de um objeto e entidade. */
  evalValue(expr: ValueExpr | undefined, obj: ObjRuntime | null, entity: Entity | null = this.currentEntity): Value {
    if (expr === null || expr === undefined) return Infinity;
    if (typeof expr === 'number') return expr;
    const prevE = this.currentEntity;
    const prevO = this.currentObj;
    this.currentEntity = entity;
    this.currentObj = obj;
    try {
      if (typeof expr === 'string') return compile(expr)(this.ctx);
      return this.evalObject(expr as Record<string, unknown>, obj, entity);
    } finally {
      this.currentEntity = prevE;
      this.currentObj = prevO;
    }
  }

  evalNum(expr: ValueExpr | undefined, obj: ObjRuntime | null, entity: Entity | null = this.currentEntity): number {
    const v = this.evalValue(expr, obj, entity);
    if (typeof v !== 'number') throw new Error(`${obj?.id ?? 'Modelo'}: esperava um número e obtive "${v}"`);
    return v;
  }

  private evalObject(e: Record<string, unknown>, obj: ObjRuntime | null, entity: Entity | null): Value {
    const where = obj?.id ?? 'Modelo';
    if (typeof e.dist === 'string') {
      if (!obj) throw new Error('Distribuição fora de um objeto');
      const spec: Record<string, unknown> = { dist: e.dist };
      for (const [k, v] of Object.entries(e)) {
        if (k === 'dist') continue;
        spec[k] = Array.isArray(v) ? v.map((x) => this.evalNum(x as ValueExpr, obj, entity)) : this.evalNum(v as ValueExpr, obj, entity);
      }
      return sample(spec as unknown as DistSpec, this.stream(obj, this.currentSource));
    }
    if (typeof e.param === 'string') {
      const v = this.params[e.param];
      if (v === undefined) throw new Error(`Parâmetro desconhecido: ${e.param}`);
      return v;
    }
    if (typeof e.prop === 'string') {
      if (!obj || !(e.prop in obj.props)) throw new Error(`${where}: propriedade desconhecida ${e.prop}`);
      const prevS = this.currentSource;
      this.currentSource = e.prop;
      try {
        return this.evalValue(obj.props[e.prop] as ValueExpr, obj, entity);
      } finally {
        this.currentSource = prevS;
      }
    }
    if (typeof e.state === 'string') {
      const v = obj?.states[e.state];
      if (v === undefined) throw new Error(`${where}: estado desconhecido ${e.state}`);
      return v;
    }
    if (typeof e.entityState === 'string') return entity?.states[e.entityState] ?? 0;
    if (typeof e.var === 'string') {
      const res = obj?.ownResource ?? obj?.lastResource;
      const q = obj ? this.queues.get(`Fila_${obj.id}`) : undefined;
      switch (e.var) {
        case 'now':
          return this.now;
        case 'entityAge':
          return entity ? this.now - entity.createdAt : 0;
        case 'queueLength':
          return q?.items.length ?? 0;
        case 'busy':
          return res?.busy ?? 0;
        case 'capacity':
          return res?.capacity ?? Infinity;
      }
      throw new Error(`${where}: variável desconhecida ${String(e.var)}`);
    }
    if (typeof e.op === 'string' && Array.isArray(e.args)) {
      const a = (e.args as ValueExpr[]).map((x) => this.evalNum(x, obj, entity));
      switch (e.op) {
        case '+':
          return a.reduce((s, v) => s + v, 0);
        case '*':
          return a.reduce((s, v) => s * v, 1);
        case '-':
          return a.length === 1 ? -a[0] : a.slice(1).reduce((s, v) => s - v, a[0]);
        case '/':
          return a.slice(1).reduce((s, v) => s / v, a[0]);
        case 'min':
          return Math.min(...a);
        case 'max':
          return Math.max(...a);
      }
    }
    throw new Error(`${where}: expressão inválida ${JSON.stringify(e)}`);
  }

  /** Texto literal ou valor de uma propriedade de texto. */
  private text(ref: TextRef | undefined, obj: ObjRuntime): string | undefined {
    if (ref === undefined) return undefined;
    if (typeof ref === 'string') return ref;
    const v = obj.props[ref.prop];
    return v === null || v === undefined ? undefined : String(v);
  }

  // ---------- filas e recursos ----------

  private queueFor(obj: ObjRuntime, discipline: QueueDiscipline, attribute: string | undefined, suffix = ''): QueueRt {
    const name = `Fila_${obj.id}${suffix}`;
    let q = this.queues.get(name);
    if (!q) {
      q = { name, items: [], discipline, attribute, owner: obj, length: new TimeWeighted(0, this.now < this.warmup ? 0 : this.warmup), wait: new Tally(), entries: 0 };
      this.queues.set(name, q);
    }
    return q;
  }

  private enqueue(q: QueueRt, w: Waiting): void {
    const items = q.items;
    let pos = items.length;
    if (q.discipline === 'LIFO') pos = 0;
    else if (q.discipline === 'LVF') {
      pos = items.findIndex((x) => x.key > w.key);
      if (pos < 0) pos = items.length;
    } else if (q.discipline === 'HVF') {
      pos = items.findIndex((x) => x.key < w.key);
      if (pos < 0) pos = items.length;
    }
    items.splice(pos, 0, w);
    q.length.update(items.length, this.now);
  }

  private resourceFor(obj: ObjRuntime, name: string | undefined): ResRt {
    if (!name) {
      if (!obj.ownResource) throw new Error(`${obj.id}: este objeto não tem capacidade própria; indique um recurso`);
      return obj.ownResource;
    }
    const r = this.resources.get(name);
    if (!r) throw new Error(`${obj.id}: recurso desconhecido ${name}`);
    return r;
  }

  /** Serve as entidades em espera por este recurso, enquanto houver capacidade. */
  private allocate(res: ResRt): void {
    for (;;) {
      let best: QueueRt | null = null;
      for (const q of res.queues) {
        const head = q.items[0];
        if (!head || head.resource !== res || res.busy + head.units > res.capacity) continue;
        if (!best || head.since < best.items[0].since) best = q;
      }
      if (!best) return;
      const w = best.items.shift()!;
      best.length.update(best.items.length, this.now);
      best.wait.record(this.now - w.since);
      res.busy += w.units;
      res.busyTW.update(res.busy, this.now);
      this.emit('seize', w.token.obj, w.token.entity);
      this.resume(w.token);
    }
  }

  private emit(kind: TraceEvent['kind'], obj: ObjRuntime, entity?: Entity | null): void {
    this.trace?.({ time: this.now, kind, object: obj.id, entity: entity?.id, entityType: entity?.type, picture: entity ? this.pictureOf(entity) : undefined });
  }

  private resume(token: Token): void {
    this.calendar.schedule(this.now, () => this.execute(token));
  }

  private typeStat(type: string): TypeStat {
    let s = this.typeStats.get(type);
    if (!s) {
      s = { created: 0, out: 0, time: new Tally(), wip: new TimeWeighted(0, this.now < this.warmup ? 0 : this.warmup) };
      this.typeStats.set(type, s);
    }
    return s;
  }

  // ---------- execução dos processos ----------

  /** Executa passos do token até ele parar (delay, fila) ou terminar. */
  private execute(token: Token): void {
    for (;;) {
      if (--this.stepBudget < 0) {
        throw new Error(`${token.obj.id}: demasiados passos no mesmo instante (ciclo sem delay?)`);
      }
      const frame = token.frames[token.frames.length - 1];
      if (!frame) return;
      if (frame.i >= frame.steps.length) {
        if (frame.remaining !== undefined && --frame.remaining > 0) frame.i = 0;
        else token.frames.pop();
        continue;
      }
      const step = frame.steps[frame.i++];
      const obj = token.obj;
      const ent = token.entity;
      switch (step.step) {
        case 'delay': {
          const t = this.evalNum(step.time, obj, ent);
          if (!Number.isFinite(t)) return; // delay infinito: o token fica parado
          this.calendar.schedule(this.now + Math.max(0, t), () => this.execute(token));
          return;
        }
        case 'seize': {
          const res = this.resourceFor(obj, this.text(step.resource, obj));
          obj.lastResource = res;
          const units = step.units === undefined ? 1 : this.evalNum(step.units, obj, ent);
          const disc = (this.text(step.discipline, obj) ?? 'FIFO') as QueueDiscipline;
          const attr = this.text(step.attribute, obj);
          const q = this.queueFor(obj, disc, attr);
          res.queues.add(q);
          q.entries++;
          if (q.items.length === 0 && res.busy + units <= res.capacity) {
            res.busy += units;
            res.busyTW.update(res.busy, this.now);
            q.wait.record(0);
            this.emit('seize', obj, ent);
            break;
          }
          const keyV = attr && ent ? ent.states[attr] : 0;
          this.enqueue(q, { token, units, since: this.now, key: typeof keyV === 'number' ? keyV : 0, resource: res });
          this.emit('queue', obj, ent);
          return;
        }
        case 'release': {
          const res = this.resourceFor(obj, this.text(step.resource, obj));
          const units = step.units === undefined ? 1 : this.evalNum(step.units, obj, ent);
          res.busy = Math.max(0, res.busy - units);
          res.busyTW.update(res.busy, this.now);
          this.emit('release', obj, ent);
          this.allocate(res);
          break;
        }
        case 'transfer': {
          if (this.transfer(token, this.text(step.port, obj) ?? 'out')) break;
          return;
        }
        case 'route': {
          const mode = this.text(step.mode, obj) ?? 'Probabilidade';
          const branches = (obj.props[step.branches.prop] as Branch[] | undefined) ?? [];
          let port = 'Senao';
          if (mode === 'Condicao') {
            for (const b of branches) {
              const v = this.evalValue(b.value, obj, ent);
              if (typeof v === 'string' ? v.length > 0 : v !== 0) {
                port = b.name;
                break;
              }
            }
          } else {
            const u = this.stream(obj, 'Decidir').next();
            let acc = 0;
            for (const b of branches) {
              acc += this.evalNum(b.value, obj, ent);
              if (u < acc) {
                port = b.name;
                break;
              }
            }
          }
          if (this.transfer(token, port)) break;
          return;
        }
        case 'assignList': {
          const list = (obj.props[step.from.prop] as Assignment[] | undefined) ?? [];
          for (const a of list) {
            const prevS = this.currentSource;
            this.currentSource = `Atribuir_${a.target}`;
            let v: Value;
            try {
              v = this.evalValue(a.value, obj, ent);
            } finally {
              this.currentSource = prevS;
            }
            if (assignmentKind(a, this.model.variables) === 'variable') this.vars[a.target] = v;
            else if (ent) ent.states[a.target] = v;
          }
          break;
        }
        case 'record': {
          const name = this.text(step.name, obj) || obj.id;
          const kind = this.text(step.kind, obj) ?? 'Intervalo';
          let s = this.records.get(name);
          if (!s) this.records.set(name, (s = { tally: new Tally(), count: 0 }));
          if (kind === 'Contagem') s.count++;
          else if (kind === 'EntrePassagens') {
            if (s.last !== undefined) s.tally.record(this.now - s.last);
            s.last = this.now;
          } else if (kind === 'Expressao') {
            s.tally.record(this.evalNum(step.value, obj, ent));
          } else {
            const since = this.text(step.since, obj) || 'createTime';
            const ref = since === 'createTime' ? ent?.createdAt : this.evalNum(since, obj, ent);
            if (ref !== undefined) s.tally.record(this.now - ref);
          }
          break;
        }
        case 'destroy': {
          if (ent) this.exitEntity(ent, obj);
          obj.st.destroyed++;
          this.emit('destroy', obj, ent);
          token.frames = [];
          return;
        }
        case 'create': {
          const type = this.text(step.entityType, obj) || DEFAULT_ENTITY_TYPE;
          const entity: Entity = { id: this.nextEntityId++, createdAt: this.now, type, states: { [PICTURE_ATTRIBUTE]: DEFAULT_PICTURE, ...this.fixedAttributes } };
          for (const name of this.computedAttributes) entity.states[name] = this.initialAttribute(name, obj, entity);
          obj.st.created++;
          this.wip.add(1, this.now);
          const ts = this.typeStat(type);
          ts.created++;
          ts.wip.add(1, this.now);
          this.emit('create', obj, entity);
          this.execute({ entity, obj, frames: [{ steps: step.steps, i: 0 }] });
          break;
        }
        case 'repeat': {
          const n = step.count === undefined ? Infinity : this.evalNum(step.count, obj, ent);
          if (n >= 1) token.frames.push({ steps: step.steps, i: 0, remaining: Math.floor(n) });
          break;
        }
        case 'assign': {
          const v = this.evalValue(step.value, obj, ent);
          if (step.entityState) {
            if (ent) ent.states[step.entityState] = v;
          } else if (step.state) obj.states[step.state] = typeof v === 'number' ? v : Number(v);
          break;
        }
        case 'decide': {
          let yes: boolean;
          if (step.condition) {
            const a = this.evalValue(step.condition.left, obj, ent);
            const b = this.evalValue(step.condition.right, obj, ent);
            switch (step.condition.op) {
              case '<': yes = a < b; break;
              case '<=': yes = a <= b; break;
              case '>': yes = a > b; break;
              case '>=': yes = a >= b; break;
              case '==': yes = a === b; break;
              case '!=': yes = a !== b; break;
              default: throw new Error(`${obj.id}: comparação desconhecida ${String(step.condition.op)}`);
            }
          } else {
            const p = step.probability === undefined ? 0.5 : this.evalNum(step.probability, obj, ent);
            yes = this.stream(obj, 'Decisao').next() < p;
          }
          const branch = yes ? step.then : step.else;
          if (branch && branch.length) token.frames.push({ steps: branch, i: 0 });
          break;
        }
        case 'execute': {
          const name = this.text(step.process, obj) ?? '';
          const proc = obj.type.processes[name];
          if (!proc) throw new Error(`${obj.id}: processo inexistente ${name}`);
          token.frames.push({ steps: proc, i: 0 });
          break;
        }
        case 'tally': {
          let t = obj.st.custom.get(step.name);
          if (!t) obj.st.custom.set(step.name, (t = new Tally()));
          t.record(this.evalNum(step.value, obj, ent));
          break;
        }
        case 'hold': {
          const mode = this.text(step.mode, obj) ?? 'Condicao';
          const disc = (this.text(step.discipline, obj) ?? 'FIFO') as QueueDiscipline;
          const attr = this.text(step.attribute, obj);
          const q = this.queueFor(obj, disc, attr);
          q.entries++;
          const keyV = attr && ent ? ent.states[attr] : 0;
          const w: Waiting = { token, units: 0, since: this.now, key: typeof keyV === 'number' ? keyV : 0 };
          if (mode === 'Condicao') {
            this.condWaiters.set(q, { obj, q, kind: 'hold', step });
            if (q.items.length === 0 && truthy(this.evalValue(this.raw(step.condition, obj) as ValueExpr, obj, ent))) {
              q.wait.record(0);
              break;
            }
          } else if (mode === 'Sinal') {
            this.signalWaiters.set(q, { obj, q, kind: 'hold', step });
            w.code = this.evalNum(step.signal ?? 0, obj, ent);
          } else {
            const t = Math.max(0, this.evalNum(step.maxTime ?? 0, obj, ent));
            this.calendar.schedule(this.now + t, () => {
              if (!q.items.includes(w)) return;
              const n = Math.max(1, Math.floor(this.evalNum(step.release ?? 1, obj, ent)));
              const out = [w, ...q.items.filter((x) => x !== w).slice(0, n - 1)];
              for (const x of out) this.unqueue(q, x);
              for (const x of out) this.resume(x.token);
            });
          }
          this.enqueue(q, w);
          this.emit('queue', obj, ent);
          return;
        }
        case 'signal': {
          const code = this.evalNum(step.code, obj, ent);
          const lim = this.raw(step.limit, obj);
          const limit = lim === null || lim === undefined || lim === '' ? Infinity : this.evalNum(lim as ValueExpr, obj, ent);
          for (const w of this.signalWaiters.values()) {
            if (w.kind === 'hold') {
              const out = w.q.items.filter((x) => x.code === code).slice(0, limit);
              for (const x of out) this.unqueue(w.q, x);
              for (const x of out) this.resume(x.token); // a entidade que sinaliza segue primeiro
            } else if (w.q.items.length) {
              const sig = this.raw((w.step as Extract<Step, { step: 'batch' }>).signal, w.obj);
              if (sig !== null && sig !== undefined && sig !== '' && this.evalNum(sig as ValueExpr, w.obj, null) === code)
                this.formBatch(w, this.groupOf(w.q, w.q.items[0].group));
            }
          }
          break;
        }
        case 'batch': {
          const disc = (this.text(step.discipline, obj) ?? 'FIFO') as QueueDiscipline;
          const qattr = this.text(step.queueAttribute, obj);
          const q = this.queueFor(obj, disc, qattr);
          q.entries++;
          const by = this.text(step.by, obj) === 'Atributo' ? this.text(step.attribute, obj) : undefined;
          const keyV = qattr && ent ? ent.states[qattr] : 0;
          const w: Waiting = { token, units: 0, since: this.now, key: typeof keyV === 'number' ? keyV : 0, group: by ? this.attrOf(ent, by) : 0 };
          const waiter: Waiter = { obj, q, kind: 'batch', step };
          const flexible = this.text(step.flexible, obj) === 'Sim';
          if (flexible) {
            const has = (v: ValueExpr | undefined) => {
              const r = this.raw(v, obj);
              return r !== null && r !== undefined && r !== '';
            };
            if (has(step.condition)) this.condWaiters.set(q, waiter);
            if (has(step.signal)) this.signalWaiters.set(q, waiter);
            if (has(step.maxTime) && this.groupOf(q, w.group).length === 0) {
              const t = Math.max(0, this.evalNum(this.raw(step.maxTime, obj) as ValueExpr, obj, ent));
              this.calendar.schedule(this.now + t, () => {
                if (q.items.includes(w)) this.formBatch(waiter, this.groupOf(q, w.group));
              });
            }
          }
          const size = Math.max(1, Math.floor(this.evalNum(step.size, obj, ent)));
          const same = this.groupOf(q, w.group);
          if (same.length + 1 >= size) {
            // a entidade que completa o lote não chega a ficar na fila
            q.wait.record(0);
            this.formBatch(waiter, [...same, w]);
            return;
          }
          this.enqueue(q, w);
          this.emit('queue', obj, ent);
          return;
        }
        case 'match': {
          const n = Math.max(1, Math.floor(this.evalNum(step.inputs, obj, ent)));
          const k = Math.min(n, Math.max(1, Number(token.port) || 1));
          const by = this.text(step.by, obj) === 'Atributo' ? this.text(step.attribute, obj) : undefined;
          const qs = Array.from({ length: n }, (_, i) => this.queueFor(obj, 'FIFO', undefined, `_${i + 1}`));
          const w: Waiting = { token, units: 0, since: this.now, key: 0, group: by ? this.attrOf(ent, by) : 0 };
          qs[k - 1].entries++;
          const found = qs.map((q, i) => (i === k - 1 ? w : by ? q.items.find((x) => x.group === w.group) : q.items[0]));
          if (found.some((x) => !x)) {
            this.enqueue(qs[k - 1], w);
            this.emit('queue', obj, ent);
            return;
          }
          qs[k - 1].wait.record(0);
          found.forEach((x, i) => this.unqueue(qs[i], x!));
          if (this.text(step.group, obj) === 'Sim') {
            const permanent = this.text(step.groupKind, obj) === 'Permanente';
            this.joinInto(obj, found[0]!.token, found.slice(1).map((x) => x!.token), permanent);
            this.sendOut(found[0]!.token.entity!, obj, '1', found[0]!.token);
          } else found.forEach((x, i) => this.sendOut(x!.token.entity!, obj, String(i + 1), x!.token));
          return;
        }
        case 'separate': {
          if (!ent) break;
          const mode = this.text(step.mode, obj) ?? 'Desfazer';
          if (mode === 'Duplicar') {
            token.frames.push({ steps: [{ step: 'transfer', port: 'Original' }], i: 0 });
            const n = Math.max(0, Math.floor(this.evalNum(step.copies ?? 1, obj, ent)));
            for (let i = 0; i < n; i++) {
              const copy: Entity = { id: this.nextEntityId++, createdAt: ent.createdAt, type: ent.type, states: { ...ent.states } };
              obj.st.created++;
              this.wip.add(1, this.now);
              const ts = this.typeStat(copy.type);
              ts.created++;
              ts.wip.add(1, this.now);
              this.emit('create', obj, copy);
              this.sendOut(copy, obj, 'Copias');
            }
          } else {
            token.frames.push({ steps: [{ step: 'transfer', port: 'out' }], i: 0 });
            const members = ent.batch?.pop() ?? [];
            if (ent.batch && !ent.batch.length) delete ent.batch;
            for (const m of members) {
              this.emit('create', obj, m);
              this.sendOut(m, obj, 'out');
            }
          }
          break;
        }
        default:
          throw new Error(`${obj.id}: passo desconhecido ${JSON.stringify(step)}`);
      }
    }
  }

  /** Envia a entidade pela saída indicada. Devolve true se o token continua já (sem deslocação). */
  private transfer(token: Token, port: string): boolean {
    const obj = token.obj;
    if (!token.entity) throw new Error(`${obj.id}: transfer sem entidade`);
    const link = this.pickLink(obj, port);
    const target = this.objects.get(link.to)!;
    const travel = link.travelTime === undefined ? 0 : Math.max(0, this.evalNum(link.travelTime, obj, token.entity));
    obj.st.exited++;
    this.trace?.({ time: this.now, kind: 'leave', object: obj.id, entity: token.entity.id, entityType: token.entity.type, picture: this.pictureOf(token.entity), to: target.id, arrive: this.now + travel });
    const arrive = () => {
      token.obj = target;
      token.port = link.toPort;
      token.frames = [{ steps: target.type.processes.OnEntered ?? [], i: 0 }];
      target.st.entered++;
      this.emit('enter', target, token.entity);
    };
    if (travel > 0) {
      this.calendar.schedule(this.now + travel, () => {
        arrive();
        this.execute(token);
      });
      token.frames = [];
      return false;
    }
    arrive();
    return true;
  }

  private pictureOf(ent: Entity): number {
    return pictureFor(ent.states[PICTURE_ATTRIBUTE] ?? DEFAULT_PICTURE).id;
  }

  private attrOf(ent: Entity | null, name: string): Value {
    const v = ent?.states[name];
    if (v !== undefined) return v;
    return this.model.attributes && name in this.model.attributes ? this.initialAttribute(name, this.currentObj, ent) : 0;
  }

  private pickLink(obj: ObjRuntime, port: string): Link {
    const links = obj.links.filter((l) => (l.fromPort ?? 'out') === port);
    if (links.length === 0) throw new Error(`${obj.id}: a saída ${port === 'out' ? '' : `"${port}" `}não tem ligação`);
    if (links.length === 1) return links[0];
    const total = links.reduce((s, l) => s + (l.weight ?? 1), 0);
    let u = this.stream(obj, `Ligacoes_${port}`).next() * total;
    for (const l of links) {
      u -= l.weight ?? 1;
      if (u <= 0) return l;
    }
    return links[links.length - 1];
  }
}

/** Corre uma réplica (atalho). */
export function runReplication(model: Model, opts: ReplicationOptions): ReplicationResult {
  return new Simulation(model, opts).run(opts.length, opts.warmup ?? 0);
}

/** Corre uma réplica e devolve também as séries ao longo do tempo. */
export function runReplicationWithSeries(model: Model, opts: ReplicationOptions & { seriesEvery: number }): { result: ReplicationResult; series: ReplicationSeries } {
  const sim = new Simulation(model, opts);
  const result = sim.run(opts.length, opts.warmup ?? 0);
  return { result, series: sim.getSeries()! };
}

function truthy(v: Value): boolean {
  return typeof v === 'string' ? v.length > 0 : v !== 0 && !Number.isNaN(v);
}

/** Número do stream (1 … 2^31−1) a partir do nome da fonte (FNV-1a). */
function streamIndex(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h & 0x7fffffff) || 1;
}
