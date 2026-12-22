/**
 * Linguagem de expressões (como no DES-Simulator e no Arena):
 *   operadores  + - * / ^ %   == != < <= > >=   and or not
 *   funções     if, min, max, abs, round, floor, ceil, sqrt, exp, ln, log10
 *   aleatórias  UNIF, EXPO, NORM, TRIA, LOGN, ERLA, WEIB, GAMM
 *   estado      NEF(fila) NRO(rec) NRL(rec) CR(rec)
 *               TMF TXF NMF NXF NTF (fila)   NMO NXO TUR (recurso)
 *   nomes       TNOW, parâmetros, variáveis globais, atributos da entidade,
 *               createTime, entityType; texto entre aspas ('Cliente').
 *
 * As expressões são compiladas uma vez para funções JavaScript.
 */
import { normalInv, sample, type DistSpec, type Uniform01 } from './distributions';

export type Value = number | string;

export interface ExprContext {
  now(): number;
  rng(): Uniform01;
  /** Valor de um nome (atributo, variável, parâmetro, createTime, entityType). */
  name(id: string): Value;
  queueStat(fn: string, queue: string): number;
  resourceStat(fn: string, resource: string): number;
}

type Node =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'id'; v: string }
  | { t: 'un'; op: string; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node }
  | { t: 'call'; fn: string; args: Node[] };

export const QUEUE_FUNCS = ['NEF', 'TMF', 'TXF', 'NMF', 'NXF', 'NTF'];
export const RESOURCE_FUNCS = ['NRO', 'NRL', 'CR', 'NMO', 'NXO', 'TUR'];
export const RANDOM_FUNCS = ['UNIF', 'EXPO', 'NORM', 'TRIA', 'LOGN', 'ERLA', 'WEIB', 'GAMM'];
export const MATH_FUNCS = ['if', 'min', 'max', 'abs', 'round', 'floor', 'ceil', 'sqrt', 'exp', 'ln', 'log10'];

/** Descrição das funções, para a ajuda e o construtor ƒx. */
export const FUNCTION_HELP: Record<string, string> = {
  NEF: 'Número de entidades na fila',
  NRO: 'Número de recursos ocupados',
  NRL: 'Número de recursos livres',
  CR: 'Capacidade do recurso',
  TMF: 'Tempo médio na fila',
  TXF: 'Tempo máximo na fila',
  NMF: 'Número médio na fila',
  NXF: 'Número máximo na fila',
  NTF: 'Total de entidades que entraram na fila',
  NMO: 'Número médio de recursos ocupados',
  NXO: 'Número máximo de recursos ocupados',
  TUR: 'Taxa de utilização do recurso (NMO / CR)',
  UNIF: 'Uniforme(mín, máx)',
  EXPO: 'Exponencial(média)',
  NORM: 'Normal(média, desvio)',
  TRIA: 'Triangular(mín, moda, máx)',
  LOGN: 'Lognormal(média, desvio)',
  ERLA: 'Erlang(média, k)',
  WEIB: 'Weibull(forma, escala)',
  GAMM: 'Gama(forma, escala)',
  if: 'if(condição, valor se sim, valor se não)',
  min: 'Mínimo',
  max: 'Máximo',
  abs: 'Valor absoluto',
  round: 'Arredondar',
  floor: 'Arredondar para baixo',
  ceil: 'Arredondar para cima',
  sqrt: 'Raiz quadrada',
  exp: 'Exponencial (e^x)',
  ln: 'Logaritmo natural',
  log10: 'Logaritmo de base 10',
};

const ARITY: Record<string, [number, number]> = {
  if: [3, 3], min: [1, 99], max: [1, 99], abs: [1, 1], round: [1, 1], floor: [1, 1], ceil: [1, 1],
  sqrt: [1, 1], exp: [1, 1], ln: [1, 1], log10: [1, 1],
  UNIF: [2, 2], EXPO: [1, 1], NORM: [2, 2], TRIA: [3, 3], LOGN: [2, 2], ERLA: [2, 2], WEIB: [2, 2], GAMM: [2, 2],
};

export class ExprError extends Error {}

/** Nomes das funções conhecidas, indexados em minúsculas: Round, ROUND e round são a mesma função. */
const FUNC_NAMES = new Map(
  [...Object.keys(ARITY), ...QUEUE_FUNCS, ...RESOURCE_FUNCS].map((f) => [f.toLowerCase(), f] as const),
);

// ---------- análise ----------

