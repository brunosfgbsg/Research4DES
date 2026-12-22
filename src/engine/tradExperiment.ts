/**
 * Experiências tradicionais: o utilizador escolhe parâmetros, escreve os cenários (um por linha),
 * simula-os todos com as mesmas sementes e compara-os (t emparelhado com Bonferroni). A decisão é uma
 * soma ponderada de notas entre um valor "mau" e um "bom"; o AHP serve só para obter os pesos.
 */
import { instanceProps, resolveType, type Model, type PropValue, type ObjectTypeDef } from './model';
import { BASE_LIBRARY } from './library';
import { Simulation, type ReplicationResult } from './simulation';
import { studentTQuantile, summarize, type Summary } from './statistics';

export const BASE_ID = 'base';

/** Semente usada quando a experiência não indica outra. */
export const DEFAULT_EXPERIMENT_SEED = 12345;

export type ParamKind = 'number' | 'int' | 'expression';
export type ParamValue = number | string;

export interface ExpParam {
  key: string;
  /** Grupo: 'param' | 'res' | 'var' | 'prop'. */
  group: 'param' | 'res' | 'var' | 'prop';
  element: string;
  /** Nome da propriedade (no grupo 'prop'). */
  prop?: string;
  label: string;
  kind: ParamKind;
  value: ParamValue;
}

export interface TradScenario {
  id: string;
  name: string;
  values: Record<string, ParamValue>;
}

export interface Indicator {
  id: string;
  name: string;
  kind: 'report' | 'expression';
  rowKey?: string;
  expression?: string;
  better: 'lower' | 'higher' | 'none';
}

export interface Criterion {
  key: string;
  /** Peso escrito pelo utilizador (%). */
  weight: number;
  better: 'lower' | 'higher';
  /** Valor que merece nota 0. */
  bad?: number;
  /** Valor que merece nota 1. */
  good?: number;
}

export interface TradExperiment {
  parameters: string[];
  scenarios: TradScenario[];
  referenceId?: string;
  indicators?: Indicator[];
  criteria?: Criterion[];
  /** Origem dos pesos: escritos ou calculados pelas comparações do AHP. */
  weightMode?: 'manual' | 'ahp';
  /** Comparações do AHP entre indicadores (chave: pairKey). */
  ahp?: Record<string, number>;
  replications?: number;
  length?: number;
  warmup?: number;
  seed?: number;
  confidence?: number;
}

export function emptyExperiment(name = 'Base'): TradExperiment {
  return { parameters: [], scenarios: [{ id: BASE_ID, name, values: {} }] };
}

const valueText = (v: PropValue): ParamValue => (typeof v === 'number' ? v : v === null || v === undefined ? '' : typeof v === 'string' ? v : typeof v === 'object' && 'param' in (v as object) ? (v as { param: string }).param : JSON.stringify(v));

/** Tudo o que se pode fazer variar: parâmetros, capacidades, variáveis e propriedades de expressão dos blocos. */
export function listParameters(model: Model): ExpParam[] {
  const out: ExpParam[] = [];
  for (const [n, p] of Object.entries(model.parameters ?? {}))
    out.push({ key: `param:${n}`, group: 'param', element: n, label: 'valor', kind: p.integer ? 'int' : 'number', value: p.default });
  for (const [n, r] of Object.entries(model.resources ?? {})) {
    const v = valueText(r.capacity as PropValue);
    out.push({ key: `res:${n}`, group: 'res', element: n, label: 'capacidade', kind: typeof v === 'number' ? 'int' : 'expression', value: v });
  }
  for (const [n, v] of Object.entries(model.variables ?? {})) out.push({ key: `var:${n}`, group: 'var', element: n, label: 'valor inicial', kind: typeof v === 'number' ? 'number' : 'expression', value: v });
  const types = new Map<string, ObjectTypeDef>([...BASE_LIBRARY, ...(model.objectTypes ?? [])].map((t) => [t.name, t]));
  for (const o of model.objects) {
    let t;
    try {
      t = resolveType(o.type, types);
    } catch {
      continue;
    }
    const props = instanceProps(t, o);
    for (const [k, d] of Object.entries(t.properties)) {
      if (d.kind !== 'expression') continue;
      const v = props[k];
      if (Array.isArray(v) || (typeof v === 'object' && v !== null && !('param' in v))) continue;
      out.push({ key: `prop:${o.id}:${k}`, group: 'prop', element: o.id, prop: k, label: d.label ?? k, kind: 'expression', value: valueText(v) });
    }
  }
  return out;
}

