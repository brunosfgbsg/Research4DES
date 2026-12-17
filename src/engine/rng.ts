/**
 * Gerador MRG32k3a de L'Ecuyer (1999), com streams e substreams (L'Ecuyer et al., 2002).
 *
 * Organização usada pelo motor:
 *  - cada fonte de aleatoriedade do modelo (por exemplo, o tempo de serviço de um posto)
 *    recebe o seu próprio stream;
 *  - cada réplica usa o substream com o mesmo número em todos os streams.
 * Assim, a réplica r do cenário A e a réplica r do cenário B usam os mesmos números
 * aleatórios em cada fonte (números aleatórios comuns), o que reduz a variância das
 * comparações entre cenários.
 */

const M1 = 4294967087;
const M2 = 4294944443;
const A12 = 1403580;
const A13N = 810728;
const A21 = 527612;
const A23N = 1370589;
const NORM = 2.328306549295727688e-10;

type Mat = bigint[][];
const M1n = BigInt(M1);
const M2n = BigInt(M2);

function modn(a: bigint, m: bigint): bigint {
  const r = a % m;
  return r < 0n ? r + m : r;
}

function matMul(a: Mat, b: Mat, m: bigint): Mat {
  const r: Mat = [
    [0n, 0n, 0n],
    [0n, 0n, 0n],
    [0n, 0n, 0n],
  ];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      let s = 0n;
      for (let k = 0; k < 3; k++) s += a[i][k] * b[k][j];
      r[i][j] = modn(s, m);
    }
  return r;
}

function matPow2e(a: Mat, e: number, m: bigint): Mat {
  let r = a;
  for (let i = 0; i < e; i++) r = matMul(r, r, m);
  return r;
}

function matPow(a: Mat, n: number, m: bigint): Mat {
  let result: Mat = [
    [1n, 0n, 0n],
    [0n, 1n, 0n],
    [0n, 0n, 1n],
  ];
  let base = a;
  let k = n;
  while (k > 0) {
    if (k & 1) result = matMul(result, base, m);
    base = matMul(base, base, m);
    k = Math.floor(k / 2);
  }
  return result;
}

function matVec(a: Mat, v: number[], m: bigint): number[] {
  return a.map((row) => Number(modn(row[0] * BigInt(v[0]) + row[1] * BigInt(v[1]) + row[2] * BigInt(v[2]), m)));
}

// Matrizes de transição de um passo de cada componente.
const T1: Mat = [
  [0n, 1n, 0n],
  [0n, 0n, 1n],
  [modn(-BigInt(A13N), M1n), BigInt(A12), 0n],
];
const T2: Mat = [
  [0n, 1n, 0n],
  [0n, 0n, 1n],
  [modn(-BigInt(A23N), M2n), 0n, BigInt(A21)],
];

// Saltos de 2^76 passos (substream) e 2^127 passos (stream), calculados uma vez.
let jumps: { s1: Mat; s2: Mat; g1: Mat; g2: Mat } | null = null;
function getJumps() {
  if (!jumps) {
    jumps = {
      s1: matPow2e(T1, 76, M1n),
      s2: matPow2e(T2, 76, M2n),
      g1: matPow2e(T1, 127, M1n),
      g2: matPow2e(T2, 127, M2n),
    };
  }
  return jumps;
}

/** Semente por omissão do MRG32k3a: seis vezes 12345. */
export const DEFAULT_SEED_STATE: readonly number[] = [12345, 12345, 12345, 12345, 12345, 12345];

/** Converte uma semente inteira num estado inicial válido (seis números). */
export function seedState(seed?: number): number[] {
  if (seed === undefined) return [...DEFAULT_SEED_STATE];
  // splitmix32 para espalhar a semente pelos seis números
  let x = seed >>> 0;
  const next = () => {
    x = (x + 0x9e3779b9) >>> 0;
    let z = x;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  };
  const s = [next() % M1, next() % M1, next() % M1, next() % M2, next() % M2, next() % M2];
  if (s[0] === 0 && s[1] === 0 && s[2] === 0) s[0] = 1;
  if (s[3] === 0 && s[4] === 0 && s[5] === 0) s[3] = 1;
  return s;
}

export class RandomStream {
  private s1: number[];
  private s2: number[];

  constructor(state: readonly number[] = DEFAULT_SEED_STATE) {
    this.s1 = [state[0], state[1], state[2]];
    this.s2 = [state[3], state[4], state[5]];
  }

  /** Estado atual (seis números), útil para guardar e reproduzir. */
  get state(): number[] {
    return [...this.s1, ...this.s2];
  }

  /** Número uniforme em ]0, 1[. */
  next(): number {
    const s1 = this.s1;
    const s2 = this.s2;
    let p1 = A12 * s1[1] - A13N * s1[0];
    p1 -= Math.trunc(p1 / M1) * M1;
    if (p1 < 0) p1 += M1;
    s1[0] = s1[1];
    s1[1] = s1[2];
    s1[2] = p1;

    let p2 = A21 * s2[2] - A23N * s2[0];
    p2 -= Math.trunc(p2 / M2) * M2;
    if (p2 < 0) p2 += M2;
    s2[0] = s2[1];
    s2[1] = s2[2];
    s2[2] = p2;

    return p1 > p2 ? (p1 - p2) * NORM : (p1 - p2 + M1) * NORM;
  }

  /**
   * Cria o gerador do stream `stream` e substream `substream` a partir de um estado base.
   * stream e substream começam em 0.
   */
  static create(base: readonly number[], stream: number, substream: number): RandomStream {
    const j = getJumps();
    let s1 = [base[0], base[1], base[2]];
    let s2 = [base[3], base[4], base[5]];
    if (stream > 0) {
      s1 = matVec(matPow(j.g1, stream, M1n), s1, M1n);
      s2 = matVec(matPow(j.g2, stream, M2n), s2, M2n);
    }
    if (substream > 0) {
      s1 = matVec(matPow(j.s1, substream, M1n), s1, M1n);
      s2 = matVec(matPow(j.s2, substream, M2n), s2, M2n);
    }
    return new RandomStream([...s1, ...s2]);
  }
}
