/**
 * Estudo de cenários: definição do problema (fatores, objetivo, restrições),
 * desenho em hipercubo latino e simulação de cada cenário com números aleatórios comuns.
 */
import { runExperiment, type ExperimentConfig } from './experiment';
import type { Model } from './model';
import { RandomStream, seedState } from './rng';
import { summarize, type Summary } from './statistics';

export interface StudyFactor {
  /** Parâmetro do modelo que varia. */
  param: string;
  min: number;
  max: number;
  integer?: boolean;
}

/** Termo do objetivo: peso × (estatística ou valor de um parâmetro). */
export interface ObjectiveTerm {
  kind: 'stat' | 'param';
  name: string;
  weight: number;
}

export interface StudyConstraint {
  stat: string;
  op: '<=' | '>=';
  value: number;
}

export interface StudyDef {
  factors: StudyFactor[];
  /** Intervalos dos parâmetros que não estão escolhidos para variar (para não se perderem). */
  ranges?: Record<string, { min?: number; max?: number }>;
  objective: { sense: 'min' | 'max'; terms: ObjectiveTerm[] };
  constraints?: StudyConstraint[];
  /** Número de cenários do desenho inicial (por omissão, 10 × fatores). */
  points?: number;
  replications?: number;
  length?: number;
  warmup?: number;
  seed?: number;
  /** Ciclo sequencial: cenários por iteração, máximo de cenários e tolerância relativa da melhoria esperada. */
  sequential?: { batch?: number; maxScenarios?: number; tolerance?: number };
  /** Escolha do melhor: método, zona de indiferença δ, nível α, réplicas iniciais, orçamento (OCBA) e máximo de finalistas. */
  selection?: { method?: 'KN' | 'OCBA'; delta?: number; alpha?: number; n0?: number; budget?: number; finalists?: number };
}

export type Point = Record<string, number>;

export interface DesignQuality {
  /** Menor distância entre dois pontos (escala 0–1 em cada eixo). */
  minDistance: number;
  /** Maior correlação absoluta entre dois fatores. */
  maxCorrelation: number;
}

export interface Design {
  points: Point[];
  quality: DesignQuality;
}

/** Valida a definição do problema; devolve as mensagens de erro. */
export function validateStudy(model: Model, s: StudyDef): string[] {
  const errors: string[] = [];
  const params = model.parameters ?? {};
  if (!s.factors.length) errors.push('Escolha pelo menos um parâmetro a variar.');
  const seen = new Set<string>();
  for (const f of s.factors) {
    if (!(f.param in params)) errors.push(`O parâmetro ${f.param} não existe.`);
    if (seen.has(f.param)) errors.push(`O parâmetro ${f.param} aparece duas vezes.`);
    seen.add(f.param);
    if (!Number.isFinite(f.min) || !Number.isFinite(f.max) || f.min >= f.max) errors.push(`${f.param}: o mínimo tem de ser menor do que o máximo.`);
  }
  if (!s.objective.terms.length) errors.push('Defina o objetivo (pelo menos um termo).');
  for (const t of s.objective.terms) {
    if (!Number.isFinite(t.weight)) errors.push(`Peso inválido em ${t.name}.`);
    if (t.kind === 'param' && !(t.name in params)) errors.push(`O parâmetro ${t.name} não existe.`);
  }
  return errors;
}

/** Estudo por omissão: os fatores dados e o tempo no sistema como objetivo a minimizar. */
export function defaultStudy(factors: StudyFactor[] = []): StudyDef {
  return { factors, objective: { sense: 'min', terms: [{ kind: 'stat', name: 'Sistema.TempoEmSistema', weight: 1 }] } };
}

/** Intervalo sugerido para um parâmetro ainda sem intervalo: de metade ao dobro do valor atual. */
export function suggestRange(value: number, integer = false): { min: number; max: number } {
  if (value === 0) return { min: 0, max: 1 };
  const [a, b] = [value / 2, value * 2].sort((x, y) => x - y);
  if (!integer) return { min: a, max: b };
  // um valor positivo nunca desce a 0 (por exemplo, zero operadores)
  const min = value > 0 ? Math.max(1, Math.floor(a)) : Math.floor(a);
  return { min, max: Math.max(min + 1, Math.ceil(b)) };
}

// ---------- hipercubo latino ----------

function shuffle(a: number[], rng: RandomStream): void {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
}

/** Qualidade de um desenho em [0,1]^k. */
export function designQuality(u: number[][]): DesignQuality {
  const n = u.length;
  const k = u[0]?.length ?? 0;
  let minD = Infinity;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      let d = 0;
      for (let c = 0; c < k; c++) d += (u[i][c] - u[j][c]) ** 2;
      minD = Math.min(minD, Math.sqrt(d));
    }
  let maxC = 0;
  for (let a = 0; a < k; a++)
    for (let b = a + 1; b < k; b++) {
      const xa = u.map((r) => r[a]);
      const xb = u.map((r) => r[b]);
      const ma = xa.reduce((s, v) => s + v, 0) / n;
      const mb = xb.reduce((s, v) => s + v, 0) / n;
      let sab = 0, saa = 0, sbb = 0;
      for (let i = 0; i < n; i++) {
        sab += (xa[i] - ma) * (xb[i] - mb);
        saa += (xa[i] - ma) ** 2;
        sbb += (xb[i] - mb) ** 2;
      }
      if (saa > 0 && sbb > 0) maxC = Math.max(maxC, Math.abs(sab / Math.sqrt(saa * sbb)));
    }
  return { minDistance: n > 1 ? minD : 0, maxCorrelation: maxC };
}