const toExpr = (v: ParamValue): number | string => {
  if (typeof v === 'number') return v;
  const n = Number(String(v).replace(',', '.'));
  return String(v).trim() !== '' && Number.isFinite(n) ? n : String(v).trim();
};

/** Valor de um parâmetro num cenário (a Base e os valores em falta usam o do modelo). */
export function scenarioValue(sc: TradScenario, p: ExpParam): ParamValue {
  return sc.id !== BASE_ID && sc.values[p.key] !== undefined ? sc.values[p.key] : p.value;
}

/** Cópia do modelo com os valores do cenário. */
export function applyScenario(model: Model, sc: TradScenario): Model {
  const m = JSON.parse(JSON.stringify(model)) as Model;
  delete m.experiment;
  delete m.study;
  if (sc.id === BASE_ID) return m;
  for (const [key, raw] of Object.entries(sc.values)) {
    const [g, a, b] = key.split(':');
    const v = toExpr(raw);
    if (g === 'param' && m.parameters?.[a]) m.parameters[a] = { ...m.parameters[a], default: Number(v) };
    else if (g === 'res' && m.resources?.[a]) m.resources[a].capacity = typeof v === 'number' ? v : v in (m.parameters ?? {}) ? { param: v } : v;
    else if (g === 'var' && m.variables && a in m.variables) m.variables[a] = v;
    else if (g === 'prop') {
      const o = m.objects.find((x) => x.id === a);
      if (o) o.properties = { ...(o.properties ?? {}), [b]: typeof v === 'string' && v in (m.parameters ?? {}) ? { param: v } : v };
    }
  }
  return m;
}

// ---------------------------------------------------------------------------
// Simulação
// ---------------------------------------------------------------------------

export interface ScenarioRow {
  key: string;
  /** Objeto (Sistema, Fila_X, recurso ou bloco) ou "Indicadores personalizados". */
  section: string;
  stat: string;
  summary: Summary;
  perReplication: number[];
}

export interface TradScenarioResult {
  scenarioId: string;
  name: string;
  rows: ScenarioRow[];
}

export interface TradResults {
  scenarios: TradScenarioResult[];
  replications: number;
  confidence: number;
  timeUnit: string;
  elapsedMs: number;
}

export const CUSTOM = 'custom';

export interface TradConfig {
  replications: number;
  length: number;
  warmup: number;
  seed: number;
  confidence: number;
}

export function experimentConfig(model: Model): TradConfig {
  const e = model.experiment;
  return { replications: e?.replications ?? 10, length: e?.length ?? 10000, warmup: e?.warmup ?? 1000, seed: e?.seed ?? DEFAULT_EXPERIMENT_SEED, confidence: e?.confidence ?? 0.95 };
}

/**
 * Simula todos os cenários com as mesmas sementes (números aleatórios comuns): a réplica r de
 * cada cenário usa o mesmo substream de cada fonte de aleatoriedade.
 */
