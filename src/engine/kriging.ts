/**
 * Kriging estocástico (Ankenman, Nelson e Staum, 2010) e melhoria esperada.
 *
 *   Y(x) = β0 + M(x) + ε(x),   M ~ processo gaussiano com correlação
 *   r(x, x') = exp(−Σ θ_j (x_j − x'_j)²) nas entradas escaladas para [0, 1],
 *   e ruído de simulação com variância conhecida em cada ponto (variância da média
 *   das réplicas). β0, τ² e θ estimam-se por máxima verosimilhança.
 */
import { normalCdf, normalPdf } from './statistics';

export interface KrigingFit {
  beta0: number;
  tau2: number;
  theta: number[];
  /** Log-verosimilhança no ótimo. */
  logLik: number;
  predict(x: number[]): { mean: number; mse: number };
}

// ---------- álgebra ----------

/** Fatorização de Cholesky (devolve L, triangular inferior) ou null se não for definida positiva. */
export function cholesky(a: number[][]): number[][] | null {
  const n = a.length;
  const L = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = a[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (i === j) {
        if (!(s > 0)) return null;
        L[i][i] = Math.sqrt(s);
      } else L[i][j] = s / L[j][j];
    }
  }
  return L;
}

/** Resolve (L Lᵀ) x = b. */
export function cholSolve(L: number[][], b: number[]): number[] {
  const n = L.length;
  const y = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i][k] * y[k];
    y[i] = s / L[i][i];
  }
  const x = new Array<number>(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k];
    x[i] = s / L[i][i];
  }
  return x;
}

const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);

/** Nelder–Mead (minimização) simples. */
export function nelderMead(f: (x: number[]) => number, x0: number[], step = 1, maxIter = 300): { x: number[]; fx: number } {
  const n = x0.length;
  let simplex = [x0, ...x0.map((_, i) => x0.map((v, j) => (i === j ? v + step : v)))].map((x) => ({ x, fx: f(x) }));
  for (let it = 0; it < maxIter; it++) {
    simplex.sort((a, b) => a.fx - b.fx);
    const best = simplex[0], worst = simplex[n], second = simplex[n - 1];
    if (Math.abs(worst.fx - best.fx) < 1e-8 * (1 + Math.abs(best.fx))) break;
    const c = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += simplex[i].x[j] / n;
    const at = (t: number) => c.map((v, j) => v + t * (worst.x[j] - v));
    const r = at(-1), fr = f(r);
    if (fr < best.fx) {
      const e = at(-2), fe = f(e);
      simplex[n] = fe < fr ? { x: e, fx: fe } : { x: r, fx: fr };
    } else if (fr < second.fx) simplex[n] = { x: r, fx: fr };
    else {
      const k = fr < worst.fx ? at(-0.5) : at(0.5);
      const fk = f(k);
      if (fk < Math.min(fr, worst.fx)) simplex[n] = { x: k, fx: fk };
      else simplex = simplex.map((p, i) => (i === 0 ? p : ((x) => ({ x, fx: f(x) }))(p.x.map((v, j) => best.x[j] + 0.5 * (v - best.x[j])))));
    }
  }
  simplex.sort((a, b) => a.fx - b.fx);
  return simplex[0];
}

// ---------- kriging ----------

function corr(a: number[], b: number[], theta: number[]): number {
  let s = 0;
  for (let j = 0; j < a.length; j++) s += theta[j] * (a[j] - b[j]) ** 2;
  return Math.exp(-s);
}

interface Parts {
  L: number[][];
  beta0: number;
  alpha: number[];
  oneKi1: number;
  Ki1: number[];
  logLik: number;
}

function parts(X: number[][], y: number[], noise: number[], tau2: number, theta: number[]): Parts | null {
  const n = X.length;
  const K = X.map((a, i) => X.map((b, j) => tau2 * corr(a, b, theta) + (i === j ? noise[i] + tau2 * 1e-8 : 0)));
  const L = cholesky(K);
  if (!L) return null;
  const ones = new Array<number>(n).fill(1);
  const Ki1 = cholSolve(L, ones);
  const Kiy = cholSolve(L, y);
  const oneKi1 = Ki1.reduce((s, v) => s + v, 0);
  const beta0 = Kiy.reduce((s, v) => s + v, 0) / oneKi1;
  const r = y.map((v) => v - beta0);
  const alpha = cholSolve(L, r);
  let logDet = 0;
  for (let i = 0; i < n; i++) logDet += 2 * Math.log(L[i][i]);
  const logLik = -0.5 * logDet - 0.5 * dot(r, alpha) - 0.5 * n * Math.log(2 * Math.PI);
  return { L, beta0, alpha, oneKi1, Ki1, logLik };
}

/**
 * Ajusta o kriging estocástico.
 * @param X pontos em [0,1]^k   @param y médias das réplicas   @param noise variância de cada média
 */
export function fitKriging(X: number[][], y: number[], noise: number[]): KrigingFit {
  const n = X.length;
  const k = X[0]?.length ?? 0;
  if (n < 2) throw new Error('São precisos pelo menos 2 cenários para ajustar o kriging.');
  const mean = y.reduce((s, v) => s + v, 0) / n;
  const varY = Math.max(1e-12, y.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, n - 1));
  // parâmetros em escala logarítmica: [log τ², log θ_1, ..., log θ_k]
  const negLL = (p: number[]) => {
    if (p.some((v) => !Number.isFinite(v) || Math.abs(v) > 12)) return 1e30;
    const res = parts(X, y, noise, Math.exp(p[0]), p.slice(1).map(Math.exp));
    return res ? -res.logLik : 1e30;
  };
  let best = { x: [Math.log(varY), ...new Array<number>(k).fill(Math.log(5))], fx: Infinity };
  for (const t0 of [0.5, 5, 30]) {
    const r = nelderMead(negLL, [Math.log(varY), ...new Array<number>(k).fill(Math.log(t0))], 1.5, 400);
    if (r.fx < best.fx) best = r;
  }
  return krigingWith(X, y, noise, Math.exp(best.x[0]), best.x.slice(1).map(Math.exp));
}

/** Kriging com τ² e θ já conhecidos (por exemplo, vindos de um ajuste feito noutro sítio). */
export function krigingWith(X: number[][], y: number[], noise: number[], tau2: number, theta: number[]): KrigingFit {
  const varY = Math.max(1e-12, tau2);
  const P = parts(X, y, noise, tau2, theta) ?? parts(X, y, noise.map((v) => v + varY * 1e-6), tau2, theta)!;
  return {
    beta0: P.beta0,
    tau2,
    theta,
    logLik: P.logLik,
    predict(x: number[]) {
      const c = X.map((xi) => tau2 * corr(x, xi, theta));
      const Kic = cholSolve(P.L, c);
      const u = 1 - dot(P.Ki1, c);
      const mse = Math.max(0, tau2 - dot(c, Kic) + (u * u) / P.oneKi1);
      return { mean: P.beta0 + dot(c, P.alpha), mse };
    },
  };
}

/** Melhoria esperada (minimização) de um ponto com previsão `mean` e desvio `s`, face ao melhor atual `fmin`. */
export function expectedImprovement(mean: number, s: number, fmin: number): number {
  if (!(s > 1e-12)) return Math.max(0, fmin - mean);
  const z = (fmin - mean) / s;
  return (fmin - mean) * normalCdf(z) + s * normalPdf(z);
}
