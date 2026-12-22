/**
 * Editor de um tipo de objeto: processos (próprios, herdados ou substituídos),
 * passos aninhados, propriedades e estados. Abre numa janela por cima do editor.
 */
import type { EditorStore } from '../../app/editorStore';
import {
  getType,
  isValidId,
  parseScalar,
  formatScalar,
  processOrigin,
  removeProcess,
  removeType,
  renameType,
  setProcess,
  setTypeProperty,
  setTypeState,
  typeDef,
  typeUsage,
} from '../../app/modelOps';
import { SYSTEM_VARS, type CompareOp, type PropertyDef, type PropValue, type ResolvedType, type Step, type ValueExpr } from '../../engine';
import { fieldHelp, type FieldHelpKey } from '../../app/helpTexts';
import { helpTitle } from '../helpPop';
import { esc } from '../util';
import { DIST_FIELDS, DIST_LABELS } from './inspector';

const STEP_LABELS: Record<Step['step'], string> = {
  delay: 'Esperar (delay)',
  seize: 'Ocupar capacidade (seize)',
  release: 'Libertar capacidade (release)',
  transfer: 'Enviar pela ligação de saída (transfer)',
  destroy: 'Destruir entidade (destroy)',
  create: 'Criar entidade (create)',
  repeat: 'Repetir (repeat)',
  assign: 'Atribuir valor (assign)',
  decide: 'Decidir (decide)',
  execute: 'Correr outro processo (execute)',
  tally: 'Registar estatística (tally)',
  route: 'Encaminhar por ramos (route)',
  assignList: 'Fazer atribuições (assignList)',
  record: 'Registar (record)',
  hold: 'Reter (hold)',
  signal: 'Enviar sinal (signal)',
  match: 'Sincronizar (match)',
  batch: 'Juntar em lote (batch)',
  separate: 'Separar (separate)',
};

const NEW_STEP: Record<Step['step'], () => Step> = {
  delay: () => ({ step: 'delay', time: 1 }),
  seize: () => ({ step: 'seize' }),
  release: () => ({ step: 'release' }),
  transfer: () => ({ step: 'transfer' }),
  destroy: () => ({ step: 'destroy' }),
  create: () => ({ step: 'create', steps: [{ step: 'transfer' }] }),
  repeat: () => ({ step: 'repeat', count: 2, steps: [] }),
  assign: () => ({ step: 'assign', entityState: 'Atributo', value: 1 }),
  decide: () => ({ step: 'decide', probability: 0.5, then: [], else: [] }),
  execute: () => ({ step: 'execute', process: 'OnEntered' }),
  tally: () => ({ step: 'tally', name: 'MinhaEstatistica', value: { var: 'entityAge' } }),
  route: () => ({ step: 'route', mode: 'Probabilidade', branches: { prop: 'Ramos' } }),
  assignList: () => ({ step: 'assignList', from: { prop: 'Atribuicoes' } }),
  record: () => ({ step: 'record', name: 'MinhaEstatistica', kind: 'Contagem' }),
  hold: () => ({ step: 'hold', mode: 'Tempo', maxTime: 1 }),
  signal: () => ({ step: 'signal', code: 1 }),
  match: () => ({ step: 'match', inputs: 2 }),
  batch: () => ({ step: 'batch', size: 2 }),
  separate: () => ({ step: 'separate', mode: 'Desfazer' }),
};

const VAR_LABELS: Record<string, string> = {
  now: 'Tempo atual',
  entityAge: 'Idade da entidade',
  queueLength: 'Entidades em fila',
  busy: 'Capacidade ocupada',
  capacity: 'Capacidade total',
};

