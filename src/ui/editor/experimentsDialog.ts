/**
 * Experiências tradicionais: o utilizador escolhe os parâmetros a variar, escreve os cenários, simula-os
 * todos com as mesmas sementes e analisa-os em sete separadores (Parâmetros, Cenários, Resultados,
 * Gráficos, Comparação, Decisão e AHP). Os resultados ficam guardados no dispositivo, por modelo.
 */
import type { EditorStore } from '../../app/editorStore';
import { locale, tr } from '../../app/i18n';
import { runTradInWorker } from '../../app/runner';
import {
  BASE_ID,
  CUSTOM,
  SAATY_VALUES,
  ahp,
  bestScenario,
  compareScenarios,
  criteriaMatrix,
  decide,
  defaultBetter,
  emptyExperiment,
  experimentConfig,
  judgment,
  listParameters,
  pairKey,
  priorities,
  resolveIndicators,
  rowOf,
  scenarioValue,
  weightSum,
  weightsOk,
  type Criterion,
  type ExpParam,
  type Indicator,
  type Model,
  type ResolvedIndicator,
  type TradExperiment,
  type TradResults,
  type TradScenario,
} from '../../engine';
import { statLabel } from '../statLabels';
import { esc } from '../util';
import { openModal } from './dialogs';

type Tab = 'params' | 'scen' | 'res' | 'charts' | 'cmp' | 'dec' | 'ahp';
const TABS: [Tab, () => string][] = [
  ['params', () => tr('Parâmetros', 'Parameters')],
  ['scen', () => tr('Cenários', 'Scenarios')],
  ['res', () => tr('Resultados', 'Results')],
  ['charts', () => tr('Evoluções gráficas', 'Charts')],
  ['cmp', () => tr('Comparação', 'Comparison')],
  ['dec', () => tr('Decisão', 'Decision')],
  ['ahp', () => 'AHP'],
];

let lastTab: Tab = 'params';

// ---------- formatação ----------

const fmt = (v: number | undefined, d?: number) => {
  if (v === undefined || !Number.isFinite(v)) return '–';
  const a = Math.abs(v);
  const digits = d ?? (a >= 1000 ? 0 : a >= 100 ? 1 : a >= 10 ? 2 : 3);
  return v.toLocaleString(locale(), { maximumFractionDigits: digits });
};
const fmtSigned = (v: number) => (Number.isFinite(v) && v > 0 ? '+' : '') + fmt(v);
const pct = (v: number, d = 1) => (Number.isFinite(v) ? v.toLocaleString(locale(), { maximumFractionDigits: d }) : '–');

const sectionName = (s: string) => (s === 'Sistema' ? tr('Sistema', 'System') : s === CUSTOM ? tr('Indicadores personalizados', 'Custom indicators') : s.replace(/^Fila_/, tr('Fila ', 'Queue ')));

// ---------- resultados guardados ----------

const STORE_KEY = 'r4des.trad.';
const resultKey = (m: Model) => STORE_KEY + (m.name || 'modelo');

/** Assinatura do que influencia os resultados (para avisar quando o modelo mudou). */
function signature(m: Model): string {
  const e = m.experiment ?? emptyExperiment();
  const objs = m.objects.map((o) => ({ ...o, x: 0, y: 0 }));
  const exprs = (e.indicators ?? []).filter((i) => i.kind === 'expression').map((i) => [i.id, i.expression]);
  return JSON.stringify({ ...m, objects: objs, experiment: { p: e.parameters, s: e.scenarios, c: experimentConfig(m), exprs }, study: undefined, layout: undefined });
}

function loadResults(m: Model): { results: TradResults; sig: string } | null {
  try {
    const raw = localStorage.getItem(resultKey(m));
    return raw ? (JSON.parse(raw) as { results: TradResults; sig: string }) : null;
  } catch {
    return null;
  }
}
function saveResults(m: Model, results: TradResults): void {
  try {
    localStorage.setItem(resultKey(m), JSON.stringify({ results, sig: signature(m) }));
  } catch {
    /* sem espaço: os resultados ficam só nesta sessão */
  }
}

// ---------- janela ----------

