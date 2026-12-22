/**
 * Explicação de cada elemento de uma expressão (função, operador, fila, recurso, parâmetro,
 * variável ou atributo), para o fundo do construtor de expressões.
 */
import { knownNames, PICTURE_ATTRIBUTE, type Model } from '../engine';
import { FUNC_HELP, symbolHelp, type HelpEntry } from './helpTexts';
import { formatExpression } from './modelOps';
import { tr } from './i18n';

const IDENT = /[\p{L}_][\p{L}\p{N}_]*/gu;
const OPERATOR = /<=|>=|==|<>|!=|[-+*/^%<>]/g;

const functionName = (name: string): string | undefined =>
  Object.hasOwn(FUNC_HELP, name) ? name : Object.keys(FUNC_HELP).find((f) => f.toLowerCase() === name.toLowerCase());

/**
 * Elemento da expressão no intervalo selecionado (ou junto ao cursor). Se aí não houver nenhum
 * nome, a função dentro de cujos parênteses está o cursor; senão, o operador junto ao cursor.
 */
export function elementAt(src: string, start: number, end = start): string | null {
  const touching = (re: RegExp) => [...src.matchAll(re)].find((m) => m.index <= start && end <= m.index + m[0].length)?.[0];
  const name = touching(IDENT);
  if (name) return name;
  const operator = touching(OPERATOR);
  if (operator) return operator;
  let depth = 0;
  for (let i = start - 1; i >= 0; i--) {
    if (src[i] === ')') depth++;
    else if (src[i] === '(' && depth-- === 0) {
      const fn = /([\p{L}_][\p{L}\p{N}_]*)\s*$/u.exec(src.slice(0, i))?.[1];
      if (fn && functionName(fn)) return fn;
      depth = 0;
    }
  }
  return null;
}

/** O que é e o que faz um elemento; null se não for conhecido. */
export function describeElement(model: Model, element: string): HelpEntry | null {
  const el = element.trim();
  const params = model.parameters ?? {};
  const variables = model.variables ?? {};
  const known = knownNames(model);
  const entry = (text: string): HelpEntry => ({ use: el, text });

  if (Object.hasOwn(params, el)) {
    const p = params[el];
    const text = tr(`Parâmetro do modelo. Valor atual: ${p.default}.`, `Model parameter. Current value: ${p.default}.`);
    return entry(p.description ? `${text} ${p.description}` : text);
  }
  if (Object.hasOwn(variables, el)) {
    const v = formatExpression(variables[el]);
    return entry(tr(`Variável global, igual para todas as entidades. Valor inicial: ${v}.`, `Global variable, the same for all entities. Initial value: ${v}.`));
  }
  const symbol = symbolHelp(el);
  if (symbol) return symbol;
  if (el === PICTURE_ATTRIBUTE)
    return entry(tr('Atributo da entidade: número da cor com que aparece na animação, de 1 a 8.', 'Entity attribute: number of the colour it shows in the animation, from 1 to 8.'));
  if (known.queues.has(el)) {
    const own = model.objects.find((o) => el === `Fila_${o.id}`);
    const byInput = own ? undefined : model.objects.find((o) => el.startsWith(`Fila_${o.id}_`));
    const input = byInput ? el.slice(`Fila_${byInput.id}_`.length) : '';
    const where = own
      ? tr(`Fila de espera do bloco ${own.id}.`, `Queue of the block ${own.id}.`)
      : tr(`Fila de espera da entrada ${input} do bloco ${byInput?.id}.`, `Queue of input ${input} of the block ${byInput?.id}.`);
    return entry(`${where} ${tr(`Usa-se dentro de uma função de filas, por exemplo NEF(${el}).`, `Use it inside a queue function, for example NEF(${el}).`)}`);
  }
  if (known.values.has(el)) return entry(tr('Atributo: cada entidade tem o seu valor.', 'Attribute: each entity has its own value.'));
  const fn = functionName(el);
  if (fn && !known.resources.has(el)) return symbolHelp(fn);
  if (known.resources.has(el)) {
    const what = Object.hasOwn(model.resources ?? {}, el)
      ? tr('Recurso do modelo.', 'Model resource.')
      : tr(`Recurso próprio do bloco ${el}.`, `Own resource of the block ${el}.`);
    return entry(`${what} ${tr(`Usa-se dentro de uma função de recursos, por exemplo NRL(${el}).`, `Use it inside a resource function, for example NRL(${el}).`)}`);
  }
  return null;
}