const PROC_HINTS: Record<string, string> = {
  OnRunStart: 'Corre uma vez no início de cada réplica.',
  OnEntered: 'Corre para cada entidade que chega ao objeto.',
};

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export function openTypeEditor(store: EditorStore, typeName: string, onMessage: (msg: string, isError?: boolean) => void): void {
  let current = typeName;
  let selectedProc: string | null = null;

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `<div class="modal type-editor" role="dialog" aria-modal="true"></div>`;
  const modal = overlay.querySelector<HTMLDivElement>('.modal')!;
  document.body.append(overlay);

  const close = () => {
    unsub();
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('pointerdown', (e) => {
    if (e.target === overlay) close();
  });

  const commit = (fn: Parameters<EditorStore['edit']>[0]) => {
    const err = store.edit(fn);
    if (err) {
      onMessage(err, true);
      render();
    }
    return err;
  };

  function render(): void {
    const m = store.model;
    const def = typeDef(m, current);
    if (!def) return close();
    let t: ResolvedType;
    try {
      t = getType(m, current);
    } catch (e) {
      modal.innerHTML = `<p class="status error">${esc((e as Error).message)}</p>`;
      return;
    }
    const procs = Object.keys(t.processes);
    if (!selectedProc || !(selectedProc in t.processes)) selectedProc = procs.includes('OnEntered') ? 'OnEntered' : procs[0] ?? null;
    const usage = typeUsage(m, current);
    const parentProps = def.extends ? getType(m, def.extends).properties : {};
    const parentStates = def.extends ? getType(m, def.extends).states : {};

    modal.innerHTML = `
      <header class="te-head">
        <div>
          <label class="te-name">${helpTitle('Tipo', fieldHelp('typeName'))} <input id="te-name" value="${esc(current)}"></label>
          <span class="muted small">${def.extends ? `herda de <strong>${esc(def.extends)}</strong>` : 'tipo independente'} ·
            usado por ${usage.objects.length} objeto(s)${usage.children.length ? `, ${usage.children.length} tipo(s) derivado(s)` : ''}</span>
        </div>
        <div class="te-head-actions">
          <button type="button" class="btn danger-outline" id="te-del" ${usage.objects.length || usage.children.length ? 'disabled title="Só pode apagar tipos que não estão a ser usados"' : ''}>Apagar tipo</button>
          <button type="button" class="btn primary" id="te-close">Fechar</button>
        </div>
      </header>
      <div class="te-body">
        <aside class="te-side">
          <h3>${helpTitle('Processos', fieldHelp('typeProcesses'))}</h3>
          <ul class="te-procs">
            ${procs
              .map((p) => {
                const o = processOrigin(m, current, p);
                const badge = o === 'inherited' ? 'herdado' : o === 'overridden' ? 'substituído' : 'próprio';
                return `<li><button type="button" data-proc="${esc(p)}" class="${p === selectedProc ? 'active' : ''}">
                  <span>${esc(p)}</span><span class="badge b-${o}">${badge}</span></button></li>`;
              })
              .join('')}
          </ul>
          <div class="te-add-proc"><input id="te-new-proc" placeholder="Novo processo"><button type="button" class="btn" id="te-add-proc">+</button></div>

          <h3>${helpTitle('Propriedades', fieldHelp('typeProperties'))}</h3>
          <div class="te-props">
            ${Object.entries(t.properties)
              .map(([k, pd]) => {
                const own = !!def.properties && k in def.properties;
                const inherited = k in parentProps;
                return `<div class="te-prop" data-prop="${esc(k)}">
                  <span class="te-prop-name">${esc(k)}</span>
                  <span class="muted small">${esc(kindLabel(pd))} · ${esc(defaultLabel(pd.default))}</span>
                  ${own ? `<button type="button" class="link-btn" data-prop-del="${esc(k)}">${inherited ? 'repor' : 'apagar'}</button>` : '<span class="badge b-inherited">herdada</span>'}
                </div>`;
              })
              .join('') || '<p class="muted small">Sem propriedades.</p>'}
          </div>
          <div class="te-add-row">
            <input id="te-prop-name" placeholder="Nome">
            <select id="te-prop-kind"><option value="number">Número</option><option value="integer">Inteiro</option><option value="distribution">Distribuição</option></select>
            <input id="te-prop-def" placeholder="Valor" value="1">
            <button type="button" class="btn" id="te-add-prop">+</button>
          </div>

          <h3>${helpTitle('Estados', fieldHelp('typeStates'))}</h3>
          <div class="te-props">
            ${Object.entries(t.states)
              .map(([k, v]) => {
                const own = !!def.states && k in def.states;
                return `<div class="te-prop"><span class="te-prop-name">${esc(k)}</span><span class="muted small">inicial ${v}</span>
                  ${own ? `<button type="button" class="link-btn" data-state-del="${esc(k)}">${k in parentStates ? 'repor' : 'apagar'}</button>` : '<span class="badge b-inherited">herdado</span>'}</div>`;
              })
              .join('') || '<p class="muted small">Sem estados.</p>'}
          </div>
          <div class="te-add-row">
            <input id="te-state-name" placeholder="Nome">
            <input id="te-state-init" placeholder="Inicial" value="0">
            <button type="button" class="btn" id="te-add-state">+</button>
          </div>
        </aside>
        <section class="te-main"></section>
      </div>`;

    modal.querySelector('#te-close')!.addEventListener('click', close);
    modal.querySelector('#te-del')!.addEventListener('click', () => {
      if (!commit((mm) => removeType(mm, current))) close();
    });
    modal.querySelector<HTMLInputElement>('#te-name')!.addEventListener('change', (e) => {
      const n = (e.target as HTMLInputElement).value.trim();
      if (!commit((mm) => renameType(mm, current, n))) {
        current = n;
        render();
      }
    });
    modal.querySelectorAll<HTMLButtonElement>('[data-proc]').forEach((b) =>
      b.addEventListener('click', () => {
        selectedProc = b.dataset.proc!;
        render();
      }),
    );
    modal.querySelector('#te-add-proc')!.addEventListener('click', () => {
      const n = modal.querySelector<HTMLInputElement>('#te-new-proc')!.value.trim();
      if (!isValidId(n)) return onMessage('Nome de processo inválido.', true);
      if (n in t.processes) return onMessage(`Já existe o processo ${n}.`, true);
      selectedProc = n;
      commit((mm) => setProcess(mm, current, n, []));
    });
    modal.querySelectorAll<HTMLButtonElement>('[data-prop-del]').forEach((b) =>
      b.addEventListener('click', () => commit((mm) => setTypeProperty(mm, current, b.dataset.propDel!, undefined))),
    );
    modal.querySelectorAll<HTMLButtonElement>('[data-state-del]').forEach((b) =>
      b.addEventListener('click', () => commit((mm) => setTypeState(mm, current, b.dataset.stateDel!, undefined))),
    );
    modal.querySelector('#te-add-prop')!.addEventListener('click', () => {
      const name = modal.querySelector<HTMLInputElement>('#te-prop-name')!.value.trim();
      const kind = modal.querySelector<HTMLSelectElement>('#te-prop-kind')!.value as PropertyDef['kind'];
      const v = parseScalar(modal.querySelector<HTMLInputElement>('#te-prop-def')!.value, m);
      if (v instanceof Error) return onMessage(v.message, true);
      const dflt: ValueExpr = kind === 'distribution' ? { dist: 'exponential', mean: v ?? 1 } : v;
      commit((mm) => setTypeProperty(mm, current, name, { default: dflt, kind }));
    });
    modal.querySelector('#te-add-state')!.addEventListener('click', () => {
      const name = modal.querySelector<HTMLInputElement>('#te-state-name')!.value.trim();
      const init = Number(modal.querySelector<HTMLInputElement>('#te-state-init')!.value.replace(',', '.'));
      if (!Number.isFinite(init)) return onMessage('O valor inicial tem de ser um número.', true);
      commit((mm) => setTypeState(mm, current, name, init));
    });

    renderProcess(t);
  }

  function renderProcess(t: ResolvedType): void {
    const main = modal.querySelector<HTMLElement>('.te-main')!;
    const proc = selectedProc;
    if (!proc) {
      main.innerHTML = '<p class="muted">Este tipo não tem processos. Crie um à esquerda.</p>';
      return;
    }
    const m = store.model;
    const origin = processOrigin(m, current, proc);
    const steps: Step[] = clone(t.processes[proc]);
    const readOnly = origin === 'inherited';
    main.innerHTML = `
      <div class="te-proc-head">
        <div><h2>${esc(proc)}</h2><p class="muted small">${esc(PROC_HINTS[proc] ?? 'Processo chamado por um passo "Correr outro processo".')}</p></div>
        <div>
          ${readOnly ? '<button type="button" class="btn primary" id="te-override">Substituir neste tipo</button>' : ''}
          ${origin === 'overridden' ? '<button type="button" class="btn" id="te-reset">Voltar ao processo herdado</button>' : ''}
          ${origin === 'own' && !PROC_HINTS[proc] ? '<button type="button" class="btn danger-outline" id="te-del-proc">Apagar processo</button>' : ''}
        </div>
      </div>
      ${readOnly ? '<p class="note">Este processo vem do tipo pai. Para o alterar só neste tipo, carregue em "Substituir neste tipo". As alterações ao pai continuam a chegar aos outros processos.</p>' : ''}
      <div class="te-steps"></div>`;
    main.querySelector('#te-override')?.addEventListener('click', () => commit((mm) => setProcess(mm, current, proc, steps)));
    main.querySelector('#te-reset')?.addEventListener('click', () => commit((mm) => removeProcess(mm, current, proc)));
    main.querySelector('#te-del-proc')?.addEventListener('click', () => {
      selectedProc = null;
      commit((mm) => removeProcess(mm, current, proc));
    });

    const save = () => commit((mm) => setProcess(mm, current, proc, steps));
    const ctx: Ctx = { t, readOnly, save, onMessage, model: m };
    main.querySelector('.te-steps')!.append(stepList(steps, ctx));
  }

  const unsub = store.subscribe(render);
  render();
}

interface Ctx {
  t: ResolvedType;
  readOnly: boolean;
  save: () => void;
  onMessage: (msg: string, isError?: boolean) => void;
  model: import('../../engine').Model;
}

function kindLabel(pd: PropertyDef): string {
  return pd.kind === 'distribution' ? 'distribuição' : pd.kind === 'integer' ? 'inteiro' : 'número';
}

function defaultLabel(v: PropValue): string {
  if (v === null) return 'sem valor';
  if (Array.isArray(v)) return `${v.length} itens`;
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  if (typeof v === 'object' && 'dist' in v) return DIST_LABELS[String(v.dist)] ?? String(v.dist);
  return formatScalar(v);
}

/** Lista de passos (recursiva). */
function stepList(steps: Step[], ctx: Ctx): HTMLElement {
  const box = document.createElement('div');
  box.className = 'step-list';
  steps.forEach((_, i) => box.append(stepCard(steps, i, ctx)));
  if (!steps.length) {
    const p = document.createElement('p');
    p.className = 'muted small empty-steps';
    p.textContent = 'Sem passos.';
    box.append(p);
  }
  if (!ctx.readOnly) {
    const add = document.createElement('select');
    add.className = 'add-step';
    add.innerHTML = '<option value="">+ Acrescentar passo…</option>' + Object.entries(STEP_LABELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
    add.addEventListener('change', () => {
      const k = add.value as Step['step'];
      if (!k) return;
      steps.push(NEW_STEP[k]());
      ctx.save();
    });
    box.append(add);
  }
  return box;
}

function stepCard(steps: Step[], i: number, ctx: Ctx): HTMLElement {
  const st = steps[i];
  const card = document.createElement('div');
  card.className = `step-card s-${st.step}`;
  card.innerHTML = `<div class="step-head"><span class="step-num">${i + 1}</span><strong>${esc(STEP_LABELS[st.step] ?? st.step)}</strong>
    ${ctx.readOnly ? '' : `<span class="step-tools">
      <button type="button" class="icon-btn small" data-t="up" title="Subir" ${i === 0 ? 'disabled' : ''}>↑</button>
      <button type="button" class="icon-btn small" data-t="down" title="Descer" ${i === steps.length - 1 ? 'disabled' : ''}>↓</button>
      <button type="button" class="icon-btn small" data-t="del" title="Apagar passo">✕</button></span>`}
  </div>`;
  card.querySelector('[data-t=up]')?.addEventListener('click', () => {
    [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]];
    ctx.save();
  });
  card.querySelector('[data-t=down]')?.addEventListener('click', () => {
    [steps[i + 1], steps[i]] = [steps[i], steps[i + 1]];
    ctx.save();
  });
  card.querySelector('[data-t=del]')?.addEventListener('click', () => {
    steps.splice(i, 1);
    ctx.save();
  });
  if (steps.slice(0, i).some((x) => x.step === 'transfer' || x.step === 'destroy')) {
    card.classList.add('unreachable');
    card.insertAdjacentHTML('beforeend', '<p class="warn small">Este passo nunca corre: a entidade já saiu do objeto num passo anterior (transfer ou destroy).</p>');
  }
  const body = document.createElement('div');
  body.className = 'step-body';
  card.append(body);
  const rec = st as unknown as Record<string, unknown>;
  const field = (label: string, help: FieldHelpKey, el: HTMLElement) => {
    const l = document.createElement('div');
    l.className = 'step-field';
    l.innerHTML = helpTitle(label, fieldHelp(help));
    l.append(el);
    body.append(l);
  };
  const expr = (key: string, label: string, help: FieldHelpKey, optional = false) =>
    field(label, help, exprEditor(rec[key] as ValueExpr | undefined, ctx, (v) => {
      if (v === undefined && optional) delete rec[key];
      else rec[key] = v;
      ctx.save();
    }, optional));
  const nested = (key: string, label: string) => {
    if (!Array.isArray(rec[key])) rec[key] = [];
    const n = document.createElement('div');
    n.className = 'nested';
    n.innerHTML = `<div class="nested-label">${esc(label)}</div>`;
    n.append(stepList(rec[key] as Step[], ctx));
    body.append(n);
  };

  switch (st.step) {
    case 'delay':
      expr('time', 'Tempo', 'stepTime');
      break;
    case 'seize':
    case 'release':
      expr('units', 'Unidades (vazio = 1)', 'stepUnits', true);
      break;
    case 'create':
      nested('steps', 'Passos da nova entidade');
      break;
    case 'repeat':
      expr('count', 'Vezes (vazio = sempre)', 'stepCount', true);
      nested('steps', 'Passos a repetir');
      break;
    case 'assign': {
      const target = document.createElement('select');
      target.innerHTML = '<option value="entity">Atributo da entidade</option><option value="state">Estado do objeto</option>';
      target.value = st.state !== undefined ? 'state' : 'entity';
      target.disabled = ctx.readOnly;
      const name = textInput(st.state ?? st.entityState ?? '', ctx.readOnly);
      target.addEventListener('change', () => {
        const n = st.state ?? st.entityState ?? '';
        delete st.state;
        delete st.entityState;
        if (target.value === 'state') st.state = Object.keys(ctx.t.states)[0] ?? n;
        else st.entityState = n;
        ctx.save();
      });
      name.addEventListener('change', () => {
        const n = name.value.trim();
        if (!isValidId(n)) return ctx.onMessage('Nome inválido.', true);
        if (target.value === 'state') st.state = n;
        else st.entityState = n;
        ctx.save();
      });
      const row = document.createElement('div');
      row.className = 'inline2';
      row.append(target, name);
      field('Destino', 'stepTarget', row);
      expr('value', 'Valor', 'stepValue');
      break;
    }
    case 'decide': {
      const mode = document.createElement('select');
      mode.innerHTML = '<option value="p">Por probabilidade</option><option value="c">Por condição</option>';
      mode.value = st.condition ? 'c' : 'p';
      mode.disabled = ctx.readOnly;
      mode.addEventListener('change', () => {
        if (mode.value === 'c') {
          delete st.probability;
          st.condition = { left: { entityState: 'Atributo' }, op: '>', right: 0 };
        } else {
          delete st.condition;
          st.probability = 0.5;
        }
        ctx.save();
      });
      field('Tipo', 'stepDecideType', mode);
      if (st.condition) {
        const c = st.condition;
        const op = document.createElement('select');
        op.innerHTML = ['<', '<=', '>', '>=', '==', '!='].map((o) => `<option>${o}</option>`).join('');
        op.value = c.op;
        op.disabled = ctx.readOnly;
        op.addEventListener('change', () => {
          c.op = op.value as CompareOp;
          ctx.save();
        });
        field('Se', 'stepLeft', exprEditor(c.left, ctx, (v) => ((c.left = v ?? 0), ctx.save())));
        field('for', 'stepOperator', op);
        field('a', 'stepRight', exprEditor(c.right, ctx, (v) => ((c.right = v ?? 0), ctx.save())));
      } else {
        expr('probability', 'Probabilidade de "sim" (0 a 1)', 'stepProbability');
      }
      nested('then', 'Se sim');
      nested('else', 'Se não');
      break;
    }
    case 'hold':
    case 'signal':
    case 'match':
    case 'batch':
    case 'separate': {
      const info = document.createElement('p');
      info.className = 'muted small';
      const props = JSON.stringify(st).match(/"prop":"([^"]+)"/g)?.map((x) => x.slice(8, -1)) ?? [];
      info.textContent = props.length ? `Usa as propriedades ${props.join(', ')}.` : 'Configurado no próprio passo.';
      body.append(info);
      break;
    }
    case 'route':
    case 'assignList':
    case 'record': {
      const info = document.createElement('p');
      info.className = 'muted small';
      const ref = (r: unknown) => (r && typeof r === 'object' && 'prop' in r ? `propriedade ${(r as { prop: string }).prop}` : String(r));
      info.textContent =
        st.step === 'route'
          ? `Ramos da ${ref(st.branches)}; modo: ${ref(st.mode)}.`
          : st.step === 'assignList'
            ? `Atribuições da ${ref(st.from)}.`
            : `Nome: ${ref(st.name)}; tipo: ${ref(st.kind)}.`;
      body.append(info);
      break;
    }
    case 'execute': {
      if (typeof st.process !== 'string') {
        const info = document.createElement('p');
        info.className = 'muted small';
        info.textContent = `Processo indicado pela propriedade ${st.process.prop}.`;
        body.append(info);
        break;
      }
      const sel = document.createElement('select');
      sel.innerHTML = Object.keys(ctx.t.processes).map((p) => `<option>${esc(p)}</option>`).join('');
      sel.value = st.process;
      sel.disabled = ctx.readOnly;
      sel.addEventListener('change', () => {
        st.process = sel.value;
        ctx.save();
      });
      field('Processo', 'stepProcess', sel);
      break;
    }
    case 'tally': {
      const name = textInput(st.name, ctx.readOnly);
      name.addEventListener('change', () => {
        if (!isValidId(name.value.trim())) return ctx.onMessage('Nome inválido.', true);
        st.name = name.value.trim();
        ctx.save();
      });
      field('Nome nos resultados', 'stepStatName', name);
      expr('value', 'Valor', 'stepValue');
      break;
    }
    default:
      body.remove();
  }
  if (!body.childElementCount) body.remove();
  return card;
}