export function openExperiments(store: EditorStore): void {
  const { box, body, close } = openModal(tr('Experiências', 'Experiments'), 'wide runlg expdlg');
  box.addEventListener('pointerdown', (e) => e.stopPropagation());
  body.innerHTML = `<div class="exp-tabs" role="tablist">${TABS.map(([t, l]) => `<button type="button" role="tab" data-tab="${t}">${l()}</button>`).join('')}</div>
    <div class="exp-body"></div>`;
  const tabsEl = body.querySelector<HTMLElement>('.exp-tabs')!;
  const host = body.querySelector<HTMLElement>('.exp-body')!;

  let saved = loadResults(store.model);
  let results: TradResults | null = saved?.results ?? null;
  let running: { cancel: () => void } | null = null;
  let progressText = '';

  const exp = (): TradExperiment => store.model.experiment ?? emptyExperiment();
  /** Altera a experiência guardada no modelo. `redraw` volta a desenhar o separador. */
  const setExp = (fn: (e: TradExperiment) => TradExperiment, redraw = true) => {
    store.edit((m) => {
      m.experiment = fn(JSON.parse(JSON.stringify(m.experiment ?? emptyExperiment())) as TradExperiment);
    });
    if (redraw) render();
    else updateStale();
  };
  const stale = () => !!results && !!saved && saved.sig !== signature(store.model);
  const updateStale = () => {
    const w = host.querySelector<HTMLElement>('.exp-stale');
    if (w) w.hidden = !stale();
  };

  const params = () => listParameters(store.model);
  const chosenParams = (): ExpParam[] => {
    const all = new Map(params().map((p) => [p.key, p]));
    return exp().parameters.map((k) => all.get(k)).filter((p): p is ExpParam => !!p);
  };
  const paramName = (p: ExpParam) =>
    p.group === 'prop' ? `${p.element} · ${p.label}` : p.group === 'res' ? `${p.element} · ${tr('capacidade', 'capacity')}` : p.group === 'var' ? `${p.element} · ${tr('valor inicial', 'initial value')}` : p.element;

  const indNames = () => new Map((exp().indicators ?? []).map((i) => [i.id, i.name]));
  const label = (key: string) => {
    const i = key.indexOf('.');
    const sec = key.slice(0, i);
    const stat = key.slice(i + 1);
    if (sec === CUSTOM) return indNames().get(stat) ?? stat;
    return `${sectionName(sec)} · ${statLabel(stat)}`;
  };

  let tab: Tab = lastTab;
  const go = (t: Tab) => {
    tab = lastTab = t;
    render();
  };
  tabsEl.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tab]');
    if (b) go(b.dataset.tab as Tab);
  });

  const staleBox = () =>
    `<p class="exp-stale status warn" ${stale() ? '' : 'hidden'}>⚠ ${tr('O modelo ou os cenários mudaram depois da simulação. Simule de novo para atualizar os resultados.', 'The model or the scenarios changed after the simulation. Simulate again to update the results.')}</p>`;
  const needResults = () =>
    `<div class="exp-empty"><p>${tr('Ainda não há resultados. Defina os cenários e simule-os.', 'There are no results yet. Define the scenarios and simulate them.')}</p>
     <button type="button" class="btn primary" data-go="scen">${tr('Ir para Cenários', 'Go to Scenarios')}</button></div>`;

  function render(): void {
    tabsEl.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tab);
      b.setAttribute('aria-selected', String(b.dataset.tab === tab));
      if (b.dataset.tab === tab) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    const y = host.scrollTop;
    const r = { params: renderParams, scen: renderScenarios, res: renderResults, charts: renderCharts, cmp: renderCompare, dec: renderDecision, ahp: renderAhp }[tab];
    r();
    host.querySelectorAll<HTMLElement>('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go as Tab)));
    host.scrollTop = y;
  }

  // ---------- 1. Parâmetros ----------
  function renderParams(): void {
    const all = params();
    const on = new Set(exp().parameters);
    const groups: [ExpParam['group'], string][] = [
      ['param', tr('Parâmetros', 'Parameters')],
      ['res', tr('Recursos', 'Resources')],
      ['var', tr('Variáveis', 'Variables')],
      ['prop', tr('Blocos', 'Blocks')],
    ];
    host.innerHTML = `<p class="muted">${tr(
      'Escolha o que quer fazer variar entre cenários. Cada escolha passa a ser uma coluna no separador Cenários.',
      'Choose what you want to vary between scenarios. Each choice becomes a column in the Scenarios tab.',
    )}</p>
    ${
      all.length === 0
        ? `<p class="muted">${tr('O modelo não tem parâmetros, recursos, variáveis nem propriedades que se possam variar.', 'The model has no parameters, resources, variables or properties that can be varied.')}</p>`
        : groups
            .map(([g, title]) => {
              const items = all.filter((p) => p.group === g);
              if (!items.length) return '';
              return `<section class="exp-section"><h4>${title}</h4>${items
                .map(
                  (p) => `<label class="exp-check"><input type="checkbox" data-p="${esc(p.key)}" ${on.has(p.key) ? 'checked' : ''}>
                    <span>${esc(paramName(p))}</span><span class="muted small">${esc(String(p.value))}</span></label>`,
                )
                .join('')}</section>`;
            })
            .join('')
    }
    <div class="row-btns"><button type="button" class="btn primary" data-go="scen">${tr('Seguinte: cenários', 'Next: scenarios')} →</button></div>`;
    host.querySelectorAll<HTMLInputElement>('[data-p]').forEach((c) =>
      c.addEventListener('change', () =>
        setExp((e) => {
          const k = c.dataset.p!;
          const order = all.map((p) => p.key);
          const set = new Set(e.parameters);
          if (c.checked) set.add(k);
          else set.delete(k);
          return { ...e, parameters: order.filter((x) => set.has(x)) };
        }),
      ),
    );
  }

  // ---------- 2. Cenários ----------
  function renderScenarios(): void {
    const e = exp();
    const ps = chosenParams();
    const cfg = experimentConfig(store.model);
    const n = e.scenarios.length;
    host.innerHTML = `<p class="muted">${tr(
      'Cada linha é um cenário. A Base usa os valores do modelo; nos outros, escreva os valores a testar (um número, o nome de um parâmetro ou uma expressão). Todos os cenários usam as mesmas sementes, para que as diferenças venham dos parâmetros e não do acaso.',
      'Each row is a scenario. Base uses the model values; in the others, type the values to test (a number, a parameter name or an expression). All scenarios use the same seeds, so that differences come from the parameters and not from chance.',
    )}</p>
    ${ps.length === 0 ? `<p class="status warn">${tr('Ainda não escolheu parâmetros: os cenários serão iguais à Base.', 'No parameters chosen yet: the scenarios will be equal to Base.')} <button type="button" class="link-btn" data-go="params">${tr('Escolher parâmetros', 'Choose parameters')}</button></p>` : ''}
    <div class="table-scroll"><table class="exp-table">
      <thead><tr><th>${tr('Cenário', 'Scenario')}</th>${ps.map((p) => `<th>${esc(paramName(p))}</th>`).join('')}<th></th></tr></thead>
      <tbody>${e.scenarios
        .map((sc, i) => {
          const base = sc.id === BASE_ID;
          return `<tr data-i="${i}" class="${base ? 'base' : ''}">
            <td><input class="sc-name" value="${esc(sc.name)}" aria-label="${tr('Nome do cenário', 'Scenario name')}"></td>
            ${ps
              .map((p) => {
                const v = scenarioValue(sc, p);
                return base
                  ? `<td><input value="${esc(String(v))}" disabled title="${tr('Valor do modelo', 'Model value')}"></td>`
                  : `<td><input class="sc-val" data-k="${esc(p.key)}" inputmode="${p.kind === 'expression' ? 'text' : 'decimal'}" value="${esc(String(sc.values[p.key] ?? ''))}" placeholder="${esc(String(p.value))}"></td>`;
              })
              .join('')}
            <td class="sc-acts">
              <button type="button" class="icon-btn small" data-a="dup" title="${tr('Duplicar', 'Duplicate')}">⧉</button>
              ${base ? '' : `<button type="button" class="icon-btn small" data-a="up" title="${tr('Subir', 'Move up')}" ${i <= 1 ? 'disabled' : ''}>↑</button>
              <button type="button" class="icon-btn small" data-a="down" title="${tr('Descer', 'Move down')}" ${i >= n - 1 ? 'disabled' : ''}>↓</button>
              <button type="button" class="icon-btn small" data-a="del" title="${tr('Apagar', 'Delete')}">✕</button>`}
            </td></tr>`;
        })
        .join('')}</tbody></table></div>
    <div class="row-btns"><button type="button" class="btn" data-a="add">+ ${tr('Cenário', 'Scenario')}</button></div>
    <h4>${tr('Simulação', 'Simulation')}</h4>
    <form class="run-form exp-run">
      <label class="field-inline"><span>${tr('Réplicas', 'Replications')}</span><input name="replications" type="number" min="2" max="1000" step="1" value="${cfg.replications}"></label>
      <label class="field-inline"><span>${tr('Duração de cada réplica', 'Replication length')}</span><input name="length" type="number" min="1" step="any" value="${cfg.length}"></label>
      <label class="field-inline"><span>${tr('Aquecimento', 'Warm-up')}</span><input name="warmup" type="number" min="0" step="any" value="${cfg.warmup}"></label>
      <label class="field-inline"><span>${tr('Semente', 'Seed')}</span><input name="seed" type="number" step="1" value="${cfg.seed}"></label>
      <label class="field-inline"><span>${tr('Confiança', 'Confidence')}</span><select name="confidence">${[0.9, 0.95, 0.99].map((c) => `<option value="${c}" ${c === cfg.confidence ? 'selected' : ''}>${c * 100}%</option>`).join('')}</select></label>
    </form>
    <div class="row-btns">
      <button type="button" class="btn primary" data-a="run" ${running ? 'hidden' : ''}>▶ ${tr('Simular cenários', 'Simulate scenarios')}</button>
      <button type="button" class="btn" data-a="stop" ${running ? '' : 'hidden'}>■ ${tr('Parar', 'Stop')}</button>
    </div>
    <p class="status exp-status" aria-live="polite">${esc(progressText)}</p>`;

    const scList = (): TradScenario[] => exp().scenarios;
    host.querySelectorAll<HTMLTableRowElement>('tbody tr').forEach((tr_) => {
      const i = Number(tr_.dataset.i);
      tr_.querySelector<HTMLInputElement>('.sc-name')!.addEventListener('change', (ev) => {
        const v = (ev.target as HTMLInputElement).value.trim() || `${tr('Cenário', 'Scenario')} ${i}`;
        setExp((x) => ({ ...x, scenarios: x.scenarios.map((s, k) => (k === i ? { ...s, name: v } : s)) }), false);
      });
      tr_.querySelectorAll<HTMLInputElement>('.sc-val').forEach((inp) =>
        inp.addEventListener('change', () => {
          const raw = inp.value.trim();
          const num = Number(raw.replace(',', '.'));
          const v = raw === '' ? undefined : Number.isFinite(num) ? num : raw;
          setExp(
            (x) => ({
              ...x,
              scenarios: x.scenarios.map((s, k) => {
                if (k !== i) return s;
                const values = { ...s.values };
                if (v === undefined) delete values[inp.dataset.k!];
                else values[inp.dataset.k!] = v;
                return { ...s, values };
              }),
            }),
            false,
          );
        }),
      );
      tr_.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((b) =>
        b.addEventListener('click', () => {
          const a = b.dataset.a;
          setExp((x) => {
            const s = [...x.scenarios];
            if (a === 'dup') {
              const src = s[i];
              const values = src.id === BASE_ID ? Object.fromEntries(chosenParams().map((p) => [p.key, p.value])) : { ...src.values };
              s.splice(i + 1, 0, { id: newId(s), name: `${src.name} (${tr('cópia', 'copy')})`, values });
            } else if (a === 'up' && i > 1) [s[i - 1], s[i]] = [s[i], s[i - 1]];
            else if (a === 'down' && i < s.length - 1) [s[i + 1], s[i]] = [s[i], s[i + 1]];
            else if (a === 'del') s.splice(i, 1);
            return { ...x, scenarios: s };
          });
        }),
      );
    });
    host.querySelector<HTMLButtonElement>('[data-a=add]')!.addEventListener('click', () =>
      setExp((x) => {
        const s = scList();
        const last = s[s.length - 1];
        const values = last.id === BASE_ID ? Object.fromEntries(chosenParams().map((p) => [p.key, p.value])) : { ...last.values };
        return { ...x, scenarios: [...x.scenarios, { id: newId(s), name: `${tr('Cenário', 'Scenario')} ${s.length}`, values }] };
      }),
    );
    const form = host.querySelector<HTMLFormElement>('.exp-run')!;
    form.addEventListener('change', () => {
      const f = new FormData(form);
      const num = (k: string, d: number) => {
        const v = Number(f.get(k));
        return Number.isFinite(v) ? v : d;
      };
      setExp(
        (x) => ({
          ...x,
          replications: Math.max(2, Math.round(num('replications', cfg.replications))),
          length: Math.max(1e-9, num('length', cfg.length)),
          warmup: Math.max(0, num('warmup', cfg.warmup)),
          seed: Math.round(num('seed', cfg.seed)),
          confidence: num('confidence', cfg.confidence),
        }),
        false,
      );
    });
    form.addEventListener('submit', (ev) => ev.preventDefault());
    host.querySelector<HTMLButtonElement>('[data-a=run]')!.addEventListener('click', simulate);
    host.querySelector<HTMLButtonElement>('[data-a=stop]')!.addEventListener('click', () => running?.cancel());
  }

  const newId = (s: TradScenario[]) => {
    let k = s.length;
    while (s.some((x) => x.id === `s${k}`)) k++;
    return `s${k}`;
  };

  function setStatus(text: string, cls = ''): void {
    progressText = text;
    const el = host.querySelector<HTMLElement>('.exp-status');
    if (el) {
      el.textContent = text;
      el.className = `status exp-status ${cls}`;
    }
  }

  async function simulate(): Promise<void> {
    if (running) return;
    const model = JSON.parse(JSON.stringify(store.model)) as Model;
    model.experiment = exp();
    const job = runTradInWorker(model, (done, total) => {
      const cfg = experimentConfig(model);
      const sc = Math.ceil(done / cfg.replications);
      const rep = done - (sc - 1) * cfg.replications;
      setStatus(tr(`A simular cenário ${sc} de ${model.experiment!.scenarios.length}, réplica ${rep} de ${cfg.replications}…`, `Simulating scenario ${sc} of ${model.experiment!.scenarios.length}, replication ${rep} of ${cfg.replications}…`));
      void total;
    });
    running = job;
    setStatus(tr('A preparar…', 'Preparing…'));
    render();
    try {
      results = await job.promise;
      saveResults(model, results);
      saved = { results, sig: signature(model) };
      progressText = tr(`Concluído em ${(results.elapsedMs / 1000).toFixed(1)} s.`, `Done in ${(results.elapsedMs / 1000).toFixed(1)} s.`);
      running = null;
      go('res');
    } catch (err) {
      running = null;
      progressText = err instanceof Error ? err.message : String(err);
      render();
      setStatus(progressText, 'error');
    }
  }

  // ---------- 3. Resultados ----------
  function renderResults(): void {
    if (!results) {
      host.innerHTML = needResults();
      return;
    }
    const R = results;
    const rows = R.scenarios[0]?.rows ?? [];
    const sections = [...new Set(rows.map((r) => r.section))];
    host.innerHTML = `${staleBox()}<p class="muted">${tr(
      `Média ± semiamplitude do intervalo de confiança a ${R.confidence * 100}% (${R.replications} réplicas por cenário).`,
      `Mean ± half-width of the ${R.confidence * 100}% confidence interval (${R.replications} replications per scenario).`,
    )}</p>
    ${sections
      .map(
        (sec) => `<section class="exp-section"><h4>${esc(sectionName(sec))}</h4><div class="table-scroll"><table class="results exp-res">
        <thead><tr><th class="sticky">${tr('Indicador', 'Indicator')}</th>${R.scenarios.map((s) => `<th class="num">${esc(s.name)}</th>`).join('')}</tr></thead>
        <tbody>${rows
          .filter((r) => r.section === sec)
          .map(
            (r) => `<tr><td class="sticky">${esc(sec === CUSTOM ? label(r.key) : statLabel(r.stat))}</td>${R.scenarios
              .map((s) => {
                const x = rowOf(s, r.key)?.summary;
                return `<td class="num">${fmt(x?.mean)}${x && Number.isFinite(x.halfWidth) ? ` <span class="muted">± ${fmt(x.halfWidth)}</span>` : ''}</td>`;
              })
              .join('')}</tr>`,
          )
          .join('')}</tbody></table></div></section>`,
      )
      .join('')}
    <div class="row-btns"><button type="button" class="btn small-btn" data-a="csv">${tr('Exportar réplicas (CSV)', 'Export replications (CSV)')}</button></div>`;
    host.querySelector('[data-a=csv]')!.addEventListener('click', () => {
      const lines = [['scenario', 'indicator', ...Array.from({ length: R.replications }, (_, i) => `rep${i + 1}`)].join(';')];
      for (const s of R.scenarios) for (const r of s.rows) lines.push([s.name, r.key, ...r.perReplication.map((v) => String(v).replace('.', ','))].join(';'));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
      a.download = `${store.model.name || 'modelo'} - experiencias.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  }

  // ---------- indicadores (gráficos e comparação) ----------
  const indicators = (): ResolvedIndicator[] => resolveIndicators(store.model, results, label);
  const materialize = (e: TradExperiment): Indicator[] =>
    e.indicators ?? indicators().map(({ id, name, kind, rowKey, better }) => ({ id, name, kind, rowKey, better }));
  const setBetter = (id: string, better: Indicator['better']) =>
    setExp((e) => ({ ...e, indicators: materialize(e).map((x) => (x.id === id ? { ...x, better } : x)) }));

  function indicatorEditor(): string {
    const rows = results?.scenarios[0]?.rows.filter((r) => r.section !== CUSTOM) ?? [];
    const inds = indicators();
    const used = new Set(inds.map((i) => i.key));
    return `<details class="exp-inds"><summary>${tr('Indicadores', 'Indicators')} (${inds.length})</summary>
      <ul class="exp-ind-list">${inds
        .map(
          (i) => `<li><span>${esc(i.name)}${i.kind === 'expression' ? ` <code>${esc(i.expression ?? '')}</code>` : ''}</span>
          <select data-better="${esc(i.id)}" aria-label="${tr('Sentido do melhor', 'Better direction')}">${betterOptions(i.better)}</select>
          <button type="button" class="icon-btn small" data-rm="${esc(i.id)}" title="${tr('Retirar', 'Remove')}">✕</button></li>`,
        )
        .join('')}</ul>
      <div class="exp-add">
        <select data-add-row><option value="">${tr('+ Indicador do relatório…', '+ Report indicator…')}</option>${rows
          .filter((r) => !used.has(r.key))
          .map((r) => `<option value="${esc(r.key)}">${esc(label(r.key))}</option>`)
          .join('')}</select>
      </div>
      <div class="exp-add"><input data-expr-name placeholder="${tr('Nome', 'Name')}"><input data-expr placeholder="${tr('Expressão (ex.: NRO(Caixa) * 10)', 'Expression (e.g. NRO(Teller) * 10)')}">
        <button type="button" class="btn small-btn" data-add-expr>${tr('Acrescentar', 'Add')}</button></div>
      <p class="muted small">${tr('Os indicadores por expressão são calculados no fim de cada réplica e precisam de nova simulação.', 'Expression indicators are computed at the end of each replication and need a new simulation.')}</p>
      <button type="button" class="link-btn" data-reset-inds>${tr('Repor os indicadores principais', 'Reset to the main indicators')}</button>
    </details>`;
  }
  function wireIndicatorEditor(): void {
    host.querySelectorAll<HTMLSelectElement>('[data-better]').forEach((s) => s.addEventListener('change', () => setBetter(s.dataset.better!, s.value as Indicator['better'])));
    host.querySelectorAll<HTMLButtonElement>('[data-rm]').forEach((b) =>
      b.addEventListener('click', () => setExp((e) => ({ ...e, indicators: materialize(e).filter((x) => x.id !== b.dataset.rm) }))),
    );
    host.querySelector<HTMLSelectElement>('[data-add-row]')?.addEventListener('change', (ev) => {
      const key = (ev.target as HTMLSelectElement).value;
      if (!key) return;
      setExp((e) => ({ ...e, indicators: [...materialize(e), { id: key, name: label(key), kind: 'report', rowKey: key, better: defaultBetter(key) }] }));
    });
    host.querySelector<HTMLButtonElement>('[data-add-expr]')?.addEventListener('click', () => {
      const expr = host.querySelector<HTMLInputElement>('[data-expr]')!.value.trim();
      if (!expr) return;
      const name = host.querySelector<HTMLInputElement>('[data-expr-name]')!.value.trim() || expr;
      setExp((e) => {
        const list = materialize(e);
        let k = 1;
        while (list.some((x) => x.id === `x${k}`)) k++;
        return { ...e, indicators: [...list, { id: `x${k}`, name, kind: 'expression', expression: expr, better: 'none' }] };
      });
    });
    host.querySelector('[data-reset-inds]')?.addEventListener('click', () =>
      setExp((e) => {
        const n = { ...e };
        delete n.indicators;
        return n;
      }),
    );
    const det = host.querySelector<HTMLDetailsElement>('.exp-inds');
    if (det) {
      det.open = indsOpen;
      det.addEventListener('toggle', () => (indsOpen = det.open));
    }
  }
  let indsOpen = false;

  const betterOptions = (b: string, withNone = true) =>
    `<option value="lower" ${b === 'lower' ? 'selected' : ''}>${tr('menos é melhor', 'lower is better')}</option>
     <option value="higher" ${b === 'higher' ? 'selected' : ''}>${tr('mais é melhor', 'higher is better')}</option>
     ${withNone ? `<option value="none" ${b === 'none' ? 'selected' : ''}>${tr('sem sentido de melhor', 'no better direction')}</option>` : ''}`;

  const refScenario = () => {
    const id = exp().referenceId;
    return results!.scenarios.find((s) => s.scenarioId === id) ?? results!.scenarios[0];
  };

  // ---------- 4. Evoluções gráficas ----------
  function renderCharts(): void {
    if (!results) {
      host.innerHTML = needResults();
      return;
    }
    const R = results;
    const ref = refScenario();
    const inds = indicators();
    host.innerHTML = `${staleBox()}<p class="muted">${tr(
      `Média de cada cenário com o intervalo de confiança a ${R.confidence * 100}%. A linha tracejada é o cenário de referência (${ref.name}).`,
      `Mean of each scenario with the ${R.confidence * 100}% confidence interval. The dashed line is the reference scenario (${ref.name}).`,
    )}</p>${indicatorEditor()}
    <div class="exp-charts">${inds
      .map((ind) => {
        const best = bestScenario(
          R.scenarios.map((s) => ({ scenarioId: s.scenarioId, values: rowOf(s, ind.key)?.perReplication ?? [] })),
          R.confidence,
          ind.better,
        );
        return `<figure class="exp-chart"><figcaption><strong>${esc(ind.name)}</strong> <span class="muted small">${ind.better === 'lower' ? tr('menos é melhor', 'lower is better') : ind.better === 'higher' ? tr('mais é melhor', 'higher is better') : ''}</span></figcaption>${barChart(R, ind.key, ref.scenarioId, best?.bestId, best?.tied ?? [])}</figure>`;
      })
      .join('')}</div>`;
    wireIndicatorEditor();
  }

  function barChart(R: TradResults, key: string, refId: string, bestId: string | undefined, tied: string[]): string {
    const data = R.scenarios.map((s) => ({ id: s.scenarioId, name: s.name, m: rowOf(s, key)?.summary.mean ?? NaN, h: rowOf(s, key)?.summary.halfWidth ?? NaN }));
    const ok = data.filter((d) => Number.isFinite(d.m));
    if (!ok.length) return `<p class="muted small">${tr('Sem dados (simule de novo).', 'No data (simulate again).')}</p>`;
    const hi = Math.max(0, ...ok.map((d) => d.m + (Number.isFinite(d.h) ? d.h : 0)));
    const lo = Math.min(0, ...ok.map((d) => d.m - (Number.isFinite(d.h) ? d.h : 0)));
    const span = hi - lo || 1;
    const W = Math.max(280, data.length * 64 + 50);
    const H = 200;
    const top = 14;
    const bottom = 40;
    const left = 46;
    const ph = H - top - bottom;
    const y = (v: number) => top + ((hi - v) / span) * ph;
    const bw = Math.min(36, ((W - left - 10) / data.length) * 0.55);
    const step = (W - left - 10) / data.length;
    const ticks = [lo, lo + span / 2, hi];
    const refM = data.find((d) => d.id === refId)?.m ?? NaN;
    return `<svg class="bars" viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px" role="img">
      ${ticks.map((t) => `<line x1="${left}" x2="${W - 6}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${left - 5}" y="${y(t) + 4}" class="tick" text-anchor="end">${fmt(t)}</text>`).join('')}
      <line x1="${left}" x2="${W - 6}" y1="${y(0)}" y2="${y(0)}" class="axis"/>
      ${data
        .map((d, i) => {
          const cx = left + step * (i + 0.5);
          if (!Number.isFinite(d.m)) return `<text x="${cx}" y="${H - bottom + 14}" class="xl" text-anchor="middle">${esc(short(d.name))}</text>`;
          const y0 = y(Math.max(0, d.m));
          const h = Math.max(1, Math.abs(y(d.m) - y(0)));
          const cls = d.id === bestId ? 'bar best' : tied.includes(d.id) ? 'bar tie' : 'bar';
          const tip = `${d.name}: ${fmt(d.m)}${Number.isFinite(d.h) ? ` ± ${fmt(d.h)}` : ''}`;
          const wh = Number.isFinite(d.h)
            ? `<line x1="${cx}" x2="${cx}" y1="${y(d.m + d.h)}" y2="${y(d.m - d.h)}" class="whisker"/><line x1="${cx - 6}" x2="${cx + 6}" y1="${y(d.m + d.h)}" y2="${y(d.m + d.h)}" class="whisker"/><line x1="${cx - 6}" x2="${cx + 6}" y1="${y(d.m - d.h)}" y2="${y(d.m - d.h)}" class="whisker"/>`
            : '';
          return `<g><title>${esc(tip)}</title><rect x="${cx - bw / 2}" y="${y0}" width="${bw}" height="${h}" rx="3" class="${cls}"/>${wh}
            <rect x="${cx - step / 2}" y="${top}" width="${step}" height="${ph}" fill="transparent"/>
            <text x="${cx}" y="${H - bottom + 14}" class="xl" text-anchor="middle">${esc(short(d.name))}</text>
            <text x="${cx}" y="${H - bottom + 28}" class="xv" text-anchor="middle">${fmt(d.m)}</text></g>`;
        })
        .join('')}
      ${Number.isFinite(refM) ? `<line x1="${left}" x2="${W - 6}" y1="${y(refM)}" y2="${y(refM)}" class="refline"/>` : ''}
    </svg>`;
  }
  const short = (s: string) => (s.length > 12 ? `${s.slice(0, 11)}…` : s);

  // ---------- 5. Comparação ----------
  function renderCompare(): void {
    if (!results) {
      host.innerHTML = needResults();
      return;
    }
    const R = results;
    const n = R.scenarios.length;
    if (n < 2) {
      host.innerHTML = `${staleBox()}<p class="muted">${tr('Precisa de pelo menos dois cenários para comparar.', 'You need at least two scenarios to compare.')}</p>`;
      return;
    }
    const conf = R.confidence;
    const perConf = 1 - (1 - conf) / Math.max(1, n - 1);
    const ref = refScenario();
    const nameOf = (id: string) => R.scenarios.find((s) => s.scenarioId === id)?.name ?? id;
    const fmtP = (p: number) => `${(p * 100).toLocaleString(locale(), { maximumFractionDigits: 2 })}%`;
    const analysed = indicators().map((ind) => {
      const series = R.scenarios.map((s) => ({ scenarioId: s.scenarioId, values: rowOf(s, ind.key)?.perReplication ?? [] }));
      const refRow = rowOf(ref, ind.key);
      const vsRef = refRow ? compareScenarios(refRow.perReplication, series.filter((x) => x.scenarioId !== ref.scenarioId), conf, ind.better) : [];
      return { ind, refRow, vsRef, best: bestScenario(series, conf, ind.better) };
    });
    host.innerHTML = `${staleBox()}
    <section class="exp-section best-summary"><h4>${tr('Melhor cenário por indicador', 'Best scenario per indicator')}</h4><ul>${analysed
      .map(({ ind, best }) => {
        const txt = !best
          ? `<span class="muted">${tr('sem sentido de melhor', 'no better direction')}</span>`
          : best.tied.length === 0
            ? `<span class="best-win">★ <strong>${esc(nameOf(best.bestId))}</strong> ${tr('é o melhor cenário', 'is the best scenario')}</span>`
            : `<span class="best-tie">≈ <strong>${esc(nameOf(best.bestId))}</strong> ${tr('tem a melhor média, mas não se distingue de', 'has the best mean, but is not distinguishable from')} ${esc(best.tied.map(nameOf).join(', '))}</span>`;
        return `<li><span class="best-ind">${esc(ind.name)}:</span> ${txt}</li>`;
      })
      .join('')}</ul></section>
    <p class="muted">${tr(
      `Todos os cenários usaram as mesmas sementes em cada réplica (números aleatórios comuns). O melhor cenário é o de melhor média; depois compara-se com cada um dos outros, réplica a réplica (t de Student emparelhado${n > 2 ? `, ${fmtP(perConf)} de confiança em cada comparação pela correção de Bonferroni, ${fmtP(conf)} no conjunto` : `, ${fmtP(conf)} de confiança`}). Se a diferença não é significativa, os cenários ficam empatados.`,
      `All scenarios used the same seeds in each replication (common random numbers). The best scenario is the one with the best mean; it is then compared with each of the others, replication by replication (paired Student's t${n > 2 ? `, ${fmtP(perConf)} confidence in each comparison by the Bonferroni correction, ${fmtP(conf)} overall` : `, ${fmtP(conf)} confidence`}). If the difference is not significant, the scenarios are tied.`,
    )}</p>
    <label class="field-inline compare-ref"><span>${tr('Diferenças em relação a', 'Differences relative to')}</span>
      <select data-ref>${R.scenarios.map((s) => `<option value="${esc(s.scenarioId)}" ${s === ref ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
    ${analysed
      .map(({ ind, refRow, vsRef, best }) => {
        const verdict = (id: string) => {
          if (best) {
            if (id === best.bestId) return `<span class="verdict good">★ ${best.tied.length ? tr('Melhor média', 'Best mean') : tr('Melhor', 'Best')}</span>`;
            const c = best.vsBest.find((x) => x.scenarioId === id);
            if (!c || c.verdict === 'na') return '<span class="verdict">–</span>';
            return c.verdict === 'equal' ? `<span class="verdict">${tr('≈ Empatado', '≈ Tied')}</span>` : `<span class="verdict bad">${tr('▼ Pior', '▼ Worse')}</span>`;
          }
          if (id === ref.scenarioId) return '<span class="verdict">ref.</span>';
          const c = vsRef.find((x) => x.scenarioId === id);
          return c?.verdict === 'different' ? `<span class="verdict diff">${tr('≠ Diferente', '≠ Different')}</span>` : `<span class="verdict">${tr('= Sem diferença', '= No difference')}</span>`;
        };
        return `<section class="exp-section"><h4 class="compare-title"><span>${esc(ind.name)}</span>
          <select data-better="${esc(ind.id)}" aria-label="${tr('Sentido do melhor', 'Better direction')}">${betterOptions(ind.better)}</select></h4>
          ${
            !refRow
              ? `<p class="muted">${tr('Sem dados (simule de novo).', 'No data (simulate again).')}</p>`
              : `<div class="table-scroll"><table class="results exp-cmp"><thead><tr>
              <th class="sticky">${tr('Cenário', 'Scenario')}</th><th>${tr('Classificação', 'Ranking')}</th><th class="num">${tr('Média', 'Mean')}</th>
              <th class="num">${tr('Dif. vs', 'Diff. vs')} ${esc(ref.name)}</th><th class="num">%</th><th class="num">${tr('IC da diferença', 'CI of the difference')}</th></tr></thead>
              <tbody>${R.scenarios
                .map((s) => {
                  const c = vsRef.find((x) => x.scenarioId === s.scenarioId);
                  const isRef = s === ref;
                  return `<tr class="${best?.bestId === s.scenarioId ? 'best' : isRef ? 'base' : ''}">
                  <td class="sticky">${esc(s.name)}${isRef ? ' (ref.)' : ''}</td><td>${verdict(s.scenarioId)}</td>
                  <td class="num">${fmt(rowOf(s, ind.key)?.summary.mean)}</td>
                  <td class="num">${isRef || !c ? '' : fmtSigned(c.mean)}</td>
                  <td class="num">${isRef || !c ? '' : Number.isFinite(c.percent) ? `${c.percent > 0 ? '+' : ''}${pct(c.percent)} %` : '–'}</td>
                  <td class="num">${isRef || !c ? '' : Number.isFinite(c.halfWidth) ? `[${fmt(c.mean - c.halfWidth)}; ${fmt(c.mean + c.halfWidth)}]${c.significant ? ' *' : ''}` : '–'}</td></tr>`;
                })
                .join('')}</tbody></table></div>`
          }</section>`;
      })
      .join('')}
    <p class="muted small">${tr(`* diferença significativa em relação a ${esc(ref.name)}.`, `* significant difference relative to ${esc(ref.name)}.`)}</p>`;
    host.querySelector<HTMLSelectElement>('[data-ref]')!.addEventListener('change', (e) => setExp((x) => ({ ...x, referenceId: (e.target as HTMLSelectElement).value })));
    host.querySelectorAll<HTMLSelectElement>('[data-better]').forEach((s) => s.addEventListener('change', () => setBetter(s.dataset.better!, s.value as Indicator['better'])));
  }

  // ---------- 6. Decisão ----------
  let showMethod = false;
  const methodLink = () =>
    `<button type="button" class="link-btn" data-method>${showMethod ? tr('Esconder o método', 'Hide the method') : tr('Como é calculado?', 'How is it calculated?')}</button>`;
  const wireMethod = () => host.querySelector('[data-method]')?.addEventListener('click', () => ((showMethod = !showMethod), render()));

  function rankingTable(rows: { name: string; rank: number; value: number; firstShare: number; parts: number[] }[], crit: Criterion[], valueLabel: string, asPct: boolean): string {
    return `<div class="table-scroll"><table class="results exp-rank"><thead><tr><th>#</th><th class="sticky">${tr('Cenário', 'Scenario')}</th>
      <th class="num">${valueLabel}</th><th class="num">${tr('1.º lugar em', '1st place in')}</th>${crit.map((c) => `<th class="num">${esc(label(c.key))}</th>`).join('')}</tr></thead>
      <tbody>${rows
        .map(
          (r) => `<tr class="${r.rank === 1 ? 'best' : ''}"><td>${r.rank}</td><td class="sticky">${esc(r.name)}</td>
          <td class="num"><strong>${asPct ? `${pct(r.value * 100)}%` : pct(r.value)}</strong></td><td class="num">${pct(r.firstShare, 0)}%</td>
          ${r.parts.map((p) => `<td class="num">${asPct ? `${pct(p * 100)}%` : pct(p)}</td>`).join('')}</tr>`,
        )
        .join('')}</tbody></table></div>`;
  }

  function renderDecision(): void {
    if (!results) {
      host.innerHTML = needResults();
      return;
    }
    const R = results;
    const criteria = exp().criteria ?? [];
    const rows = R.scenarios[0]?.rows ?? [];
    const rowKeys = new Set(rows.map((r) => r.key));
    const sections = [...new Set(rows.map((r) => r.section))];
    const chosen = new Map(criteria.map((c) => [c.key, c]));
    const sum = weightSum(criteria);
    const ok = weightsOk(criteria);
    const valid = criteria.every((c) => rowKeys.has(c.key));
    const ranking = ok && valid ? decide(R, criteria) : [];
    host.innerHTML = `${staleBox()}<p class="muted">${tr(
      'Escolha os indicadores que contam para a decisão, o peso de cada um (a soma tem de dar 100%) e se é melhor ter menos ou mais. A app dá a cada cenário uma pontuação de 0 a 100 e ordena-os.',
      'Choose the indicators that count for the decision, the weight of each (they must add up to 100%) and whether lower or higher is better. The app gives each scenario a score from 0 to 100 and ranks them.',
    )} ${methodLink()}</p>
    ${
      showMethod
        ? `<div class="exp-method muted">${tr(
            '<p><strong>1. Nota de 0 a 1 em cada indicador.</strong> O cenário com o melhor valor tem 1, o pior tem 0 e os outros ficam proporcionalmente no meio. Se todos tiverem o mesmo valor, todos têm 1.</p><p><strong>2. Pontuação = Σ nota × peso</strong> (de 0 a 100).</p><p><strong>3. Robustez.</strong> Como os cenários usaram as mesmas sementes, o cálculo repete-se em cada réplica. “1.º lugar em” diz em que % das réplicas o cenário ficou à frente: perto de 100% é uma escolha segura.</p><p>As notas são relativas aos cenários simulados: acrescentar ou retirar um cenário pode mudar as notas dos outros.</p>',
            '<p><strong>1. Mark from 0 to 1 for each indicator.</strong> The scenario with the best value gets 1, the worst gets 0 and the others fall proportionally in between. If all have the same value, all get 1.</p><p><strong>2. Score = Σ mark × weight</strong> (from 0 to 100).</p><p><strong>3. Robustness.</strong> Since the scenarios used the same seeds, the calculation is repeated for each replication. “1st place in” tells in what % of the replications the scenario came first: close to 100% is a safe choice.</p><p>Marks are relative to the simulated scenarios: adding or removing a scenario can change the marks of the others.</p>',
          )}</div>`
        : ''
    }
    <section class="exp-section"><h4>${tr('Critérios', 'Criteria')}</h4>
    ${sections
      .map(
        (sec) => `<div class="dec-group"><div class="dec-group-title">${esc(sectionName(sec))}</div>${rows
          .filter((r) => r.section === sec)
          .map((r) => {
            const c = chosen.get(r.key);
            return `<div class="dec-crit ${c ? 'on' : ''}"><label><input type="checkbox" data-crit="${esc(r.key)}" ${c ? 'checked' : ''}><span>${esc(sec === CUSTOM ? label(r.key) : statLabel(r.stat))}</span></label>
            ${
              c
                ? `<span class="dec-opts"><input type="number" min="0" step="any" inputmode="decimal" data-w="${esc(c.key)}" value="${c.weight}"><span>%</span>
                <select data-dbetter="${esc(c.key)}">${betterOptions(c.better, false)}</select></span>`
                : ''
            }</div>`;
          })
          .join('')}</div>`,
      )
      .join('')}
    ${valid ? '' : `<p class="status error">${tr('Há critérios sem resultados (o modelo mudou). Retire-os ou simule de novo.', 'Some criteria have no results (the model changed). Remove them or simulate again.')}</p>`}
    <div class="dec-sum ${ok ? 'ok' : 'bad'}">${
      criteria.length === 0
        ? tr('Escolha pelo menos um indicador.', 'Choose at least one indicator.')
        : `${tr('Soma dos pesos:', 'Sum of weights:')} <strong>${pct(sum, 2)}%</strong>${ok ? ' ✓' : sum < 100 ? tr(` (faltam ${pct(100 - sum, 2)}%)`, ` (${pct(100 - sum, 2)}% missing)`) : tr(` (sobram ${pct(sum - 100, 2)}%)`, ` (${pct(sum - 100, 2)}% too much)`)}`
    }
      ${criteria.length ? `<span class="dec-actions"><button type="button" class="btn small-btn" data-equal>${tr('Pesos iguais', 'Equal weights')}</button>${!ok && sum > 0 ? `<button type="button" class="btn small-btn" data-rescale>${tr('Ajustar para 100%', 'Adjust to 100%')}</button>` : ''}</span>` : ''}
    </div></section>
    ${
      ranking.length
        ? `<section class="exp-section"><h4>${tr('Ranking', 'Ranking')}</h4>
        <p class="decision-winner">🏆 <strong>${esc(ranking[0].name)}</strong> ${ranking.filter((r) => r.rank === 1).length > 1 ? tr('empatado em 1.º lugar', 'tied in 1st place') : tr('é o cenário recomendado', 'is the recommended scenario')} (${pct(ranking[0].score)} ${tr('pontos', 'points')}, ${tr('1.º lugar em', '1st place in')} ${pct(ranking[0].firstShare, 0)}% ${tr('das réplicas', 'of the replications')}).</p>
        ${rankingTable(ranking.map((r) => ({ name: r.name, rank: r.rank, value: r.score, firstShare: r.firstShare, parts: r.parts })), criteria, tr('Pontuação', 'Score'), false)}
        <p class="muted small">${tr('As colunas dos indicadores mostram a parte da pontuação que vem de cada um (nota × peso).', 'The indicator columns show the part of the score that comes from each one (mark × weight).')}</p></section>`
        : ''
    }`;
    wireMethod();
    const setCrit = (fn: (c: Criterion[]) => Criterion[], redraw = true) => setExp((e) => ({ ...e, criteria: fn(e.criteria ?? []) }), redraw);
    host.querySelectorAll<HTMLInputElement>('[data-crit]').forEach((c) =>
      c.addEventListener('change', () => {
        const key = c.dataset.crit!;
        setCrit((list) => (c.checked ? [...list, { key, weight: 0, better: defaultBetter(key) === 'higher' ? 'higher' : 'lower' }] : list.filter((x) => x.key !== key)));
      }),
    );
    host.querySelectorAll<HTMLInputElement>('[data-w]').forEach((i) =>
      i.addEventListener('change', () => setCrit((list) => list.map((x) => (x.key === i.dataset.w ? { ...x, weight: Math.max(0, Number(i.value.replace(',', '.')) || 0) } : x)))),
    );
    host.querySelectorAll<HTMLSelectElement>('[data-dbetter]').forEach((s) =>
      s.addEventListener('change', () => setCrit((list) => list.map((x) => (x.key === s.dataset.dbetter ? { ...x, better: s.value as Criterion['better'] } : x)))),
    );
    host.querySelector('[data-equal]')?.addEventListener('click', () =>
      setCrit((c) => {
        const n = c.length;
        const base = Math.floor((100 / n) * 100) / 100;
        return c.map((x, i) => ({ ...x, weight: i === n - 1 ? +(100 - base * (n - 1)).toFixed(2) : base }));
      }),
    );
    host.querySelector('[data-rescale]')?.addEventListener('click', () =>
      setCrit((c) => {
        const s = weightSum(c);
        if (s <= 0) return c;
        const w = c.map((x) => Math.round((x.weight / s) * 10000) / 100);
        const diff = +(100 - w.reduce((a, b) => a + b, 0)).toFixed(2);
        return c.map((x, i) => ({ ...x, weight: i === c.length - 1 ? +(w[i] + diff).toFixed(2) : w[i] }));
      }),
    );
  }

  // ---------- 7. AHP ----------
  function renderAhp(): void {
    if (!results) {
      host.innerHTML = needResults();
      return;
    }
    const R = results;
    const criteria = exp().criteria ?? [];
    const stored = exp().ahp;
    const rowKeys = new Set((R.scenarios[0]?.rows ?? []).map((r) => r.key));
    if (criteria.length === 0) {
      host.innerHTML = `${staleBox()}<div class="exp-empty"><p>${tr('O AHP usa os indicadores escolhidos no separador Decisão.', 'AHP uses the indicators chosen in the Decision tab.')}</p>
        <button type="button" class="btn primary" data-go="dec">${tr('Escolher indicadores', 'Choose indicators')}</button></div>`;
      return;
    }
    if (criteria.some((c) => !rowKeys.has(c.key))) {
      host.innerHTML = `${staleBox()}<p class="status error">${tr('Há indicadores do separador Decisão sem resultados (o modelo mudou). Retire-os ou simule de novo.', 'Some indicators of the Decision tab have no results (the model changed). Remove them or simulate again.')}</p>`;
      return;
    }
    const SAATY: Record<number, string> = {
      1: tr('igualmente importantes', 'equally important'),
      5: tr('fortemente mais importante', 'strongly more important'),
      9: tr('extremamente mais importante', 'extremely more important'),
    };
    const pairs: [number, number][] = [];
    for (let i = 0; i < criteria.length; i++) for (let j = i + 1; j < criteria.length; j++) pairs.push([i, j]);
    const crit = priorities(criteriaMatrix(criteria, stored));
    const res = ahp(R, criteria, stored);
    host.innerHTML = `${staleBox()}<p class="muted">${tr(
      'AHP (Analytic Hierarchy Process): compare os indicadores escolhidos no separador Decisão, dois a dois. A app calcula os pesos e a consistência dos seus julgamentos e ordena os cenários.',
      'AHP (Analytic Hierarchy Process): compare the indicators chosen in the Decision tab, two at a time. The app computes the weights and the consistency of your judgements and ranks the scenarios.',
    )} ${methodLink()}</p>
    ${
      showMethod
        ? `<div class="exp-method muted">${tr(
            '<p><strong>1. Pesos dos indicadores.</strong> Escala de Saaty com três níveis: 1 = igual importância, 5 = fortemente mais importante, 9 = extremamente mais importante. Os botões da esquerda favorecem o primeiro indicador e os da direita o segundo. Os pesos são o vetor próprio principal da matriz de comparações.</p><p><strong>2. Consistência.</strong> RC = IC / IA, com IC = (λmáx − n)/(n − 1). Com RC abaixo de 10% os julgamentos são aceitáveis.</p><p><strong>3. Cenários.</strong> Em cada indicador, o melhor contra o pior vale 9, cenários iguais valem 1, e os restantes ficam proporcionalmente no meio.</p><p><strong>4. Prioridade global</strong> = Σ peso do indicador × prioridade do cenário. O cálculo repete-se em cada réplica para ver em que % delas cada cenário fica em 1.º lugar.</p>',
            '<p><strong>1. Indicator weights.</strong> Saaty scale with three levels: 1 = equal importance, 5 = strongly more important, 9 = extremely more important. The buttons on the left favour the first indicator and those on the right the second. The weights are the principal eigenvector of the comparison matrix.</p><p><strong>2. Consistency.</strong> CR = CI / RI, with CI = (λmax − n)/(n − 1). With CR below 10% the judgements are acceptable.</p><p><strong>3. Scenarios.</strong> For each indicator, best against worst is worth 9, equal scenarios are worth 1, and the rest fall proportionally in between.</p><p><strong>4. Global priority</strong> = Σ indicator weight × scenario priority. The calculation is repeated for each replication to see in what % of them each scenario comes 1st.</p>',
          )}</div>`
        : ''
    }
    <section class="exp-section"><h4>${tr('Comparações par a par', 'Pairwise comparisons')}</h4>
    ${criteria.length < 2 ? `<p class="muted">${tr('Com um só indicador não há comparações: o peso é 100%.', 'With a single indicator there are no comparisons: the weight is 100%.')}</p>` : ''}
    ${pairs
      .map(([i, j]) => {
        const a = criteria[i].key;
        const b = criteria[j].key;
        const cur = judgment(stored, a, b);
        const v = Math.round(cur >= 1 ? cur : 1 / cur);
        const s = cur > 1 ? 1 : cur < 1 ? -1 : 0;
        const who = s > 0 ? label(a) : s < 0 ? label(b) : null;
        return `<div class="ahp-pair"><div class="ahp-names"><span class="${s > 0 ? 'win' : ''}">${esc(label(a))}</span><span class="${s < 0 ? 'win' : ''}">${esc(label(b))}</span></div>
          <div class="ahp-scale" role="radiogroup">${SAATY_VALUES.map(
            (x) =>
              `<button type="button" role="radio" data-pair="${esc(a)}" data-pair-b="${esc(b)}" data-v="${x}" aria-checked="${Math.abs(cur - x) < 1e-9}" class="${Math.abs(cur - x) < 1e-9 ? 'active' : ''}">${x === 1 ? '1' : Math.round(x > 1 ? x : 1 / x)}</button>`,
          ).join('')}</div>
          <div class="ahp-verdict">${who ? `<strong>${esc(who)}</strong> ${tr('é', 'is')} ${SAATY[v]} (${v})` : `${tr('Os dois são', 'Both are')} ${SAATY[1]} (1)`}</div></div>`;
      })
      .join('')}</section>
    <section class="exp-section"><h4>${tr('Pesos dos indicadores', 'Indicator weights')}</h4>
      <div class="table-scroll"><table class="results"><thead><tr><th>${tr('Indicador', 'Indicator')}</th><th class="num">${tr('Peso AHP', 'AHP weight')}</th><th class="num">${tr('Peso na Decisão', 'Weight in Decision')}</th></tr></thead>
      <tbody>${criteria.map((c, k) => `<tr><td>${esc(label(c.key))}</td><td class="num"><strong>${pct(crit.weights[k] * 100)}%</strong></td><td class="num">${pct(c.weight, 2)}%</td></tr>`).join('')}</tbody></table></div>
      ${
        criteria.length > 2
          ? `<p class="status ${crit.consistent ? 'ok' : 'warn'}">${tr('Razão de consistência RC', 'Consistency ratio CR')} = ${pct(crit.cr * 100)}% ${crit.consistent ? tr('✓ aceitável (< 10%)', '✓ acceptable (< 10%)') : tr('⚠ acima de 10%: reveja as comparações', '⚠ above 10%: review the comparisons')} <span class="muted">(λ = ${pct(crit.lambdaMax, 3)})</span></p>`
          : ''
      }
      <p><button type="button" class="btn small-btn" data-use-w>${tr('Usar os pesos do AHP no separador Decisão', 'Use the AHP weights in the Decision tab')}</button></p></section>
    ${
      res
        ? `<section class="exp-section"><h4>${tr('Ranking AHP dos cenários', 'AHP scenario ranking')}</h4>
        <p class="decision-winner">🏆 <strong>${esc(res.ranking[0].name)}</strong> ${res.ranking.filter((r) => r.rank === 1).length > 1 ? tr('empatado em 1.º lugar', 'tied in 1st place') : tr('é o cenário recomendado', 'is the recommended scenario')} (${tr('1.º lugar em', '1st place in')} ${pct(res.ranking[0].firstShare, 0)}% ${tr('das réplicas', 'of the replications')}).</p>
        ${rankingTable(res.ranking.map((r) => ({ name: r.name, rank: r.rank, value: r.priority, firstShare: r.firstShare, parts: r.parts })), criteria, tr('Prioridade', 'Priority'), true)}</section>`
        : `<p class="muted">${tr('Precisa de pelo menos dois cenários.', 'You need at least two scenarios.')}</p>`
    }`;
    wireMethod();
    host.querySelectorAll<HTMLButtonElement>('[data-pair]').forEach((b) =>
      b.addEventListener('click', () =>
        setExp((e) => {
          const next = { ...(e.ahp ?? {}) };
          const a = b.dataset.pair!;
          const bb = b.dataset.pairB!;
          delete next[pairKey(bb, a)];
          next[pairKey(a, bb)] = Number(b.dataset.v);
          return { ...e, ahp: next };
        }),
      ),
    );
    host.querySelector('[data-use-w]')?.addEventListener('click', () =>
      setExp((e) => {
        const w = crit.weights.map((x) => Math.round(x * 10000) / 100);
        const diff = +(100 - w.reduce((a, b) => a + b, 0)).toFixed(2);
        return { ...e, criteria: (e.criteria ?? []).map((c, i) => ({ ...c, weight: i === w.length - 1 ? +(w[i] + diff).toFixed(2) : w[i] })) };
      }),
    );
  }

  render();
  // Parar a simulação se a janela fechar.
  const obs = new MutationObserver(() => {
    if (!box.isConnected) {
      running?.cancel();
      obs.disconnect();
    }
  });
  obs.observe(document.body, { childList: true });
  void close;
}
