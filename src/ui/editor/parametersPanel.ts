/**
 * Parâmetros do modelo: valores que vêm de fora e que as experiências (e mais tarde a
 * geração de cenários) fazem variar. O intervalo a experimentar define-se na Decisão autónoma.
 */
import type { EditorStore } from '../../app/editorStore';
import {
  addData,
  dataUsage,
  formatExpression,
  parameterUsage,
  parseExpression,
  removeData,
  removeParameter,
  renameData,
  renameParameter,
  setData,
  setParameter,
  uniqueDataName,
  uniqueParamName,
  type DataKind,
} from '../../app/modelOps';
import { BASE_LIBRARY, checkExpression, checkInitialValue } from '../../engine';
import type { ParameterDef } from '../../engine';
import { fieldHelp } from '../../app/helpTexts';
import { helpTitle } from '../helpPop';
import { esc } from '../util';
import { exprInput } from './exprInput';
import { nameBase } from '../../app/names';
import { tr } from '../../app/i18n';

const DATA: { kind: DataKind; title: string; help: string; empty: string; add: string; base: string; valueLabel: string }[] = [
  {
    kind: 'resources',
    title: 'Recursos',
    help: 'Capacidade partilhada por vários blocos (Processo, Ocupar, Libertar). A capacidade pode ser um número ou um parâmetro.',
    empty: 'Ainda não há recursos.',
    add: 'Acrescentar recurso',
    base: 'Recurso',
    valueLabel: 'Capacidade',
  },
  {
    kind: 'variables',
    title: 'Variáveis globais',
    help: 'Valores do sistema que os blocos Atribuir podem mudar e as expressões podem ler. O valor inicial pode ser um número ou uma função (ƒx), calculada no início de cada réplica.',
    empty: 'Ainda não há variáveis.',
    add: 'Acrescentar variável',
    base: 'Variavel',
    valueLabel: 'Valor inicial',
  },
  {
    kind: 'attributes',
    title: 'Atributos das entidades',
    help: 'Cada entidade tem o seu valor. O valor inicial pode ser um número ou uma função (ƒx), calculada quando cada entidade é criada; o bloco Atribuir muda-o.',
    empty: 'Ainda não há atributos declarados (o Atribuir também os cria).',
    add: 'Acrescentar atributo',
    base: 'Atributo',
    valueLabel: 'Valor inicial',
  },
];

const FIELD_KEYS = {
  resources: { name: 'resourceName', value: 'resourceCapacity' },
  variables: { name: 'variableName', value: 'variableValue' },
  attributes: { name: 'attributeName', value: 'attributeValue' },
} as const;