function textInput(value: string, readOnly: boolean): HTMLInputElement {
  const i = document.createElement('input');
  i.value = value;
  i.disabled = readOnly;
  return i;
}

type ExprKind = 'num' | 'prop' | 'state' | 'entityState' | 'var' | 'dist' | 'json';

function exprKind(v: ValueExpr | undefined): ExprKind {
  if (v === undefined || v === null || typeof v === 'number') return 'num';
  const o = v as Record<string, unknown>;
  if ('param' in o) return 'num';
  if ('prop' in o) return 'prop';
  if ('state' in o) return 'state';
  if ('entityState' in o) return 'entityState';
  if ('var' in o) return 'var';
  if ('dist' in o) return 'dist';
  return 'json';
}

/** Editor de uma expressão: número/parâmetro, propriedade, estado, atributo, variável, distribuição ou JSON. */
function exprEditor(value: ValueExpr | undefined, ctx: Ctx, onChange: (v: ValueExpr | undefined) => void, optional = false): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'expr';
  const kind = document.createElement('select');
  kind.innerHTML = `
    <option value="num">Número ou parâmetro</option>
    <option value="prop">Propriedade</option>
    <option value="state">Estado do objeto</option>
    <option value="entityState">Atributo da entidade</option>
    <option value="var">Variável do sistema</option>
    <option value="dist">Distribuição</option>
    <option value="json">Expressão (JSON)</option>`;
  const k = exprKind(value);
  kind.value = k;
  kind.disabled = ctx.readOnly;
  wrap.append(kind);
  kind.addEventListener('change', () => {
    const props = Object.keys(ctx.t.properties);
    const states = Object.keys(ctx.t.states);
    const nv: Record<ExprKind, ValueExpr> = {
      num: 1,
      prop: { prop: props[0] ?? 'Propriedade' },
      state: { state: states[0] ?? 'Estado' },
      entityState: { entityState: 'Atributo' },
      var: { var: 'now' },
      dist: { dist: 'exponential', mean: 1 },
      json: { op: '+', args: [1, 1] },
    };
    onChange(nv[kind.value as ExprKind]);
  });
  const o = (value ?? {}) as Record<string, unknown>;
  const sel = (options: [string, string][], cur: string, set: (v: string) => void) => {
    const s = document.createElement('select');
    s.innerHTML = options.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
    if (!options.some(([v]) => v === cur)) s.insertAdjacentHTML('afterbegin', `<option value="${esc(cur)}">${esc(cur)} (?)</option>`);
    s.value = cur;
    s.disabled = ctx.readOnly;
    s.addEventListener('change', () => set(s.value));
    wrap.append(s);
  };
  switch (k) {
    case 'num': {
      const i = document.createElement('input');
      i.value = formatScalar(value);
      i.placeholder = optional ? 'vazio' : '';
      i.setAttribute('list', 'r4des-params');
      i.disabled = ctx.readOnly;
      i.addEventListener('change', () => {
        const v = parseScalar(i.value, ctx.model);
        if (v instanceof Error) return ctx.onMessage(v.message, true);
        onChange(v === null && optional ? undefined : v);
      });
      wrap.append(i);
      break;
    }
    case 'prop':
      sel(Object.keys(ctx.t.properties).map((p) => [p, p]), String(o.prop), (v) => onChange({ prop: v }));
      break;
    case 'state':
      sel(Object.keys(ctx.t.states).map((p) => [p, p]), String(o.state), (v) => onChange({ state: v }));
      break;
    case 'var':
      sel(SYSTEM_VARS.map((v) => [v, VAR_LABELS[v] ?? v]), String(o.var), (v) => onChange({ var: v as 'now' }));
      break;
    case 'entityState': {
      const i = textInput(String(o.entityState ?? ''), ctx.readOnly);
      i.addEventListener('change', () => (isValidId(i.value.trim()) ? onChange({ entityState: i.value.trim() }) : ctx.onMessage('Nome inválido.', true)));
      wrap.append(i);
      break;
    }
    case 'dist': {
      const d = String(o.dist);
      sel(Object.entries(DIST_LABELS), d, (v) => onChange({ dist: v as 'exponential', ...defaultsFor(v) }));
      for (const f of DIST_FIELDS[d] ?? []) {
        if (f === 'values' || f === 'probs') continue;
        const i = document.createElement('input');
        i.className = 'dist-field';
        i.title = f;
        i.placeholder = f;
        i.value = formatScalar(o[f]);
        i.setAttribute('list', 'r4des-params');
        i.disabled = ctx.readOnly;
        i.addEventListener('change', () => {
          const v = parseScalar(i.value, ctx.model);
          if (v instanceof Error) return ctx.onMessage(v.message, true);
          onChange({ ...(o as object), [f]: v } as ValueExpr);
        });
        wrap.append(i);
      }
      break;
    }
    case 'json': {
      const i = document.createElement('input');
      i.value = JSON.stringify(value);
      i.className = 'json-input';
      i.disabled = ctx.readOnly;
      i.title = 'Ex.: {"op":"+","args":[{"entityState":"Voltas"},1]}';
      i.addEventListener('change', () => {
        try {
          onChange(JSON.parse(i.value) as ValueExpr);
        } catch {
          ctx.onMessage('JSON inválido.', true);
        }
      });
      wrap.append(i);
      break;
    }
  }
  return wrap;
}

function defaultsFor(d: string): Record<string, ValueExpr> {
  const f = DIST_FIELDS[d] ?? [];
  const r: Record<string, ValueExpr> = {};
  for (const k of f) r[k] = k === 'k' ? 2 : k === 'min' ? 0 : k === 'max' ? 2 : 1;
  if (d === 'triangular') r.mode = 1;
  return r;
}