export function runTradExperiment(
  model: Model,
  onProgress?: (scenario: number, scenarios: number, rep: number, reps: number) => void,
): TradResults {
  const t0 = Date.now();
  const exp = model.experiment ?? emptyExperiment();
  const cfg = experimentConfig(model);
  const exprs = (exp.indicators ?? []).filter((i) => i.kind === 'expression' && i.expression?.trim());
  const out: TradScenarioResult[] = [];
  exp.scenarios.forEach((sc, si) => {
    const m = applyScenario(model, sc);
    const reps: ReplicationResult[] = [];
    for (let r = 0; r < cfg.replications; r++) {
      onProgress?.(si + 1, exp.scenarios.length, r + 1, cfg.replications);
      const sim = new Simulation(m, { seed: cfg.seed, replication: r });
      const res = sim.run(cfg.length, cfg.warmup);
      for (const ind of exprs) {
        let v = NaN;
        try {
          v = sim.evalNum(ind.expression!, null, null);
        } catch {
          /* expressão inválida: fica sem valor */
        }
        res[`${CUSTOM}.${ind.id}`] = v;
      }
      reps.push(res);
    }
    const keys = Object.keys(reps[0] ?? {});
    out.push({
      scenarioId: sc.id,
      name: sc.name,
      rows: keys.map((k) => {
        const i = k.indexOf('.');
        const values = reps.map((x) => x[k]);
        return { key: k, section: k.slice(0, i), stat: k.slice(i + 1), summary: summarize(values.filter(Number.isFinite), cfg.confidence), perReplication: values };
      }),
    });
  });
  return { scenarios: out, replications: cfg.replications, confidence: cfg.confidence, timeUnit: model.timeUnit ?? '', elapsedMs: Date.now() - t0 };
}

export const rowOf = (res: TradScenarioResult | undefined, key: string) => res?.rows.find((r) => r.key === key);

// ---------------------------------------------------------------------------
// Indicadores e comparação
// ---------------------------------------------------------------------------

/** Sentido do "melhor" sugerido para uma estatística. */
export function defaultBetter(key: string): Indicator['better'] {
  const stat = key.slice(key.indexOf('.') + 1);
  if (/^(Saidas|Debito|Processadas|Destruidas)$/.test(stat)) return 'higher';
  if (/^(Utilizacao|OcupadosMedio|OcupadosMaximo|Criadas|Entradas|Observacoes|Contagem)$/.test(stat) || key.startsWith(`${CUSTOM}.`)) return 'none';
  return 'lower';
}

const MAIN = /^(Sistema\.(TempoEmSistema|Saidas)|Fila_.*\.(TempoMedio|NumeroMedio)|.*\.Utilizacao)$/;

export interface ResolvedIndicator extends Indicator {
  key: string;
}

/** Indicadores dos gráficos e da comparação: os escolhidos ou, se não houver, os principais. */
export function resolveIndicators(model: Model, results: TradResults | null, label: (key: string) => string): ResolvedIndicator[] {
  const chosen = model.experiment?.indicators;
  if (chosen) return chosen.map((i) => ({ ...i, key: i.kind === 'expression' ? `${CUSTOM}.${i.id}` : i.rowKey ?? '' }));
  const rows = results?.scenarios[0]?.rows ?? [];
  return rows.filter((r) => MAIN.test(r.key)).map((r) => ({ id: r.key, name: label(r.key), kind: 'report' as const, rowKey: r.key, better: defaultBetter(r.key), key: r.key }));
}

export interface Comparison {
  scenarioId: string;
  mean: number;
  halfWidth: number;
  percent: number;
  n: number;
  significant: boolean;
  verdict: 'better' | 'worse' | 'equal' | 'different' | 'na';
}

const avg = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);