/**
 * Hipercubo latino em [0,1]^k: cada eixo dividido em n fatias, um ponto por fatia
 * (no centro da fatia). Entre `tries` arrumações aleatórias, fica a que mais espalha
 * os pontos (maior distância mínima), penalizando a correlação entre fatores.
 */
export function latinHypercube(n: number, k: number, seed = 1, tries = 300): number[][] {
  const rng = RandomStream.create(seedState(seed), 0, 0);
  let best: number[][] = [];
  let bestScore = -Infinity;
  for (let t = 0; t < tries; t++) {
    const cols = Array.from({ length: k }, () => {
      const p = Array.from({ length: n }, (_, i) => i);
      shuffle(p, rng);
      return p;
    });
    const u = Array.from({ length: n }, (_, i) => cols.map((c) => (c[i] + 0.5) / n));
    const q = designQuality(u);
    const score = q.minDistance - 0.5 * q.maxCorrelation;
    if (score > bestScore) {
      bestScore = score;
      best = u;
    }
  }
  return best;
}

/** Desenho do estudo: hipercubo latino passado para os limites (e inteiros) de cada fator. */
export function makeDesign(s: StudyDef): Design {
  const k = s.factors.length;
  const n = Math.max(2, s.points ?? 10 * k);
  const u = latinHypercube(n, k, s.seed ?? 1);
  const points = u.map((row) => {
    const p: Point = {};
    s.factors.forEach((f, c) => {
      let v = f.min + row[c] * (f.max - f.min);
      if (f.integer) v = Math.min(f.max, Math.max(f.min, Math.round(v)));
      p[f.param] = v;
    });
    return p;
  });
  // com fatores inteiros podem sair cenários repetidos: ficam só uma vez
  const seen = new Set<string>();
  const unique = points.filter((p) => {
    const key = JSON.stringify(p);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { points: unique, quality: designQuality(u) };
}

// ---------- simulação dos cenários ----------

export interface ScenarioResult {
  point: Point;
  /** Objetivo em cada réplica. */
  objective: number[];
  summary: Summary;
  /** Médias das estatísticas usadas no objetivo e nas restrições. */
  stats: Record<string, Summary>;
  feasible: boolean;
}

export interface StudyResult {
  scenarios: ScenarioResult[];
  /** Índice do melhor cenário admissível (pela média do objetivo). */
  best: number;
  elapsedMs: number;
}

export function objectiveValue(terms: ObjectiveTerm[], rep: Record<string, number>, params: Record<string, number>): number {
  let v = 0;
  for (const t of terms) {
    const x = t.kind === 'param' ? params[t.name] : rep[t.name];
    if (x === undefined) throw new Error(`A estatística ${t.name} não existe nos resultados.`);
    v += t.weight * x;
  }
  return v;
}

/**
 * Simula cada cenário com as mesmas sementes (números aleatórios comuns), para
 * as diferenças entre cenários terem menos ruído.
 */
export function runStudy(model: Model, s: StudyDef, points: Point[], onProgress?: (done: number, total: number) => void): StudyResult {
  const t0 = Date.now();
  const scenarios = points.map((point, i) => {
    const r = simulateScenario(model, s, point);
    onProgress?.(i + 1, points.length);
    return r;
  });
  return { scenarios, best: bestIndex(s, scenarios), elapsedMs: Date.now() - t0 };
}

/** Simula um cenário (réplicas com as sementes do estudo). */
export function simulateScenario(model: Model, s: StudyDef, point: Point): ScenarioResult {
  const params: Record<string, number> = {};
  for (const [k, p] of Object.entries(model.parameters ?? {})) params[k] = p.default;
  Object.assign(params, point);
  const used = [...new Set([...s.objective.terms.filter((t) => t.kind === 'stat').map((t) => t.name), ...(s.constraints ?? []).map((c) => c.stat)])];
  const cfg: ExperimentConfig = {
    length: s.length ?? 10000,
    warmup: s.warmup ?? 0,
    replications: s.replications ?? 10,
    seed: s.seed ?? 1,
    params: point,
  };
  const r = runExperiment(model, cfg);
  const objective = r.replications.map((rep) => objectiveValue(s.objective.terms, rep, params));
  const stats: Record<string, Summary> = {};
  for (const k of used) if (r.summary[k]) stats[k] = r.summary[k];
  const feasible = (s.constraints ?? []).every((c) => {
    const m = stats[c.stat]?.mean;
    return m !== undefined && (c.op === '<=' ? m <= c.value : m >= c.value);
  });
  return { point, objective, summary: summarize(objective), stats, feasible };
}

/** Índice do melhor cenário admissível pela média do objetivo (-1 se nenhum). */
export function bestIndex(s: StudyDef, scenarios: ScenarioResult[]): number {
  const sign = s.objective.sense === 'min' ? 1 : -1;
  let best = -1;
  scenarios.forEach((sc, i) => {
    if (sc.feasible && (best < 0 || sign * sc.summary.mean < sign * scenarios[best].summary.mean)) best = i;
  });
  return best;
}
