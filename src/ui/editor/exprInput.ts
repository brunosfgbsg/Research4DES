/**
 * Campo de expressão com construtor ƒx: lista de funções, filas, recursos,
 * parâmetros, variáveis e atributos, que se inserem no cursor.
 */
import { formatExpression, getType, parseExpression } from '../../app/modelOps';
import {
  checkExpression,
  knownNames,
  MATH_FUNCS,
  QUEUE_FUNCS,
  RANDOM_FUNCS,
  RESOURCE_FUNCS,
  type Model,
  type ValueExpr,
} from '../../engine';
import { describeElement, elementAt } from '../../app/exprHelp';
import { tr } from '../../app/i18n';
import { esc } from '../util';

export interface ExprInputOptions {
  placeholder?: string;
  /** Texto de ajuda do campo. */
  title?: string;
  /** Verificação própria do campo (por omissão, checkExpression). */
  check?: (src: string) => string | null;
  /** Falso onde não há entidade: o construtor não mostra os atributos. */
  attributes?: boolean;
}

const ARG_HINT: Record<string, string> = {
  UNIF: '(0, 1)', EXPO: '(1)', NORM: '(1, 0.1)', TRIA: '(0, 1, 2)', LOGN: '(1, 0.5)', ERLA: '(1, 2)', WEIB: '(2, 1)', GAMM: '(2, 0.5)',
  if: '(condição, sim, não)', min: '(a, b)', max: '(a, b)', abs: '(x)', round: '(x)', floor: '(x)', ceil: '(x)', sqrt: '(x)', exp: '(x)', ln: '(x)', log10: '(x)',
};

/** Texto que termina dentro dos parênteses de uma função de filas ou de recursos. */
const NAME_ARG = new RegExp(`\\b(${[...QUEUE_FUNCS, ...RESOURCE_FUNCS].join('|')})\\s*\\([^()]*$`, 'i');

export function exprInput(
  model: Model,
  value: ValueExpr | undefined,
  onSet: (v: ValueExpr) => void,
  onError: (msg: string) => void,
  opts: ExprInputOptions = {},
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'expr-input';
  const inp = document.createElement('input');
  inp.value = formatExpression(value);
  inp.placeholder = opts.placeholder ?? '';
  inp.title = opts.title ?? 'Número ou expressão, ex.: EXPO(5), TRIA(1, 2, 4), if(NEF(Fila_X) > 3, 1, 0)';
  inp.spellcheck = false;
  inp.autocomplete = 'off';
  const fx = document.createElement('button');
  fx.type = 'button';
  fx.className = 'fx-btn';
  fx.textContent = 'ƒx';
  fx.title = 'Construtor de expressões';
  wrap.append(inp, fx);

  const check = opts.check ?? ((src: string) => checkExpression(model, src));
  const commit = () => {
    const v = parseExpression(inp.value);
    if (typeof v === 'string') {
      const err = check(v);
      inp.classList.toggle('invalid', !!err);
      if (err) {
        onError(err);
        return;
      }
    } else inp.classList.remove('invalid');
    onSet(v);
  };
  inp.addEventListener('change', commit);
  fx.addEventListener('click', () => openBuilder(model, inp, () => commit(), check, opts.attributes ?? true));
  return wrap;
}