function tokenize(src: string): string[] {
  const re = /\s*(\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|'[^']*'|"[^"]*"|[A-Za-zÀ-ÿ_][\wÀ-ÿ]*|==|!=|<>|<=|>=|&&|\|\||[-+*/^%(),<>!])/y;
  const out: string[] = [];
  // pilha de parênteses: true = parênteses de uma função (aí a vírgula separa argumentos)
  const parens: boolean[] = [];
  let pos = 0;
  while (pos < src.length) {
    if (/^\s*$/.test(src.slice(pos))) break;
    re.lastIndex = pos;
    const m = re.exec(src);
    if (!m) throw new ExprError(`Carácter inesperado em "${src.slice(pos).trim().slice(0, 10)}"`);
    const t = m[1] === '<>' ? '!=' : m[1]; // <> é o mesmo que !=
    if (t === '(') parens.push(out.length > 0 && /^[A-Za-zÀ-ÿ_]/.test(out[out.length - 1]));
    if (t === ')') parens.pop();
    pos = re.lastIndex;
    // fora dos argumentos de uma função, "1,5" é o número decimal 1.5 (vírgula portuguesa)
    if (/^\d+$/.test(t) && !parens[parens.length - 1]) {
      const dec = /^,(\d+)/.exec(src.slice(pos));
      if (dec) {
        out.push(`${t}.${dec[1]}`);
        pos += dec[0].length;
        continue;
      }
    }
    out.push(t);
  }
  return out;
}

const BIN_PREC: Record<string, number> = {
  or: 1, '||': 1, and: 2, '&&': 2,
  '==': 3, '!=': 3, '<': 4, '<=': 4, '>': 4, '>=': 4,
  '+': 5, '-': 5, '*': 6, '/': 6, '%': 6, '^': 8,
};

export function parse(src: string): Node {
  const tk = tokenize(src);
  let i = 0;
  const peek = () => tk[i];
  const next = () => tk[i++];
  const expect = (s: string) => {
    if (tk[i] !== s) throw new ExprError(`Esperava "${s}"${tk[i] ? ` e encontrei "${tk[i]}"` : ' no fim'}`);
    i++;
  };
  function primary(): Node {
    const t = next();
    if (t === undefined) throw new ExprError('Expressão incompleta');
    if (/^\d/.test(t)) return { t: 'num', v: Number(t) };
    if (t[0] === "'" || t[0] === '"') return { t: 'str', v: t.slice(1, -1) };
    if (t === '(') {
      const e = expr(0);
      expect(')');
      return e;
    }
    if (t === '-' || t === '+') return { t: 'un', op: t, a: unaryOperand() };
    if (t === 'not' || t === '!') return { t: 'un', op: 'not', a: unaryOperand() };
    if (/^[A-Za-zÀ-ÿ_]/.test(t)) {
      if (peek() === '(') {
        next();
        const args: Node[] = [];
        if (peek() !== ')') {
          for (;;) {
            args.push(expr(0));
            if (peek() === ',') next();
            else break;
          }
        }
        expect(')');
        const fn = FUNC_NAMES.get(t.toLowerCase());
        if (!fn) throw new ExprError(`Função desconhecida ${t}`);
        return { t: 'call', fn, args };
      }
      return { t: 'id', v: t };
    }
    throw new ExprError(`Símbolo inesperado "${t}"`);
  }
  function unaryOperand(): Node {
    // o unário liga mais forte do que tudo exceto ^
    let a = primary();
    while (peek() === '^') {
      next();
      a = { t: 'bin', op: '^', a, b: unaryOperandRight() };
    }
    return a;
  }
  function unaryOperandRight(): Node {
    return unaryOperand();
  }
  function expr(minPrec: number): Node {
    let a = primary();
    for (;;) {
      const op = peek();
      const p = op !== undefined ? BIN_PREC[op] : undefined;
      if (p === undefined || p < minPrec) break;
      next();
      // ^ associa à direita
      const b = expr(op === '^' ? p : p + 1);
      a = { t: 'bin', op, a, b };
    }
    return a;
  }
  const root = expr(0);
  if (i < tk.length) throw new ExprError(`Sobra "${tk[i]}" no fim da expressão`);
  return root;
}

// ---------- compilação ----------

export type Compiled = (ctx: ExprContext) => Value;

const truthy = (v: Value) => (typeof v === 'string' ? v.length > 0 : v !== 0);
const num = (v: Value) => (typeof v === 'number' ? v : Number.NaN);