export function createParametersPanel(store: EditorStore, onMessage: (msg: string, isError?: boolean) => void): HTMLElement {
  const el = document.createElement('div');
  el.className = 'params-panel';
  let lastKey = '';

  function render(): void {
    const params = store.model.parameters ?? {};
    const key = JSON.stringify([params, store.model.resources, store.model.variables, store.model.attributes, store.model.objects.map((o) => [o.id, o.properties])]);
    if (key === lastKey) return;
    lastKey = key;
    const entries = Object.entries(params);
    el.innerHTML = `
      <h3>${helpTitle('Parâmetros', fieldHelp('parameters'))}</h3>
      <p class="muted small">Escreva o nome de um parâmetro numa propriedade de um objeto para a ligar a ele.</p>
      <div class="param-list">
        ${entries.length === 0 ? '<p class="muted small">Ainda não há parâmetros.</p>' : ''}
        ${entries.map(([name, p]) => card(name, p, parameterUsage(store.model, name))).join('')}
      </div>
      <button type="button" class="btn" id="p-add">Acrescentar parâmetro</button>
      ${DATA.map((d) => dataSection(d)).join('')}`;
    bindData();

    el.querySelector('#p-add')!.addEventListener('click', () => {
      store.edit((m) => setParameter(m, uniqueParamName(m), { default: 1, integer: true }));
    });

    el.querySelectorAll<HTMLElement>('.param-card').forEach((c) => {
      const name = c.dataset.name!;
      const get = (f: string) => c.querySelector<HTMLInputElement>(`[data-f="${f}"]`)!;
      c.querySelectorAll('input').forEach((inp) =>
        inp.addEventListener('change', () => {
          const before = store.model.parameters![name];
          const newName = get('name').value.trim();
          const num = (f: string) => (get(f).value.trim() === '' ? undefined : Number(get(f).value.replace(',', '.')));
          const def: ParameterDef = {
            default: num('default') ?? 0,
            integer: get('integer').checked || undefined,
            description: get('description').value.trim() || undefined,
          };
          let decimal = false;
          const err = store.edit((m) => {
            if (!Number.isFinite(def.default)) return 'Os valores têm de ser números.';
            if (def.integer && !Number.isInteger(def.default)) {
              if (inp.dataset.f === 'integer') return tr('O valor deste parâmetro não é inteiro. Mude primeiro o valor.', 'The value of this parameter is not an integer. Change the value first.');
              if (inp.dataset.f === 'default') {
                def.integer = undefined;
                decimal = true;
              }
            }
            const e = renameParameter(m, name, newName);
            if (e) return e;
            setParameter(m, newName, JSON.parse(JSON.stringify(def)) as ParameterDef);
            // "só valores inteiros" descreve o parâmetro: vale também para o estudo já definido
            const f = m.study?.factors.find((x) => x.param === newName);
            if (f && !!def.integer !== !!before.integer) f.integer = def.integer;
          });
          if (err) {
            onMessage(err, true);
            lastKey = '';
            render();
          } else if (decimal) onMessage(tr(`${newName}: "só valores inteiros" foi desligado, porque o valor tem casas decimais.`, `${newName}: "integer values only" was turned off, because the value has decimals.`));
        }),
      );
      c.querySelector('[data-del]')!.addEventListener('click', () => store.edit((m) => removeParameter(m, name)));
    });
  }

  function dataSection(d: (typeof DATA)[number]): string {
    const rec = (store.model[d.kind] ?? {}) as Record<string, unknown>;
    const entries = Object.entries(rec);
    return `<h3>${helpTitle(d.title, fieldHelp(d.kind))}</h3>
      <p class="muted small">${d.help}</p>
      <div class="data-list" data-kind="${d.kind}">
        ${entries.length === 0 ? `<p class="muted small">${d.empty}</p>` : ''}
        ${entries.length && d.kind === 'resources' ? `<div class="data-head">${helpTitle('Nome', fieldHelp(FIELD_KEYS[d.kind].name))}${helpTitle(d.valueLabel, fieldHelp(FIELD_KEYS[d.kind].value))}</div>` : ''}
        ${entries
          .map(([name, v]) => {
            const val = d.kind === 'resources' ? formatExpression((v as { capacity: unknown }).capacity) : String(v);
            const used = dataUsage(store.model, name);
            const keys = FIELD_KEYS[d.kind];
            const nameInput = `<input data-f="name" value="${esc(name)}" aria-label="Nome">`;
            const del = '<button type="button" class="icon-btn small" data-del title="Apagar">✕</button>';
            const fields =
              d.kind === 'resources'
                ? `${nameInput}<input data-f="value" value="${esc(val)}" aria-label="${d.valueLabel}" title="${d.valueLabel}" inputmode="decimal">${del}`
                : `<div class="field-title">${helpTitle('Nome', fieldHelp(keys.name))}</div>${nameInput}${del}
                   <div class="field-title">${helpTitle(d.valueLabel, fieldHelp(keys.value))}</div><span data-fx></span>`;
            return `<div class="data-row${d.kind === 'resources' ? '' : ' with-fx'}" data-name="${esc(name)}">
              ${fields}
              <span class="muted small data-used">${used.length ? `Usado em: ${used.map(esc).join(', ')}` : 'Não está a ser usado.'}</span>
            </div>`;
          })
          .join('')}
      </div>
      <button type="button" class="btn" data-add="${d.kind}">${d.add}</button>`;
  }

  function bindData(): void {
    el.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((b) =>
      b.addEventListener('click', () => {
        const d = DATA.find((x) => x.kind === b.dataset.add)!;
        store.edit((m) => addData(m, d.kind, uniqueDataName(m, nameBase(d.base)), d.kind === 'resources' ? 1 : 0));
      }),
    );
    el.querySelectorAll<HTMLElement>('.data-list').forEach((list) => {
      const kind = list.dataset.kind as DataKind;
      list.querySelectorAll<HTMLElement>('.data-row').forEach((row) => {
        const name = row.dataset.name!;
        const get = (f: string) => row.querySelector<HTMLInputElement>(`[data-f="${f}"]`)!;
        get('name').addEventListener('change', () => fail(store.edit((m) => renameData(m, kind, name, get('name').value.trim()))));
        if (kind !== 'resources') bindInitialValue(row, kind, name);
        else get('value').addEventListener('change', () =>
          fail(
            store.edit((m) => {
              const v = parseExpression(get('value').value);
              if (v === null) return 'Indique a capacidade.';
              if (typeof v === 'string') {
                const e = checkExpression(m, v);
                if (e) return e;
              } else if (!(v >= 0)) return 'A capacidade tem de ser positiva.';
              setData(m, kind, name, v);
            }),
          ),
        );
        row.querySelector('[data-del]')!.addEventListener('click', () => store.edit((m) => removeData(m, kind, name)));
      });
    });
  }

  /** Valor inicial de uma variável ou atributo: número ou função, com o construtor ƒx. */
  function bindInitialValue(row: HTMLElement, kind: 'variables' | 'attributes', name: string): void {
    const field = exprInput(
      store.model,
      store.model[kind]?.[name],
      (v) => {
        if (typeof v !== 'number' && typeof v !== 'string') return fail('Indique o valor inicial.');
        fail(store.edit((m) => setData(m, kind, name, v)));
      },
      (msg) => onMessage(msg, true),
      {
        title: 'Valor inicial: número ou função, ex.: UNIF(1, 5)',
        check: (src) => checkInitialValue(store.model, BASE_LIBRARY, kind, name, src),
        attributes: kind === 'attributes',
      },
    );
    field.querySelector('input')!.setAttribute('aria-label', 'Valor inicial');
    row.querySelector('[data-fx]')!.replaceWith(field);
  }

  function fail(err: string | null): void {
    if (!err) return;
    onMessage(err, true);
    lastKey = '';
    render();
  }

  function card(name: string, p: ParameterDef, usedBy: string[]): string {
    return `<div class="param-card" data-name="${esc(name)}">
      <div class="field-title">${helpTitle('Nome', fieldHelp('paramName'))}</div>
      <div class="param-row">
        <input data-f="name" value="${esc(name)}" aria-label="Nome" class="param-name">
        <button type="button" class="icon-btn small" data-del title="Apagar parâmetro">✕</button>
      </div>
      <div class="param-grid one">
        <label>${helpTitle('Valor', fieldHelp('paramValue'))}<input data-f="default" value="${p.default}" inputmode="decimal"></label>
      </div>
      <label class="check small"><input type="checkbox" data-f="integer" ${p.integer ? 'checked' : ''}> ${helpTitle('só valores inteiros', fieldHelp('paramInteger'))}</label>
      <div class="field-title">${helpTitle('Descrição', fieldHelp('paramDescription'))}</div>
      <input data-f="description" value="${esc(p.description ?? '')}" aria-label="Descrição" class="param-desc">
      <p class="muted small">${usedBy.length ? `Usado em: ${usedBy.map(esc).join(', ')}` : 'Não está a ser usado.'}</p>
    </div>`;
  }

  store.subscribe(render);
  render();
  return el;
}