/** Compara cada cenário com a referência, réplica a réplica (t emparelhado, Bonferroni α/k). */
export function compareScenarios(ref: number[], others: { scenarioId: string; values: number[] }[], confidence: number, better: Indicator['better']): Comparison[] {
  const k = Math.max(1, others.length);
  const alpha = (1 - confidence) / k;
  const refMean = avg(ref.filter(Number.isFinite));
  return others.map(({ scenarioId, values }) => {
    const d: number[] = [];
    for (let r = 0; r < Math.min(ref.length, values.length); r++) if (Number.isFinite(ref[r]) && Number.isFinite(values[r])) d.push(values[r] - ref[r]);
    const n = d.length;
    if (n === 0) return { scenarioId, mean: NaN, halfWidth: NaN, percent: NaN, n, significant: false, verdict: 'na' as const };
    const m = avg(d);
    const sd = n > 1 ? Math.sqrt(d.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1)) : NaN;
    const hw = n > 1 ? studentTQuantile(1 - alpha / 2, n - 1) * (sd / Math.sqrt(n)) : NaN;
    const tol = 1e-12 * Math.max(1, Math.abs(refMean));
    const significant = n > 1 && (sd === 0 ? Math.abs(m) > tol : Math.abs(m) > hw);
    const verdict: Comparison['verdict'] = n < 2 ? 'na' : !significant ? 'equal' : better === 'none' ? 'different' : (m < 0) === (better === 'lower') ? 'better' : 'worse';
    return { scenarioId, mean: m, halfWidth: hw, percent: refMean !== 0 && Number.isFinite(refMean) ? (m / Math.abs(refMean)) * 100 : NaN, n, significant, verdict };
  });
}

export interface BestResult {
  bestId: string;
  tied: string[];
  vsBest: Comparison[];
}

/** Melhor cenário (melhor média) e os que não se distinguem dele (empatados). */
export function bestScenario(series: { scenarioId: string; values: number[] }[], confidence: number, better: Indicator['better']): BestResult | null {
  if (better === 'none' || series.length < 2) return null;
  const a = (v: number[]) => avg(v.filter(Number.isFinite));
  const valid = series.filter((s) => Number.isFinite(a(s.values)));
  if (valid.length < 2) return null;
  const best = valid.reduce((x, y) => ((better === 'lower' ? a(y.values) < a(x.values) : a(y.values) > a(x.values)) ? y : x));
  const vsBest = compareScenarios(best.values, series.filter((s) => s !== best), confidence, better);
  return { bestId: best.scenarioId, tied: vsBest.filter((c) => c.verdict === 'equal').map((c) => c.scenarioId), vsBest };
}

// ---------------------------------------------------------------------------
// Decisão: soma ponderada de notas entre um valor "mau" e um "bom"
// ---------------------------------------------------------------------------

export interface DecisionRow {
  scenarioId: string;
  name: string;
  /** Pontuação de 0 a 100. */
  score: number;
  /** Parte da pontuação que vem de cada critério (nota × peso). */
  parts: number[];
  notes: number[];
  rank: number;
  /** % das réplicas em que o cenário fica em 1.º lugar. */
  firstShare: number;
  /** A pontuação não se distingue estatisticamente da do primeiro. */
  tied: boolean;
  /** Vantagem do primeiro sobre este cenário, em pontos, réplica a réplica (ausente no primeiro). */
  lead?: { mean: number; halfWidth: number };
}

export interface Decision {
  ranking: DecisionRow[];
  /** Cenários sem valor em algum critério: ficam fora do ranking. */
  noData: { scenarioId: string; name: string }[];
}

export const weightSum = (c: Criterion[]) => c.reduce((a, x) => a + (Number.isFinite(x.weight) ? x.weight : 0), 0);
export const weightsOk = (c: Criterion[]) => c.length > 0 && Math.abs(weightSum(c) - 100) < 0.01 && c.every((x) => x.weight >= 0);

export type LimitsState = 'ok' | 'missing' | 'equal' | 'reversed';

/** Verifica os valores "mau" e "bom" e se concordam com o sentido do critério. */
export function limitsState(c: Criterion): LimitsState {
  if (c.bad === undefined || c.good === undefined || !Number.isFinite(c.bad) || !Number.isFinite(c.good)) return 'missing';
  if (c.bad === c.good) return 'equal';
  return c.good > c.bad === (c.better === 'higher') ? 'ok' : 'reversed';
}

/** Nota de 0 (no valor mau, ou pior) a 1 (no valor bom, ou melhor), linear entre os dois. */
export function note(value: number, bad: number, good: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, (value - bad) / (good - bad))) : NaN;
}

/**
 * Ponto de partida para os valores "mau" e "bom": de zero ao dobro do cenário de referência, que fica
 * a meio da escala. Não depende dos outros cenários. Sem referência diferente de zero não há sugestão.
 */
