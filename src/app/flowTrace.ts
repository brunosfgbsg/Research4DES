/**
 * Verificar fluxo: corre uma replicação curta e guarda cada acontecimento com o estado das filas e
 * dos recursos nesse instante, para a reprodução passo a passo na tela (sem DOM).
 */
import { flatOrigins, flattenModel, Simulation, type Model, type TraceEvent } from '../engine';

export interface FlowStep extends TraceEvent {
  /** Entidades em fila em cada bloco com fila (só os que mudaram desde o passo anterior não são guardados à parte). */
  queues: Record<string, number>;
  /** Recurso de cada bloco que ocupa: ocupados e capacidade. */
  busy: Record<string, [number, number]>;
}

export interface FlowTrace {
  steps: FlowStep[];
  error?: string;
  /** Parou por chegar ao limite de passos ou de entidades. */
  truncated: boolean;
}

class Stop extends Error {}

export function runFlowTrace(model: Model, opts: { until?: number; seed?: number; maxEntities?: number; maxSteps?: number } = {}): FlowTrace {
  const until = opts.until ?? 1e9;
  const maxEntities = opts.maxEntities ?? 30;
  const maxSteps = opts.maxSteps ?? 20000;
  const steps: FlowStep[] = [];
  const flat = flattenModel(model).objects;
  const ids = flat.map((o) => o.id);
  // O limite de entidades conta só as chegadas: as cópias e as entidades de um lote desfeito
  // (Separar) não são entidades novas a entrar no sistema.
  const notArrivals = new Set(flat.filter((o) => o.type === 'Separar').map((o) => o.id));
  const origin = flatOrigins(model);
  const root = (id: string) => origin.get(id) ?? id;
  let created = 0;
  let truncated = false;
  let error: string | undefined;
  let sim: Simulation | null = null;
  const snapshot = () => {
    const queues: Record<string, number> = {};
    const busy: Record<string, [number, number]> = {};
    for (const id of ids) {
      const st = sim?.objectState(id);
      if (!st) continue;
      if (st.queue.length) queues[id] = st.queue.length;
      if (Number.isFinite(st.capacity)) busy[id] = [st.busy, st.capacity];
    }
    return { queues, busy };
  };
  try {
    sim = new Simulation(model, {
      seed: opts.seed ?? 1,
      trace: (e) => {
        if (e.kind === 'create' && e.entity !== undefined && !notArrivals.has(e.object)) {
          created++;
          if (created > maxEntities) {
            truncated = true;
            throw new Stop();
          }
        }
        steps.push({ ...e, ...snapshot() });
        if (steps.length >= maxSteps) {
          truncated = true;
          throw new Stop();
        }
      },
    });
    sim.start(0);
    sim.advanceTo(until);
  } catch (e) {
    if (!(e instanceof Stop)) error = e instanceof Error ? e.message : String(e);
  }
  // O estado das filas no momento do aviso pode ainda não incluir a própria entidade: acerta-se
  // a partir do passo seguinte, que já o reflete.
  for (let i = 0; i < steps.length - 1; i++) {
    if (steps[i].kind === 'queue') steps[i].queues = { ...steps[i + 1].queues };
  }
  // Os blocos de dentro de um subprocesso aparecem no bloco Subprocesso.
  const mapped: FlowStep[] = [];
  for (const st of steps) {
    const object = root(st.object);
    if (st.kind === 'leave' && st.to !== undefined && root(st.to) === object) continue;
    const queues: Record<string, number> = {};
    for (const [k, v] of Object.entries(st.queues)) queues[root(k)] = (queues[root(k)] ?? 0) + v;
    const busy: Record<string, [number, number]> = {};
    for (const [k, v] of Object.entries(st.busy)) {
      const r = root(k);
      busy[r] = busy[r] ? [busy[r][0] + v[0], busy[r][1] + v[1]] : v;
    }
    mapped.push({ ...st, object, to: st.to === undefined ? undefined : root(st.to), queues, busy });
  }
  return { steps: mapped, error, truncated };
}

export type EntityStatus = 'in' | 'queue' | 'move' | 'gone';
export interface EntityView {
  id: number;
  type: string;
  obj: string;
  status: EntityStatus;
  /** Em movimento: bloco de origem. */
  from?: string;
  /** Passo em que mudou de estado pela última vez. */
  changedAt: number;
  /** Número da figura (cor) da entidade nesse momento. */
  picture?: number;
}

/** Estado das entidades depois de aplicar os passos 0 … cursor − 1. */
export function entitiesAt(steps: FlowStep[], cursor: number): Map<number, EntityView> {
  const ents = new Map<number, EntityView>();
  for (let i = 0; i < Math.min(cursor, steps.length); i++) applyStep(ents, steps[i], i);
  return ents;
}

export function applyStep(ents: Map<number, EntityView>, s: FlowStep, i: number): void {
  if (s.entity === undefined) return;
  const cur = ents.get(s.entity);
  const type = s.entityType ?? cur?.type ?? '';
  const picture = s.picture ?? cur?.picture;
  const set = (v: Omit<EntityView, 'id' | 'type' | 'picture'>) => ents.set(s.entity!, { id: s.entity!, type, picture, ...v });
  switch (s.kind) {
    case 'create':
      set({ obj: s.object, status: 'in', changedAt: i });
      break;
    case 'enter':
      // vinda de uma ligação: continua o mesmo movimento (o mesmo changedAt), para não percorrer a ligação duas vezes
      if (cur?.status === 'move') set({ obj: s.object, status: 'in', from: cur.from, changedAt: cur.changedAt });
      else set({ obj: s.object, status: 'in', changedAt: i });
      break;
    case 'queue':
      set({ obj: s.object, status: 'queue', changedAt: i });
      break;
    case 'seize':
    case 'release':
      set({ obj: s.object, status: 'in', changedAt: cur?.changedAt ?? i });
      break;
    case 'leave':
      set({ obj: s.to ?? s.object, from: s.object, status: 'move', changedAt: i });
      break;
    case 'destroy':
    case 'join':
      set({ obj: s.object, status: 'gone', changedAt: i });
      break;
  }
}
