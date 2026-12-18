import { logGamma } from './distributions';

/** Estatística por observação (ex.: tempo em sistema de cada entidade). Algoritmo de Welford. */
export class Tally {
  count = 0;
  private m = 0;
  private s = 0;
  min = Infinity;
  max = -Infinity;

  record(x: number): void {
    this.count++;
    const d = x - this.m;
    this.m += d / this.count;
    this.s += d * (x - this.m);
    if (x < this.min) this.min = x;
    if (x > this.max) this.max = x;
  }

  get mean(): number {
    return this.count > 0 ? this.m : NaN;
  }

  get variance(): number {
    return this.count > 1 ? this.s / (this.count - 1) : NaN;
  }

  reset(): void {
    this.count = 0;
    this.m = 0;
    this.s = 0;
    this.min = Infinity;
    this.max = -Infinity;
  }
}

/** Estatística ponderada no tempo (ex.: número em fila, unidades ocupadas). */
export class TimeWeighted {
  private area = 0;
  /** Área acumulada desde o início, que o aquecimento não apaga (para as séries ao longo do tempo). */
  private cum = 0;
  private lastTime: number;
  private startTime: number;
  value: number;
  max: number;

  constructor(initial = 0, time = 0) {
    this.value = initial;
    this.max = initial;
    this.lastTime = time;
    this.startTime = time;
  }

  update(value: number, time: number): void {
    const inc = this.value * (time - this.lastTime);
    this.area += inc;
    this.cum += inc;
    this.lastTime = time;
    this.value = value;
    if (value > this.max) this.max = value;
  }

  add(delta: number, time: number): void {
    this.update(this.value + delta, time);
  }

  average(time: number): number {
    const span = time - this.startTime;
    if (span <= 0) return this.value;
    return (this.area + this.value * (time - this.lastTime)) / span;
  }

  /** Integral do valor desde o início até `time`. */
  integral(time: number): number {
    return this.cum + this.value * (time - this.lastTime);
  }

  /** Recomeça a contagem (fim do período de aquecimento), mantendo o valor atual. */
  reset(time: number): void {
    this.cum += this.value * (time - this.lastTime);
    this.area = 0;
    this.lastTime = time;
    this.startTime = time;
    this.max = this.value;
  }
}

/** Função beta incompleta regularizada I_x(a, b), por fração contínua (Lentz). */
function betaInc(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const lbeta = logGamma(a + b) - logGamma(a) - logGamma(b);
  const front = Math.exp(Math.log(x) * a + Math.log(1 - x) * b + lbeta);
  if (x > (a + 1) / (a + b + 2)) return 1 - betaInc(1 - x, b, a);
  const tiny = 1e-300;
  let f = 1;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  f = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let num = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + num * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + num / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    f *= d * c;
    num = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + num * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + num / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    f *= delta;
    if (Math.abs(delta - 1) < 1e-14) break;
  }
  return (front * f) / a;
}

/** Função de distribuição da t de Student com df graus de liberdade. */
export function studentTCdf(t: number, df: number): number {
  const x = df / (df + t * t);
  const tail = 0.5 * betaInc(x, df / 2, 0.5);
  return t >= 0 ? 1 - tail : tail;
}

/** Quantil da t de Student (por bisseção sobre a função de distribuição). */
export function studentTQuantile(p: number, df: number): number {
  if (p === 0.5) return 0;
  let lo = -1e3;
  let hi = 1e3;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (studentTCdf(mid, df) < p) lo = mid;
    else hi = mid;
    if (hi - lo < 1e-12) break;
  }
  return (lo + hi) / 2;
}

export interface Summary {
  n: number;
  mean: number;
  std: number;
  min: number;
  max: number;
  /** Meia amplitude do intervalo de confiança. */
  halfWidth: number;
  ciLow: number;
  ciHigh: number;
  confidence: number;
}

/** Resume uma amostra (ex.: a média de cada réplica) com intervalo de confiança t de Student. */
export function summarize(values: number[], confidence = 0.95): Summary {
  const xs = values.filter((v) => Number.isFinite(v));
  const n = xs.length;
  const mean = n > 0 ? xs.reduce((s, v) => s + v, 0) / n : NaN;
  const std = n > 1 ? Math.sqrt(xs.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1)) : NaN;
  const halfWidth = n > 1 ? studentTQuantile(1 - (1 - confidence) / 2, n - 1) * (std / Math.sqrt(n)) : NaN;
  return {
    n,
    mean,
    std,
    min: n > 0 ? Math.min(...xs) : NaN,
    max: n > 0 ? Math.max(...xs) : NaN,
    halfWidth,
    ciLow: mean - halfWidth,
    ciHigh: mean + halfWidth,
    confidence,
  };
}

/** Densidade da normal padrão. */
export function normalPdf(z: number): number {
  return Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
}

/** Função de distribuição da normal padrão (erro absoluto < 1e-7, Abramowitz e Stegun 7.1.26). */
export function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}
