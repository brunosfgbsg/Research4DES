/**
 * Núcleo do motor: corre uma réplica de um modelo.
 *
 * Funcionamento: cada entidade (ou cada objeto, no caso de processos como o OnRunStart da
 * Source) é conduzida por um "token" que executa os passos do processo do objeto onde está.
 * Um token pára num delay (marca um evento futuro) ou num seize sem capacidade livre (fica
 * na fila do objeto), e continua quando o evento chega ou a capacidade é libertada.
 */
import { EventCalendar } from './calendar';
import { sample, type DistSpec } from './distributions';
import { BASE_LIBRARY } from './library';
import { resolveType, typeMap, validateModel, type Link, type Model, type ObjectTypeDef, type ResolvedType, type Step, type ValueExpr } from './model';
import { RandomStream, seedState } from './rng';
import { Tally, TimeWeighted } from './statistics';

export interface Entity {
  id: number;
  createdAt: number;
  /** Atributos da entidade (assign com entityState). */
  states: Record<string, number>;
}

/** Acontecimentos que a animação (2D ou 3D) pode seguir. */
export interface TraceEvent {
  time: number;
  kind: 'create' | 'enter' | 'leave' | 'seize' | 'release' | 'destroy' | 'queue';
  object: string;
  entity?: number;
  /** Em 'leave': objeto de destino e instante de chegada (há tempo de deslocação). */
  to?: string;
  arrive?: number;
}

export interface ReplicationOptions {
  /** Valores dos parâmetros; os que faltarem usam o valor por omissão do modelo. */
  params?: Record<string, number>;
  /** Semente base (inteiro). Sem semente, usa a semente por omissão do MRG32k3a. */
  seed?: number;
  /** Número da réplica (0, 1, 2, ...): escolhe o substream de cada objeto. */
  replication?: number;
  /** Duração da réplica, em unidades de tempo do modelo. */
  length: number;
  /** Período de aquecimento: as estatísticas recomeçam neste instante. */
  warmup?: number;
  library?: ObjectTypeDef[];
  trace?: (e: TraceEvent) => void;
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
}

interface Waiting {
  token: Token;
  units: number;
  since: number;
}

interface ObjRuntime {
  id: string;
  type: ResolvedType;
  props: Record<string, ValueExpr>;
  states: Record<string, number>;
  rng: RandomStream;
  links: Link[];
  totalWeight: number;
  hasCapacity: boolean;
  capacity: number;
  busy: number;
  queue: Waiting[];
  st: {
    queueLength: TimeWeighted;
    inService: TimeWeighted;
    waitingTime: Tally;
    timeInSystem: Tally;
    custom: Map<string, Tally>;
    entered: number;
    exited: number;
    created: number;
    destroyed: number;
  };
}

const MAX_STEPS_PER_EVENT = 1_000_000;

export class Simulation {
  readonly model: Model;
  now = 0;
  private calendar = new EventCalendar();
  private objects = new Map<string, ObjRuntime>();
  private params: Record<string, number>;
  private nextEntityId = 1;
  private wip: TimeWeighted;
  private systemTime = new Tally();
  private trace?: (e: TraceEvent) => void;
  private stepBudget = 0;
  /** Entidade do token em execução (contexto das expressões). */
  private currentEntity: Entity | null = null;

  constructor(model: Model, opts: Omit<ReplicationOptions, 'length' | 'warmup'> = {}) {
    const library = opts.library ?? BASE_LIBRARY;
    const errors = validateModel(model, library);
    if (errors.length > 0) throw new Error(`Modelo inválido:\n- ${errors.join('\n- ')}`);
    this.model = model;
    this.trace = opts.trace;

    this.params = {};
    for (const [name, def] of Object.entries(model.parameters ?? {})) this.params[name] = def.default;
    for (const [name, value] of Object.entries(opts.params ?? {})) {
      if (!(name in this.params)) throw new Error(`Parâmetro desconhecido: ${name}`);
      this.params[name] = value;
    }

    const types = typeMap(model, library);
    const base = seedState(opts.seed);
    const rep = opts.replication ?? 0;
    model.objects.forEach((inst, index) => {
      const type = resolveType(inst.type, types);
      const props: Record<string, ValueExpr> = {};
      for (const [k, def] of Object.entries(type.properties)) props[k] = def.default;
      Object.assign(props, inst.properties ?? {});
      const links = model.links.filter((l) => l.from === inst.id);
      this.objects.set(inst.id, {
        id: inst.id,
        type,
        props,
        states: { ...type.states },
        // Um stream por objeto; a réplica escolhe o substream (números aleatórios comuns).
        rng: RandomStream.create(base, index, rep),
        links,
        totalWeight: links.reduce((s, l) => s + (l.weight ?? 1), 0),
        hasCapacity: type.capacityProperty in type.properties,
        capacity: Infinity,
        busy: 0,
        queue: [],
        st: {
          queueLength: new TimeWeighted(),
          inService: new TimeWeighted(),
          waitingTime: new Tally(),
          timeInSystem: new Tally(),
          custom: new Map(),
          entered: 0,
          exited: 0,
          created: 0,
          destroyed: 0,
        },
      });
    });
    this.wip = new TimeWeighted();
    for (const o of this.objects.values()) {
      if (o.hasCapacity) o.capacity = this.eval({ prop: o.type.capacityProperty }, o);
    }
  }

