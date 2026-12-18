/**
 * Campo de expressão com construtor ƒx: lista de funções, filas, recursos,
 * parâmetros, variáveis e atributos, que se inserem no cursor.
 */
import { formatExpression, getType, parseExpression } from '../../app/modelOps';
import {
  checkExpression,
  FUNCTION_HELP,
  knownNames,
  MATH_FUNCS,
  QUEUE_FUNCS,
  RANDOM_FUNCS,
  RESOURCE_FUNCS,
  type Model,
  type ValueExpr,
} from '../../engine';
import { esc } from '../util';

export interface ExprInputOptions {
  placeholder?: string;
  /** Texto de ajuda do campo. */
  title?: string;
}

const ARG_HINT: Record<string, string> = {
  UNIF: '(0, 1)', EXPO: '(1)', NORM: '(1, 0.1)', TRIA: '(0, 1, 2)', LOGN: '(1, 0.5)', ERLA: '(1, 2)', WEIB: '(2, 1)', GAMM: '(2, 0.5)',
  if: '(condição, sim, não)', min: '(a, b)', max: '(a, b)', abs: '(x)', round: '(x)', floor: '(x)', ceil: '(x)', sqrt: '(x)', exp: '(x)', ln: '(x)', log10: '(x)',
};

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

  const commit = () => {
    const v = parseExpression(inp.value);
    if (typeof v === 'string') {
      const err = checkExpression(model, v);
      inp.classList.toggle('invalid', !!err);
      if (err) {
        onError(err);
        return;
      }
    } else inp.classList.remove('invalid');
    onSet(v);
  };
  inp.addEventListener('change', commit);
  fx.addEventListener('click', () => openBuilder(model, inp, () => commit()));
  return wrap;
}

function openBuilder(model: Model, inp: HTMLInputElement, done: () => void): void {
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
  const group = (title: string, items: { ins: string; label: string; help?: string }[]) =>
    items.length
      ? `<details open><summary>${esc(title)}</summary><div class="fx-items">${items
          .map((i) => `<button type="button" data-ins="${esc(i.ins)}" title="${esc(i.help ?? '')}">${esc(i.label)}</button>`)
          .join('')}</div></details>`
      : '';
  const fn = (f: string, arg: string) => ({ ins: `${f}${arg}`, label: f, help: FUNCTION_HELP[f] });
  pop.innerHTML = `
    <div class="fx-head"><strong>Construtor de expressões</strong><button type="button" class="icon-btn small" data-close>✕</button></div>
    <textarea rows="2" spellcheck="false">${esc(inp.value)}</textarea>
    <p class="fx-err small"></p>
    <div class="fx-keys">${['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '.', '(', ')', ','].map((k) => `<button type="button" data-key="${k}">${k}</button>`).join('')}<button type="button" data-bs title="Apagar o último carácter">⌫</button></div>
    <div class="fx-groups">
      ${group('Aleatórias', RANDOM_FUNCS.map((f) => fn(f, ARG_HINT[f] ?? '()')))}
      ${group('Filas', QUEUE_FUNCS.flatMap((f) => queues.slice(0, 1).map((q) => fn(f, `(${q})`))).concat(queues.map((q) => ({ ins: q, label: q, help: 'Fila' }))))}
      ${group('Recursos', RESOURCE_FUNCS.flatMap((f) => resources.slice(0, 1).map((r) => fn(f, `(${r})`))).concat(resources.map((r) => ({ ins: r, label: r, help: 'Recurso' }))))}
      ${group('Valores', [
        { ins: 'TNOW', label: 'TNOW', help: 'Tempo atual da simulação' },
        ...[...known.values].map((n) => ({ ins: n, label: n, help: n in (model.parameters ?? {}) ? 'Parâmetro' : n in (model.variables ?? {}) ? 'Variável global' : 'Atributo da entidade' })),
      ])}
      ${group('Matemática e lógica', [
        ...MATH_FUNCS.map((f) => fn(f, ARG_HINT[f] ?? '()')),
        ...['+', '-', '*', '/', '^', '==', '<>', '<', '<=', '>', '>=', 'and', 'or', 'not'].map((o) => ({ ins: ` ${o} `, label: o })),
      ])}
    </div>
    <p class="muted small">Passe o rato por cima de uma função para ver o que faz. Exemplo: if(NEF(Fila_Caixa) > 5, 1, 0)</p>
    <div class="fx-foot"><button type="button" class="btn" data-close>Cancelar</button><button type="button" class="btn primary" data-ok>Aplicar</button></div>`;
  const ta = pop.querySelector('textarea')!;
  const err = pop.querySelector<HTMLElement>('.fx-err')!;
  const check = () => {
    const v = parseExpression(ta.value);
    const e = typeof v === 'string' ? checkExpression(model, v) : null;
    err.textContent = e ?? '';
    return !e;
  };
  ta.addEventListener('input', check);
  pop.querySelectorAll<HTMLButtonElement>('[data-ins]').forEach((b) =>
    b.addEventListener('click', () => {
      const s = ta.selectionStart ?? ta.value.length;
      const e = ta.selectionEnd ?? s;
      const ins = b.dataset.ins!;
      ta.value = ta.value.slice(0, s) + ins + ta.value.slice(e);
      const open = ins.indexOf('(');
      const pos = open >= 0 ? s + open + 1 : s + ins.length;
      ta.focus();
      ta.setSelectionRange(pos, open >= 0 ? s + ins.length - 1 : pos);
      check();
    }),
  );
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
  check();
}