export function suggestLimits(key: string, reference: number, better: Criterion['better']): { bad: number; good: number } | null {
  if (!Number.isFinite(reference) || reference === 0) return null;
  const round = (v: number) => Number(v.toPrecision(3));
  const low = round(reference - Math.abs(reference));
  let high = round(reference + Math.abs(reference));
  if (key.endsWith('.Utilizacao')) high = Math.min(1, high);
  return better === 'lower' ? { bad: high, good: low } : { bad: low, good: high };
}

function ranks(values: number[]): number[] {
  const order = values.map((v, i) => ({ i, v })).sort((a, b) => b.v - a.v);
  const rank = new Array<number>(values.length);
  order.forEach((o, k) => (rank[o.i] = k > 0 && Math.abs(o.v - order[k - 1].v) < 1e-9 ? rank[order[k - 1].i] : k + 1));
  return rank;
}

/**
 * Ordena os cenários pela pontuação das médias. A mesma pontuação, calculada réplica a réplica, dá o
 * teste ao primeiro lugar (t emparelhado com Bonferroni contra cada um dos outros).
 */
export function decide(results: TradResults, criteria: Criterion[]): Decision {
  if (!criteria.length || criteria.some((c) => limitsState(c) !== 'ok')) return { ranking: [], noData: [] };
  const scoreOf = (notes: number[]) => notes.reduce((a, x, k) => a + x * criteria[k].weight, 0);
  const all = results.scenarios.map((s) => {
    const rows = criteria.map((c) => rowOf(s, c.key));
    const at = (get: (r: ScenarioRow) => number) =>
      criteria.map((c, k) => {
        const row = rows[k];
        return row ? note(get(row), c.bad!, c.good!) : NaN;
      });
    const notes = at((r) => r.summary.mean);
    return {
      scenarioId: s.scenarioId,
      name: s.name,
      notes,
      score: scoreOf(notes),
      reps: Array.from({ length: results.replications }, (_, r) => scoreOf(at((row) => row.perReplication[r]))),
    };
  });
  const valid = all.filter((s) => Number.isFinite(s.score));
  const noData = all.filter((s) => !Number.isFinite(s.score)).map(({ scenarioId, name }) => ({ scenarioId, name }));
  if (!valid.length) return { ranking: [], noData };

  const wins = valid.map(() => 0);
  let counted = 0;
  for (let r = 0; r < results.replications; r++) {
    const v = valid.map((s) => s.reps[r]);
    if (!v.every(Number.isFinite)) continue;
    counted++;
    const best = Math.max(...v);
    const winners = v.flatMap((x, i) => (x >= best - 1e-9 ? [i] : []));
    for (const i of winners) wins[i] += 1 / winners.length;
  }
  const rank = ranks(valid.map((s) => s.score));
  const order = valid.map((s, i) => ({ s, i })).sort((a, b) => b.s.score - a.s.score);
  const first = order[0].s;
  const vsFirst = new Map(
    compareScenarios(first.reps, order.slice(1).map(({ s }) => ({ scenarioId: s.scenarioId, values: s.reps })), results.confidence, 'higher').map((c) => [c.scenarioId, c]),
  );
  return {
    noData,
    ranking: order.map(({ s, i }) => {
      const c = vsFirst.get(s.scenarioId);
      return {
        scenarioId: s.scenarioId,
        name: s.name,
        score: s.score,
        notes: s.notes,
        parts: s.notes.map((x, k) => x * criteria[k].weight),
        rank: rank[i],
        firstShare: counted ? (wins[i] / counted) * 100 : NaN,
        tied: !!c && c.verdict !== 'worse',
        ...(c ? { lead: { mean: -c.mean, halfWidth: c.halfWidth } } : {}),
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// AHP (Saaty): pesos dos indicadores a partir de comparações duas a duas
// ---------------------------------------------------------------------------

const RI = [0, 0, 0, 0.58, 0.9, 1.12, 1.24, 1.32, 1.41, 1.45, 1.49, 1.51, 1.48, 1.56, 1.57, 1.59];
export const pairKey = (a: string, b: string) => `${a}||${b}`;

/** Aproxima à escala de Saaty: de 1 a 9 e os seus inversos. */
export function snapSaaty(a: number): number {
  if (!(a > 0)) return 1;
  return a >= 1 ? Math.min(9, Math.round(a)) : 1 / Math.min(9, Math.round(1 / a));
}

/** Quantas vezes `a` é mais importante do que `b` (1 se ainda não foi comparado). */
export function judgment(stored: Record<string, number> | undefined, a: string, b: string): number {
  const v = stored?.[pairKey(a, b)];
  if (v !== undefined && v > 0) return snapSaaty(v);
  const w = stored?.[pairKey(b, a)];
  if (w !== undefined && w > 0) return snapSaaty(1 / w);
  return 1;
}

export interface Priorities {
  weights: number[];
  lambdaMax: number;
  ci: number;
  cr: number;
  consistent: boolean;
}

export function priorities(m: number[][]): Priorities {
  const n = m.length;
  if (n === 0) return { weights: [], lambdaMax: 0, ci: 0, cr: 0, consistent: true };
  let w = new Array(n).fill(1 / n);
  for (let it = 0; it < 200; it++) {
    const next = m.map((row) => row.reduce((a, x, j) => a + x * w[j], 0));
    const s = next.reduce((a, b) => a + b, 0);
    const nw = next.map((x) => x / s);
    const diff = nw.reduce((a, x, i) => a + Math.abs(x - w[i]), 0);
    w = nw;
    if (diff < 1e-12) break;
  }
  const mw = m.map((row) => row.reduce((a, x, j) => a + x * w[j], 0));
  const lambdaMax = mw.reduce((a, x, i) => a + x / w[i], 0) / n;
  const ci = n > 2 ? (lambdaMax - n) / (n - 1) : 0;
  const ri = RI[Math.min(n, RI.length - 1)];
  const cr = n > 2 && ri > 0 ? ci / ri : 0;
  return { weights: w, lambdaMax, ci, cr, consistent: cr < 0.1 };
}

export function criteriaMatrix(criteria: Criterion[], stored: Record<string, number> | undefined): number[][] {
  return criteria.map((a) => criteria.map((b) => (a.key === b.key ? 1 : judgment(stored, a.key, b.key))));
}

/** Comparação que mais se afasta dos pesos calculados, e o valor da escala que concordaria com eles. */
export function worstJudgment(m: number[][], weights: number[]): { i: number; j: number; suggested: number } | null {
  let worst: { i: number; j: number; suggested: number } | null = null;
  let max = 0;
  for (let i = 0; i < m.length; i++)
    for (let j = i + 1; j < m.length; j++) {
      const suggested = snapSaaty(weights[i] / weights[j]);
      const gap = Math.abs(Math.log((m[i][j] * weights[j]) / weights[i]));
      if (gap > max && Math.abs(suggested - m[i][j]) > 1e-9) {
        max = gap;
        worst = { i, j, suggested };
      }
    }
  return worst;
}

/** Percentagens com duas casas que somam exatamente 100. */
export function toPercent(weights: number[]): number[] {
  const total = weights.reduce((a, b) => a + b, 0);
  const w = weights.map((x) => Math.round((x / total) * 10000) / 100);
  const top = w.indexOf(Math.max(...w));
  if (top >= 0) w[top] = +(w[top] + 100 - w.reduce((a, b) => a + b, 0)).toFixed(2);
  return w;
}

/** Critérios com os pesos em vigor: os escritos ou os do AHP. */
export function effectiveCriteria(exp: TradExperiment): Criterion[] {
  const criteria = exp.criteria ?? [];
  if (exp.weightMode !== 'ahp' || !criteria.length) return criteria;
  const w = toPercent(priorities(criteriaMatrix(criteria, exp.ahp)).weights);
  return criteria.map((c, i) => ({ ...c, weight: w[i] }));
}