  private started = false;
  private warmup = 0;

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
    return { queue: o.queue.map((w) => w.token.entity?.id ?? -1), busy: o.busy, capacity: o.capacity };
  }

  private resetStatistics(): void {
    const t = this.now;
    this.wip.reset(t);
    this.systemTime.reset();
    for (const o of this.objects.values()) {
      o.st.queueLength.reset(t);
      o.st.inService.reset(t);
      o.st.waitingTime.reset();
      o.st.timeInSystem.reset();
      o.st.custom.forEach((t) => t.reset());
      o.st.entered = o.st.exited = o.st.created = o.st.destroyed = 0;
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
    for (const o of this.objects.values()) {
      const id = o.id;
      if (o.type.processes.OnRunStart) r[`${id}.Criadas`] = o.st.created;
      if (o.hasCapacity) {
        r[`${id}.Utilizacao`] = Number.isFinite(o.capacity) ? o.st.inService.average(t) / o.capacity : NaN;
        r[`${id}.EmServicoMedio`] = o.st.inService.average(t);
        r[`${id}.FilaMedia`] = o.st.queueLength.average(t);
        r[`${id}.FilaMaxima`] = o.st.queueLength.max;
        r[`${id}.TempoEspera`] = o.st.waitingTime.mean;
        r[`${id}.Processadas`] = o.st.exited;
      }
      for (const [name, t] of o.st.custom) r[`${id}.${name}`] = t.mean;
      if (o.st.destroyed > 0 || o.st.timeInSystem.count > 0) {
        r[`${id}.Destruidas`] = o.st.destroyed;
        r[`${id}.TempoEmSistema`] = o.st.timeInSystem.mean;
      }
    }
    return r;
  }

  /** Avalia uma expressão no contexto de um objeto. */
  eval(expr: ValueExpr, obj: ObjRuntime, entity: Entity | null = this.currentEntity): number {
    if (expr === null || expr === undefined) return Infinity;
    if (typeof expr === 'number') return expr;
    const e = expr as Record<string, unknown>;
    if (typeof e.dist === 'string') {
      const spec: Record<string, unknown> = { dist: e.dist };
      for (const [k, v] of Object.entries(e)) {
        if (k === 'dist') continue;
        spec[k] = Array.isArray(v) ? v.map((x) => this.eval(x as ValueExpr, obj, entity)) : this.eval(v as ValueExpr, obj, entity);
      }
      return sample(spec as unknown as DistSpec, obj.rng);
    }
    if (typeof e.param === 'string') {
      const v = this.params[e.param];
      if (v === undefined) throw new Error(`Parâmetro desconhecido: ${e.param}`);
      return v;
    }
    if (typeof e.prop === 'string') {
      if (!(e.prop in obj.props)) throw new Error(`${obj.id}: propriedade desconhecida ${e.prop}`);
      return this.eval(obj.props[e.prop], obj, entity);
    }
    if (typeof e.state === 'string') {
      const v = obj.states[e.state];
      if (v === undefined) throw new Error(`${obj.id}: estado desconhecido ${e.state}`);
      return v;
    }
    if (typeof e.entityState === 'string') {
      return entity?.states[e.entityState] ?? 0;
    }
    if (typeof e.var === 'string') {
      switch (e.var) {
        case 'now':
          return this.now;
        case 'entityAge':
          return entity ? this.now - entity.createdAt : 0;
        case 'queueLength':
          return obj.queue.length;
        case 'busy':
          return obj.busy;
        case 'capacity':
          return obj.capacity;
      }
      throw new Error(`${obj.id}: variável desconhecida ${String(e.var)}`);
    }
    if (typeof e.op === 'string' && Array.isArray(e.args)) {
      const a = (e.args as ValueExpr[]).map((x) => this.eval(x, obj, entity));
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
    throw new Error(`${obj.id}: expressão inválida ${JSON.stringify(expr)}`);
  }

  private emit(kind: TraceEvent['kind'], obj: ObjRuntime, entity?: Entity | null): void {
    this.trace?.({ time: this.now, kind, object: obj.id, entity: entity?.id });
  }

  private resume(token: Token): void {
    this.calendar.schedule(this.now, () => this.execute(token));
  }

  /** Executa passos do token até ele parar (delay, fila) ou terminar. */
  private execute(token: Token): void {
    for (;;) {
      if (--this.stepBudget < 0) {
        throw new Error(`${token.obj.id}: demasiados passos no mesmo instante (ciclo sem delay?)`);
      }
      const frame = token.frames[token.frames.length - 1];
      if (!frame) return;
      if (frame.i >= frame.steps.length) {
        if (frame.remaining !== undefined && --frame.remaining > 0) {
          frame.i = 0;
        } else {
          token.frames.pop();
        }
        continue;
      }
      const step = frame.steps[frame.i++];
      const obj = token.obj;
      this.currentEntity = token.entity;
      switch (step.step) {
        case 'delay': {
          const t = this.eval(step.time, obj);
          if (!Number.isFinite(t)) return; // delay infinito: o token fica parado
          this.calendar.schedule(this.now + Math.max(0, t), () => this.execute(token));
          return;
        }
        case 'seize': {
          const units = step.units === undefined ? 1 : this.eval(step.units, obj);
          if (obj.queue.length === 0 && obj.busy + units <= obj.capacity) {
            obj.busy += units;
            obj.st.inService.update(obj.busy, this.now);
            obj.st.waitingTime.record(0);
            this.emit('seize', obj, token.entity);
            break;
          }
          obj.queue.push({ token, units, since: this.now });
          obj.st.queueLength.update(obj.queue.length, this.now);
          this.emit('queue', obj, token.entity);
          return;
        }
        case 'release': {
          const units = step.units === undefined ? 1 : this.eval(step.units, obj);
          obj.busy = Math.max(0, obj.busy - units);
          this.emit('release', obj, token.entity);
          while (obj.queue.length > 0 && obj.busy + obj.queue[0].units <= obj.capacity) {
            const w = obj.queue.shift()!;
            obj.busy += w.units;
            obj.st.waitingTime.record(this.now - w.since);
            this.emit('seize', obj, w.token.entity);
            this.resume(w.token);
          }
          obj.st.queueLength.update(obj.queue.length, this.now);
          obj.st.inService.update(obj.busy, this.now);
          break;
        }
        case 'transfer': {
          if (!token.entity) throw new Error(`${obj.id}: transfer sem entidade`);
          const link = this.pickLink(obj);
          const target = this.objects.get(link.to)!;
          const travel = link.travelTime === undefined ? 0 : Math.max(0, this.eval(link.travelTime, obj));
          obj.st.exited++;
          this.trace?.({ time: this.now, kind: 'leave', object: obj.id, entity: token.entity.id, to: target.id, arrive: this.now + travel });
          const arrive = () => {
            token.obj = target;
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
            return;
          }
          arrive();
          break;
        }
        case 'destroy': {
          const e = token.entity;
          if (e) {
            const tis = this.now - e.createdAt;
            obj.st.timeInSystem.record(tis);
            this.systemTime.record(tis);
            this.wip.add(-1, this.now);
          }
          obj.st.destroyed++;
          this.emit('destroy', obj, e);
          token.frames = [];
          return;
        }
        case 'create': {
          const entity: Entity = { id: this.nextEntityId++, createdAt: this.now, states: {} };
          obj.st.created++;
          this.wip.add(1, this.now);
          this.emit('create', obj, entity);
          this.execute({ entity, obj, frames: [{ steps: step.steps, i: 0 }] });
          this.currentEntity = token.entity;
          break;
        }
        case 'repeat': {
          const n = step.count === undefined ? Infinity : this.eval(step.count, obj);
          if (n >= 1) token.frames.push({ steps: step.steps, i: 0, remaining: Math.floor(n) });
          break;
        }
        case 'assign': {
          const v = this.eval(step.value, obj);
          if (step.entityState) {
            if (token.entity) token.entity.states[step.entityState] = v;
          } else if (step.state) obj.states[step.state] = v;
          break;
        }
        case 'decide': {
          let yes: boolean;
          if (step.condition) {
            const a = this.eval(step.condition.left, obj);
            const b = this.eval(step.condition.right, obj);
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
            const p = step.probability === undefined ? 0.5 : this.eval(step.probability, obj);
            yes = obj.rng.next() < p;
          }
          const branch = yes ? step.then : step.else;
          if (branch && branch.length) token.frames.push({ steps: branch, i: 0 });
          break;
        }
        case 'execute': {
          const proc = obj.type.processes[step.process];
          if (!proc) throw new Error(`${obj.id}: processo inexistente ${step.process}`);
          token.frames.push({ steps: proc, i: 0 });
          break;
        }
        case 'tally': {
          let t = obj.st.custom.get(step.name);
          if (!t) obj.st.custom.set(step.name, (t = new Tally()));
          t.record(this.eval(step.value, obj));
          break;
        }
        default:
          throw new Error(`${obj.id}: passo desconhecido ${JSON.stringify(step)}`);
      }
    }
  }

  private pickLink(obj: ObjRuntime): Link {
    if (obj.links.length === 0) throw new Error(`${obj.id}: não tem ligação de saída`);
    if (obj.links.length === 1) return obj.links[0];
    let u = obj.rng.next() * obj.totalWeight;
    for (const l of obj.links) {
      u -= l.weight ?? 1;
      if (u <= 0) return l;
    }
    return obj.links[obj.links.length - 1];
  }
}

/** Corre uma réplica (atalho). */
export function runReplication(model: Model, opts: ReplicationOptions): ReplicationResult {
  return new Simulation(model, opts).run(opts.length, opts.warmup ?? 0);
}
