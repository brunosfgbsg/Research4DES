/**
 * Distribuições de probabilidade, descritas como dados (JSON).
 *
 * Sempre que possível usa-se a inversa da função de distribuição, com um só número
 * aleatório por amostra. Isso mantém os números aleatórios comuns sincronizados
 * entre cenários.
 */

export type DistSpec =
  | { dist: 'constant'; value: number }
  | { dist: 'uniform'; min: number; max: number }
  | { dist: 'exponential'; mean: number }
  | { dist: 'triangular'; min: number; mode: number; max: number }
  | { dist: 'normal'; mean: number; std: number }
  | { dist: 'lognormal'; mean: number; std: number }
  | { dist: 'erlang'; mean: number; k: number }
  | { dist: 'gamma'; shape: number; scale: number }
  | { dist: 'weibull'; shape: number; scale: number }
  | { dist: 'discrete'; values: number[]; probs: number[] };

export const DIST_NAMES = [
  'constant',
  'uniform',
  'exponential',
  'triangular',
  'normal',
  'lognormal',
  'erlang',
  'gamma',
  'weibull',
  'discrete',
] as const;

export interface Uniform01 {
  next(): number;
}

/** Inversa da normal padrão (algoritmo de Acklam, erro relativo < 1.2e-9). */
export function normalInv(p: number): number {
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const plow = 0.02425;
  if (p < plow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - plow) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

function gammaSample(shape: number, scale: number, u: Uniform01): number {
  // Marsaglia e Tsang (2000); para shape < 1 usa o truque de Stuart.
  if (shape < 1) {
    return gammaSample(shape + 1, scale, u) * Math.pow(u.next(), 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const z = normalInv(u.next());
    const v = Math.pow(1 + c * z, 3);
    if (v <= 0) continue;
    const x = u.next();
    if (Math.log(x) < 0.5 * z * z + d - d * v + d * Math.log(v)) return d * v * scale;
  }
}

/** Gera uma amostra da distribuição. */
export function sample(spec: DistSpec, u: Uniform01): number {
  switch (spec.dist) {
    case 'constant':
      return spec.value;
    case 'uniform':
      return spec.min + (spec.max - spec.min) * u.next();
    case 'exponential':
      return -spec.mean * Math.log(u.next());
    case 'triangular': {
      const { min: a, mode: c, max: b } = spec;
      const p = u.next();
      const fc = (c - a) / (b - a);
      return p < fc ? a + Math.sqrt(p * (b - a) * (c - a)) : b - Math.sqrt((1 - p) * (b - a) * (b - c));
    }
    case 'normal':
      return spec.mean + spec.std * normalInv(u.next());
    case 'lognormal': {
      // mean e std são os da própria variável (não do logaritmo), como no Arena.
      const s2 = Math.log(1 + (spec.std * spec.std) / (spec.mean * spec.mean));
      const mu = Math.log(spec.mean) - s2 / 2;
      return Math.exp(mu + Math.sqrt(s2) * normalInv(u.next()));
    }
    case 'erlang': {
      let prod = 1;
      for (let i = 0; i < spec.k; i++) prod *= u.next();
      return (-spec.mean / spec.k) * Math.log(prod);
    }
    case 'gamma':
      return gammaSample(spec.shape, spec.scale, u);
    case 'weibull':
      return spec.scale * Math.pow(-Math.log(u.next()), 1 / spec.shape);
    case 'discrete': {
      const p = u.next();
      let acc = 0;
      for (let i = 0; i < spec.values.length; i++) {
        acc += spec.probs[i];
        if (p <= acc) return spec.values[i];
      }
      return spec.values[spec.values.length - 1];
    }
  }
}

/** Valor esperado teórico (útil para validação e para mostrar ao utilizador). */
export function theoreticalMean(spec: DistSpec): number {
  switch (spec.dist) {
    case 'constant':
      return spec.value;
    case 'uniform':
      return (spec.min + spec.max) / 2;
    case 'exponential':
    case 'normal':
    case 'lognormal':
    case 'erlang':
      return spec.mean;
    case 'triangular':
      return (spec.min + spec.mode + spec.max) / 3;
    case 'gamma':
      return spec.shape * spec.scale;
    case 'weibull': {
      // Γ(1 + 1/shape) pela aproximação de Lanczos
      return spec.scale * Math.exp(logGamma(1 + 1 / spec.shape));
    }
    case 'discrete':
      return spec.values.reduce((s, v, i) => s + v * spec.probs[i], 0);
  }
}

/** Logaritmo da função gama (Lanczos, g = 7). */
export function logGamma(x: number): number {
  const g = 7;
  const coef = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  x -= 1;
  let a = coef[0];
  const t = x + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += coef[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