function compileNode(n: Node): Compiled {
  switch (n.t) {
    case 'num':
      return () => n.v;
    case 'str':
      return () => n.v;
    case 'id': {
      const id = n.v;
      if (id === 'TNOW') return (c) => c.now();
      if (id === 'true') return () => 1;
      if (id === 'false') return () => 0;
      return (c) => c.name(id);
    }
    case 'un': {
      const a = compileNode(n.a);
      if (n.op === '-') return (c) => -num(a(c));
      if (n.op === '+') return (c) => num(a(c));
      return (c) => (truthy(a(c)) ? 0 : 1);
    }
    case 'bin': {
      const a = compileNode(n.a);
      const b = compileNode(n.b);
      switch (n.op) {
        case '+': return (c) => num(a(c)) + num(b(c));
        case '-': return (c) => num(a(c)) - num(b(c));
        case '*': return (c) => num(a(c)) * num(b(c));
        case '/': return (c) => num(a(c)) / num(b(c));
        case '%': return (c) => num(a(c)) % num(b(c));
        case '^': return (c) => Math.pow(num(a(c)), num(b(c)));
        case '==': return (c) => (a(c) === b(c) ? 1 : 0);
        case '!=': return (c) => (a(c) !== b(c) ? 1 : 0);
        case '<': return (c) => (a(c) < b(c) ? 1 : 0);
        case '<=': return (c) => (a(c) <= b(c) ? 1 : 0);
        case '>': return (c) => (a(c) > b(c) ? 1 : 0);
        case '>=': return (c) => (a(c) >= b(c) ? 1 : 0);
        case 'and': case '&&': return (c) => (truthy(a(c)) && truthy(b(c)) ? 1 : 0);
        case 'or': case '||': return (c) => (truthy(a(c)) || truthy(b(c)) ? 1 : 0);
      }
      throw new ExprError(`Operador desconhecido ${n.op}`);
    }
    case 'call': {
      const fn = n.fn;
      if (QUEUE_FUNCS.includes(fn) || RESOURCE_FUNCS.includes(fn)) {
        if (n.args.length !== 1 || n.args[0].t !== 'id') throw new ExprError(`${fn} recebe o nome de ${QUEUE_FUNCS.includes(fn) ? 'uma fila' : 'um recurso'}`);
        const target = (n.args[0] as { v: string }).v;
        return QUEUE_FUNCS.includes(fn) ? (c) => c.queueStat(fn, target) : (c) => c.resourceStat(fn, target);
      }
      const ar = ARITY[fn];
      if (!ar) throw new ExprError(`Função desconhecida ${fn}`);
      if (n.args.length < ar[0] || n.args.length > ar[1]) throw new ExprError(`${fn} recebe ${ar[0] === ar[1] ? ar[0] : `${ar[0]} ou mais`} argumento(s)`);
      const args = n.args.map(compileNode);
      if (fn === 'if') return (c) => (truthy(args[0](c)) ? args[1](c) : args[2](c));
      const nums = (c: ExprContext) => args.map((f) => num(f(c)));
      const dist = (spec: (x: number[]) => DistSpec): Compiled => (c) => sample(spec(nums(c)), c.rng());
      switch (fn) {
        case 'min': return (c) => Math.min(...nums(c));
        case 'max': return (c) => Math.max(...nums(c));
        case 'abs': return (c) => Math.abs(nums(c)[0]);
        case 'round': return (c) => Math.round(nums(c)[0]);
        case 'floor': return (c) => Math.floor(nums(c)[0]);
        case 'ceil': return (c) => Math.ceil(nums(c)[0]);
        case 'sqrt': return (c) => Math.sqrt(nums(c)[0]);
        case 'exp': return (c) => Math.exp(nums(c)[0]);
        case 'ln': return (c) => Math.log(nums(c)[0]);
        case 'log10': return (c) => Math.log10(nums(c)[0]);
        case 'UNIF': return dist(([a, b]) => ({ dist: 'uniform', min: a, max: b }));
        case 'EXPO': return dist(([m]) => ({ dist: 'exponential', mean: m }));
        case 'NORM': return (c) => {
          const [m, s] = nums(c);
          return m + s * normalInv(c.rng().next());
        };
        case 'TRIA': return dist(([a, m, b]) => ({ dist: 'triangular', min: a, mode: m, max: b }));
        case 'LOGN': return dist(([m, s]) => ({ dist: 'lognormal', mean: m, std: s }));
        case 'ERLA': return dist(([m, k]) => ({ dist: 'erlang', mean: m, k }));
        case 'WEIB': return dist(([k, l]) => ({ dist: 'weibull', shape: k, scale: l }));
        case 'GAMM': return dist(([k, s]) => ({ dist: 'gamma', shape: k, scale: s }));
      }
      throw new ExprError(`Função desconhecida ${fn}`);
    }
  }
}

const cache = new Map<string, Compiled | ExprError>();

/** Compila (com cache) uma expressão. Lança ExprError se estiver mal escrita. */
export function compile(src: string): Compiled {
  let c = cache.get(src);
  if (!c) {
    try {
      c = compileNode(parse(src));
    } catch (e) {
      c = e instanceof ExprError ? e : new ExprError(String(e));
    }
    cache.set(src, c);
  }
  if (c instanceof ExprError) throw c;
  return c;
}

/** Nomes usados numa expressão, separados por papel (para validação). */
export function references(src: string): { names: Set<string>; queues: Set<string>; resources: Set<string> } {
  const names = new Set<string>();
  const queues = new Set<string>();
  const resources = new Set<string>();
  const walk = (n: Node): void => {
    switch (n.t) {
      case 'id':
        if (n.v !== 'TNOW' && n.v !== 'true' && n.v !== 'false') names.add(n.v);
        break;
      case 'un':
        walk(n.a);
        break;
      case 'bin':
        walk(n.a);
        walk(n.b);
        break;
      case 'call':
        if (QUEUE_FUNCS.includes(n.fn)) queues.add((n.args[0] as { v: string }).v);
        else if (RESOURCE_FUNCS.includes(n.fn)) resources.add((n.args[0] as { v: string }).v);
        else n.args.forEach(walk);
        break;
    }
  };
  walk(parse(src));
  return { names, queues, resources };
}