function openBuilder(
  model: Model,
  inp: HTMLInputElement,
  done: () => void,
  checkSrc: (src: string) => string | null,
  withAttributes: boolean,
): void {
  document.querySelector('.fx-pop')?.remove();
  const known = knownNames(model);
  const pop = document.createElement('div');
  pop.className = 'fx-pop';
  // só as filas e recursos que existem de facto (blocos que ocupam, recursos do modelo, objetos com capacidade)
  const types = new Map<string, ReturnType<typeof getType> | null>();
  const typeOf = (name: string) => {
    if (!types.has(name)) {
      try {
        types.set(name, getType(model, name));
      } catch {
        types.set(name, null);
      }
    }
    return types.get(name);
  };
  const queues = model.objects.filter((o) => JSON.stringify(typeOf(o.type)?.processes ?? {}).includes('"seize"')).map((o) => `Fila_${o.id}`);
  const resources = [
    ...Object.keys(model.resources ?? {}),
    ...model.objects.filter((o) => {
      const t = typeOf(o.type);
      return !!t && t.capacityProperty in t.properties;
    }).map((o) => o.id),
  ].filter((r) => known.resources.has(r));
  type Item = { ins: string; label: string };
  const buttons = (items: Item[]) =>
    `<div class="fx-items" data-notr>${items
      .map((i) => `<button type="button" data-ins="${esc(i.ins)}">${esc(i.label)}</button>`)
      .join('')}</div>`;
  const group = (title: string, items: Item[]) => (items.length ? `<details open><summary>${esc(title)}</summary>${buttons(items)}</details>` : '');
  // Valores: do modelo (tempo e parâmetros), variáveis globais e atributos da entidade
  const named = (names: Iterable<string>): Item[] => [...names].map((n) => ({ ins: n, label: n }));
  const params = Object.keys(model.parameters ?? {});
  const attributes = [...known.values].filter((n) => !params.includes(n) && !known.variables.has(n));
  const subgroup = (title: string, items: Item[], empty = '') =>
    `<div class="fx-sub"><h4>${esc(title)}</h4>${items.length ? buttons(items) : `<p class="muted small">${esc(empty)}</p>`}</div>`;
  const values = `<details open><summary>Valores</summary>
    ${subgroup('Modelo', named(['TNOW', ...params]))}
    ${subgroup('Variáveis', named(known.variables), 'Ainda não há variáveis.')}
    ${withAttributes ? subgroup('Atributos', named(attributes)) : ''}
  </details>`;
  const fn = (f: string, arg: string) => ({ ins: `${f}${arg}`, label: f });
  // Filas e Recursos: as funções à parte dos nomes que existem no modelo, que são o que se lhes dá.
  // A função entra com o primeiro nome já selecionado; tocar noutro nome substitui-o.
  const namedGroup = (title: string, funcs: string[], namesTitle: string, names: string[]) =>
    names.length
      ? `<details open><summary>${esc(title)}</summary>
          ${subgroup('Funções', funcs.map((f) => fn(f, `(${names[0]})`)))}
          ${subgroup(namesTitle, named(names))}
        </details>`
      : '';
  pop.innerHTML = `
    <div class="fx-head"><strong>Construtor de expressões</strong><button type="button" class="icon-btn small" data-close>✕</button></div>
    <textarea rows="2" spellcheck="false">${esc(inp.value)}</textarea>
    <p class="fx-err small"></p>
    <div class="fx-body">
    <div class="fx-keys">${['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '.', '(', ')', ','].map((k) => `<button type="button" data-key="${k}">${k}</button>`).join('')}<button type="button" data-bs title="Apagar o último carácter">⌫</button></div>
    <div class="fx-groups">
      ${group('Aleatórias', RANDOM_FUNCS.map((f) => fn(f, ARG_HINT[f] ?? '()')))}
      ${namedGroup('Filas', QUEUE_FUNCS, 'Filas do modelo', queues)}
      ${namedGroup('Recursos', RESOURCE_FUNCS, 'Recursos do modelo', resources)}
      ${values}
      ${group('Matemática e lógica', [
        ...MATH_FUNCS.map((f) => fn(f, ARG_HINT[f] ?? '()')),
        ...['+', '-', '*', '/', '^', '==', '<>', '<', '<=', '>', '>=', 'and', 'or', 'not'].map((o) => ({ ins: ` ${o} `, label: o })),
      ])}
    </div>
    </div>
    <div class="fx-help small" data-notr aria-live="polite"></div>
    <div class="fx-foot"><button type="button" class="btn" data-close>Cancelar</button><button type="button" class="btn primary" data-ok>Aplicar</button></div>`;
  const ta = pop.querySelector('textarea')!;
  const err = pop.querySelector<HTMLElement>('.fx-err')!;
  const check = () => {
    const v = parseExpression(ta.value);
    const e = typeof v === 'string' ? checkSrc(v) : null;
    err.textContent = e ?? '';
    return !e;
  };
  ta.addEventListener('input', check);

  // Explicação no fundo: do último elemento tocado ou daquele onde está o cursor
  const helpBox = pop.querySelector<HTMLElement>('.fx-help')!;
  let current: string | null = null;
  const showHelp = (element: string | null) => {
    const h = element ? describeElement(model, element) : null;
    helpBox.innerHTML = h
      ? `<strong>${esc(h.use)}</strong><span>${esc(h.text)}</span>`
      : `<span class="muted">${esc(tr('Toque numa função ou num nome para ver o que é. Exemplo: if(NEF(Fila_Caixa) > 5, 1, 0)', 'Tap a function or a name to see what it is. Example: if(NEF(Fila_Caixa) > 5, 1, 0)'))}</span>`;
  };
  const explain = (element: string | null) => {
    if (element && describeElement(model, element)) current = element;
    showHelp(current);
  };
  const explainCaret = () => explain(elementAt(ta.value, ta.selectionStart ?? 0, ta.selectionEnd ?? undefined));
  for (const ev of ['keyup', 'pointerup', 'input']) ta.addEventListener(ev, explainCaret);
  pop.querySelectorAll<HTMLButtonElement>('[data-ins]').forEach((b) => {
    // com o rato, passar por cima mostra a explicação sem tocar
    b.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && showHelp(b.dataset.ins!.split('(')[0]));
    b.addEventListener('pointerleave', () => showHelp(current));
    b.addEventListener('click', () => {
      let s = ta.selectionStart ?? ta.value.length;
      let e = ta.selectionEnd ?? s;
      const ins = b.dataset.ins!;
      // um operador não cabe dentro de NEF(…) ou NRL(…), que só levam um nome: entra a seguir ao parêntese
      const rest = /^[^()]*\)/.exec(ta.value.slice(e))?.[0];
      if (ins.startsWith(' ') && rest && NAME_ARG.test(ta.value.slice(0, s))) s = e = e + rest.length;
      ta.value = ta.value.slice(0, s) + ins + ta.value.slice(e);
      const open = ins.indexOf('(');
      const pos = open >= 0 ? s + open + 1 : s + ins.length;
      ta.focus();
      ta.setSelectionRange(pos, open >= 0 ? s + ins.length - 1 : pos);
      explain(ins.split('(')[0]);
      check();
    });
  });
  // teclas 0–9: escrevem sem abrir o teclado do iPad/iPhone
  let caret = ta.value.length;
  const keep = () => (caret = ta.selectionStart ?? caret);
  ta.addEventListener('keyup', keep);
  ta.addEventListener('pointerup', keep);
  ta.addEventListener('input', keep);
  pop.querySelectorAll<HTMLButtonElement>('[data-key],[data-bs]').forEach((b) => {
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      const s0 = document.activeElement === ta ? ta.selectionStart ?? caret : Math.min(caret, ta.value.length);
      const e0 = document.activeElement === ta ? ta.selectionEnd ?? s0 : s0;
      if (b.dataset.bs !== undefined) {
        const from = e0 > s0 ? s0 : Math.max(0, s0 - 1);
        ta.value = ta.value.slice(0, from) + ta.value.slice(e0);
        caret = from;
      } else {
        ta.value = ta.value.slice(0, s0) + b.dataset.key! + ta.value.slice(e0);
        caret = s0 + 1;
      }
      if (document.activeElement === ta) ta.setSelectionRange(caret, caret);
      check();
    });
  });
  const close = () => pop.remove();
  pop.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  pop.querySelector('[data-ok]')!.addEventListener('click', () => {
    if (!check()) return;
    inp.value = ta.value.trim();
    close();
    done();
  });
  document.body.append(pop);
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
  explainCaret();
  check();
}
