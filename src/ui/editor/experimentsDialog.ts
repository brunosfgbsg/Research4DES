/**
 * Experiências tradicionais: o utilizador escolhe os parâmetros a variar, escreve os cenários, simula-os
 * todos com as mesmas sementes e analisa-os em seis separadores (Parâmetros, Cenários, Resultados,
 * Gráficos, Comparação e Decisão). Os resultados ficam guardados no dispositivo, por modelo.
 */
import type { EditorStore } from '../../app/editorStore';
import { locale, tr } from '../../app/i18n';
import { runTradInWorker } from '../../app/runner';
import {
  BASE_ID,
  CUSTOM,
  bestScenario,
  compareScenarios,
  criteriaMatrix,
  decide,
  defaultBetter,
  effectiveCriteria,
  emptyExperiment,
  experimentConfig,
  judgment,
  limitsState,
  listParameters,
  pairKey,
  priorities,
  resolveIndicators,
  rowOf,
  scenarioValue,
  suggestLimits,
  toPercent,
  weightSum,
  weightsOk,
  worstJudgment,
  type Criterion,
  type Decision,
  type ExpParam,
  type Indicator,
  type Model,
  type ResolvedIndicator,
  type TradConfig,
  type TradExperiment,
  type TradResults,
  type TradScenario,
} from '../../engine';
import { helpTitle } from '../helpPop';
import { statLabel } from '../statLabels';
import { esc } from '../util';
import { decisionExplanation } from './decisionExplanation';
import { openModal } from './dialogs';

type Tab = 'params' | 'scen' | 'res' | 'charts' | 'cmp' | 'dec';
const TABS: [Tab, () => string][] = [
  ['params', () => tr('Parâmetros', 'Parameters')],
  ['scen', () => tr('Cenários', 'Scenarios')],
  ['res', () => tr('Resultados', 'Results')],
  ['charts', () => tr('Evoluções gráficas', 'Charts')],
  ['cmp', () => tr('Comparação', 'Comparison')],
  ['dec', () => tr('Decisão', 'Decision')],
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
    if (!raw) return null;
    const saved = JSON.parse(raw) as { results: TradResults; sig: string };
    // até à v0.3.5 a assinatura incluía os limites dos parâmetros, que não influenciam os resultados
    const sig = JSON.parse(saved.sig) as { parameters?: Record<string, { min?: number; max?: number }> };
    for (const p of Object.values(sig.parameters ?? {})) {
      delete p.min;
      delete p.max;
    }
    return { ...saved, sig: JSON.stringify(sig) };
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
    const r = { params: renderParams, scen: renderScenarios, res: renderResults, charts: renderCharts, cmp: renderCompare, dec: renderDecision }[tab];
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
              <button type="button" class="icon-btn small" data-a="up" title="${tr('Subir', 'Move up')}" ${i === 0 ? 'disabled' : ''}>↑</button>
              <button type="button" class="icon-btn small" data-a="down" title="${tr('Descer', 'Move down')}" ${i >= n - 1 ? 'disabled' : ''}>↓</button>
              ${base ? '' : `<button type="button" class="icon-btn small" data-a="del" title="${tr('Apagar', 'Delete')}">✕</button>`}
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
            } else if (a === 'up' && i > 0) [s[i - 1], s[i]] = [s[i], s[i - 1]];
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
    const find = (x?: string) => results!.scenarios.find((s) => s.scenarioId === x);
    return find(id) ?? find(BASE_ID) ?? results!.scenarios[0];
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

  let pickOpen: boolean | null = null;

  const setCrit = (fn: (c: Criterion[]) => Criterion[], redraw = true) => setExp((e) => ({ ...e, criteria: fn(e.criteria ?? []) }), redraw);
  const meanOf = (s: TradResults['scenarios'][number], key: string) => rowOf(s, key)?.summary.mean ?? NaN;
  /** Valores "mau" e "bom" sugeridos a partir do cenário de referência. */
  const suggested = (key: string, better: Criterion['better']) => suggestLimits(key, meanOf(refScenario(), key), better) ?? {};

  function renderDecision(): void {
    if (!results) {
      host.innerHTML = needResults();
      return;
    }
    const R = results;
    const criteria = exp().criteria ?? [];
    const byAhp = exp().weightMode === 'ahp';
    const rows = R.scenarios[0]?.rows ?? [];
    const sections = [...new Set(rows.map((r) => r.section))];
    const chosen = new Set(criteria.map((c) => c.key));
    const orphans = criteria.filter((c) => !rows.some((r) => r.key === c.key));
    host.innerHTML = `${staleBox()}<p class="muted">${tr(
      'Escolha os indicadores que contam para a decisão, diga que valor seria mau e que valor seria bom em cada um, e dê-lhes pesos. A app dá a cada cenário uma pontuação de 0 a 100 e ordena-os.',
      'Choose the indicators that count for the decision, say which value would be bad and which would be good for each, and give them weights. The app gives each scenario a score from 0 to 100 and ranks them.',
    )} ${methodLink()}</p>
    ${showMethod ? methodText() : ''}
    <details class="exp-inds dec-pick" ${pickOpen ?? !criteria.length ? 'open' : ''}><summary>${tr('1. Indicadores que contam', '1. Indicators that count')} (${criteria.length})</summary>
    ${sections
      .map(
        (sec) => `<div class="dec-group"><div class="dec-group-title">${esc(sectionName(sec))}</div>${rows
          .filter((r) => r.section === sec)
          .map(
            (r) => `<div class="dec-crit ${chosen.has(r.key) ? 'on' : ''}"><label><input type="checkbox" data-crit="${esc(r.key)}" ${chosen.has(r.key) ? 'checked' : ''}><span>${esc(sec === CUSTOM ? label(r.key) : statLabel(r.stat))}</span></label></div>`,
          )
          .join('')}</div>`,
      )
      .join('')}</details>
    ${
      orphans.length
        ? `<p class="status error">${tr('Sem resultados para:', 'No results for:')} ${esc(orphans.map((c) => label(c.key)).join(', '))}. ${tr('O modelo mudou: retire estes indicadores ou simule de novo.', 'The model changed: remove these indicators or simulate again.')} <button type="button" class="link-btn" data-drop>${tr('Retirar', 'Remove')}</button></p>`
        : ''
    }
    ${criteria.length ? `${limitsSection(criteria)}${weightsSection(criteria, byAhp)}<section class="exp-section" data-live="rank"></section><section class="exp-section" data-live="why"></section>` : ''}`;
    wireMethod();
    refreshDecision();

    const pick = host.querySelector<HTMLDetailsElement>('.dec-pick')!;
    pick.addEventListener('toggle', () => (pickOpen = pick.open));
    host.querySelectorAll<HTMLInputElement>('[data-crit]').forEach((c) =>
      c.addEventListener('change', () => {
        const key = c.dataset.crit!;
        const better = defaultBetter(key) === 'higher' ? 'higher' : 'lower';
        pickOpen = true; // não fechar a lista enquanto se escolhe
        setCrit((list) => (c.checked ? [...list, { key, weight: 0, better, ...suggested(key, better) }] : list.filter((x) => x.key !== key)));
      }),
    );
    host.querySelector('[data-drop]')?.addEventListener('click', () => setCrit((list) => list.filter((c) => !orphans.some((o) => o.key === c.key))));

    // Os campos de números só atualizam os avisos, a soma e o ranking, para não perder o foco.
    const number = (i: HTMLInputElement) => (i.value.trim() === '' ? undefined : Number(i.value.replace(',', '.')));
    host.querySelectorAll<HTMLInputElement>('[data-limit]').forEach((i) =>
      i.addEventListener('change', () => {
        const v = number(i);
        setCrit((list) => list.map((x) => (x.key === i.dataset.key ? { ...x, [i.dataset.limit as 'bad' | 'good']: Number.isFinite(v) ? v : undefined } : x)), false);
        refreshDecision();
      }),
    );
    host.querySelectorAll<HTMLInputElement>('[data-w]').forEach((i) =>
      i.addEventListener('change', () => {
        setCrit((list) => list.map((x) => (x.key === i.dataset.w ? { ...x, weight: Math.max(0, number(i) || 0) } : x)), false);
        refreshDecision();
      }),
    );
    host.querySelectorAll<HTMLSelectElement>('[data-dbetter]').forEach((s) =>
      s.addEventListener('change', () => {
        const better = s.value as Criterion['better'];
        // ao trocar o sentido, o que era mau passa a ser bom
        setCrit((list) => list.map((x) => (x.key === s.dataset.dbetter ? { ...x, better, ...(limitsState({ ...x, better }) === 'reversed' ? { bad: x.good, good: x.bad } : {}) } : x)));
      }),
    );
    host.querySelector('[data-suggest]')?.addEventListener('click', () => setCrit((list) => list.map((c) => ({ ...c, ...suggested(c.key, c.better) }))));
    host.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) =>
      b.addEventListener('click', () =>
        setExp((e) => {
          const weightMode = b.dataset.mode as 'manual' | 'ahp';
          // ao voltar aos pesos escritos sem os ter preenchido, parte-se dos do AHP
          const keep = weightMode === 'ahp' || weightsOk(e.criteria ?? []);
          return { ...e, weightMode, criteria: keep ? e.criteria : effectiveCriteria(e) };
        }),
      ),
    );
    host.querySelector('[data-equal]')?.addEventListener('click', () => setCrit((c) => c.map((x, i) => ({ ...x, weight: toPercent(c.map(() => 1))[i] }))));
    host.querySelector('[data-rescale]')?.addEventListener('click', () => setCrit((c) => (weightSum(c) > 0 ? c.map((x, i) => ({ ...x, weight: toPercent(c.map((y) => y.weight))[i] })) : c)));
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
  }

  const methodText = () =>
    `<div class="exp-method muted">${tr(
      '<p><strong>1. Nota de 0 a 1 em cada indicador.</strong> O valor mau tem 0, o valor bom tem 1 e entre os dois a nota é proporcional. Para lá dos limites a nota fica em 0 ou em 1. As notas não dependem dos outros cenários: acrescentar ou retirar um não muda a pontuação dos restantes.</p><p><strong>2. Pesos.</strong> Escreva-os, ou compare os indicadores dois a dois e o AHP (Analytic Hierarchy Process) calcula-os: são o vetor próprio principal da matriz de comparações, na escala de Saaty de 1 a 9. A razão de consistência RC = IC / IA, com IC = (λmáx − n)/(n − 1), diz se as comparações se contradizem; abaixo de 10% é aceitável.</p><p><strong>3. Pontuação = Σ nota × peso</strong> (de 0 a 100).</p><p><strong>4. Confiança.</strong> A pontuação calcula-se também em cada réplica. O primeiro compara-se com cada um dos outros (t de Student emparelhado, com a correção de Bonferroni); os que não se distinguem dele ficam marcados com ≈. “1.º lugar em” diz em que % das réplicas o cenário ficou à frente.</p>',
      '<p><strong>1. Mark from 0 to 1 for each indicator.</strong> The bad value gets 0, the good value gets 1 and in between the mark is proportional. Beyond the limits the mark stays at 0 or 1. Marks do not depend on the other scenarios: adding or removing one does not change the score of the rest.</p><p><strong>2. Weights.</strong> Type them, or compare the indicators two at a time and AHP (Analytic Hierarchy Process) computes them: they are the principal eigenvector of the comparison matrix, on the Saaty scale from 1 to 9. The consistency ratio CR = CI / RI, with CI = (λmax − n)/(n − 1), tells whether the comparisons contradict each other; below 10% is acceptable.</p><p><strong>3. Score = Σ mark × weight</strong> (from 0 to 100).</p><p><strong>4. Confidence.</strong> The score is also computed for each replication. The first is compared with each of the others (paired Student’s t, with the Bonferroni correction); those not distinguishable from it are marked with ≈. “1st place in” tells in what % of the replications the scenario came first.</p>',
    )}</div>`;

  function limitsSection(criteria: Criterion[]): string {
    const R = results!;
    const bad = helpTitle(tr('Mau', 'Bad'), tr('Valor a partir do qual o resultado já não serve. Vale 0 pontos neste indicador.', 'Value from which the result is no longer acceptable. It is worth 0 points in this indicator.'));
    const good = helpTitle(tr('Bom', 'Good'), tr('Valor com que ficaria totalmente satisfeito. Vale a pontuação máxima neste indicador.', 'Value you would be fully satisfied with. It is worth the maximum score in this indicator.'));
    return `<section class="exp-section"><h4>${tr('2. O que é mau e o que é bom', '2. What is bad and what is good')}</h4>
      <p class="muted small">${tr(
        `Os valores iniciais são uma sugestão: de zero ao dobro de ${esc(refScenario().name)}. Ajuste-os ao que é aceitável no seu sistema, porque influenciam o ranking.`,
        `The initial values are a suggestion: from zero to twice ${esc(refScenario().name)}. Adjust them to what is acceptable in your system, because they influence the ranking.`,
      )}</p>
      ${criteria
        .map((c) => {
          const v = R.scenarios.map((s) => meanOf(s, c.key)).filter(Number.isFinite);
          const field = (k: 'bad' | 'good', title: string, name: string) =>
            `<label>${title}<input type="number" step="any" inputmode="decimal" data-limit="${k}" data-key="${esc(c.key)}" value="${c[k] ?? ''}" aria-label="${esc(`${label(c.key)}: ${name}`)}"></label>`;
          return `<div class="dec-row"><div class="dec-name">${esc(label(c.key))}${v.length ? ` <span class="muted small">${tr('simulado:', 'simulated:')} ${fmt(Math.min(...v))} ${tr('a', 'to')} ${fmt(Math.max(...v))}</span>` : ''}</div>
            <div class="dec-opts"><select data-dbetter="${esc(c.key)}" aria-label="${tr('Sentido do melhor', 'Better direction')}">${betterOptions(c.better, false)}</select>
            ${field('bad', bad, tr('mau', 'bad'))}${field('good', good, tr('bom', 'good'))}</div>
            <p class="dec-note small" data-note="${esc(c.key)}" hidden></p></div>`;
        })
        .join('')}
      <div class="row-btns"><button type="button" class="btn small-btn" data-suggest>${tr('Repor os valores sugeridos', 'Reset to the suggested values')}</button></div></section>`;
  }

  function weightsSection(criteria: Criterion[], byAhp: boolean): string {
    const mode = (m: string, on: boolean, text: string) => `<button type="button" role="radio" aria-checked="${on}" class="${on ? 'active' : ''}" data-mode="${m}">${text}</button>`;
    return `<section class="exp-section"><h4>${tr('3. Pesos', '3. Weights')}</h4>
      <div class="ahp-scale" role="radiogroup" aria-label="${tr('Origem dos pesos', 'Source of the weights')}">${mode('manual', !byAhp, tr('Escrever os pesos', 'Type the weights'))}${mode('ahp', byAhp, tr('Comparar dois a dois (AHP)', 'Compare in pairs (AHP)'))}</div>
      ${
        byAhp
          ? ahpWeights(criteria)
          : `${criteria.map((c) => `<label class="dec-row dec-weight"><span class="dec-name">${esc(label(c.key))}</span><span class="dec-opts"><input type="number" min="0" step="any" inputmode="decimal" data-w="${esc(c.key)}" value="${c.weight}"><span>%</span></span></label>`).join('')}
            <div class="dec-sum"><span data-live="sum"></span><span class="dec-actions"><button type="button" class="btn small-btn" data-equal>${tr('Pesos iguais', 'Equal weights')}</button><button type="button" class="btn small-btn" data-rescale>${tr('Ajustar para 100%', 'Adjust to 100%')}</button></span></div>`
      }</section>`;
  }

  /** Comparações par a par e os pesos que delas resultam. */
  function ahpWeights(criteria: Criterion[]): string {
    if (criteria.length < 2) return `<p class="muted">${tr('Com um só indicador não há comparações: o peso é 100%.', 'With a single indicator there are no comparisons: the weight is 100%.')}</p>`;
    const SAATY = [
      '',
      '',
      tr('ligeiramente mais importante', 'slightly more important'),
      tr('moderadamente mais importante', 'moderately more important'),
      tr('entre moderada e fortemente mais importante', 'moderately to strongly more important'),
      tr('fortemente mais importante', 'strongly more important'),
      tr('entre forte e muito fortemente mais importante', 'strongly to very strongly more important'),
      tr('muito fortemente mais importante', 'very strongly more important'),
      tr('entre muito forte e extremamente mais importante', 'very strongly to extremely more important'),
      tr('extremamente mais importante', 'extremely more important'),
    ];
    const verdict = (a: string, b: string, v: number) =>
      v === 1 ? tr('Os dois têm a mesma importância (1)', 'Both are equally important (1)') : `<strong>${esc(label(v > 1 ? a : b))}</strong> ${tr('é', 'is')} ${SAATY[Math.round(v > 1 ? v : 1 / v)]} (${Math.round(v > 1 ? v : 1 / v)})`;
    const stored = exp().ahp;
    const matrix = criteriaMatrix(criteria, stored);
    const pr = priorities(matrix);
    const worst = pr.consistent ? null : worstJudgment(matrix, pr.weights);
    const pairs = criteria.flatMap((a, i) => criteria.slice(i + 1).map((b) => [a.key, b.key] as const));
    const weights = effectiveCriteria(exp());
    return `<p class="muted small">${tr('Em cada par, toque no indicador mais importante e diga quanto, de 2 a 9.', 'In each pair, tap the more important indicator and say by how much, from 2 to 9.')}</p>
      ${pairs
        .map(([a, b]) => {
          const cur = judgment(stored, a, b);
          const level = Math.round(cur >= 1 ? cur : 1 / cur);
          const start = level > 1 ? level : 3;
          const btn = (v: number, on: boolean, text: string) =>
            `<button type="button" role="radio" data-pair="${esc(a)}" data-pair-b="${esc(b)}" data-v="${v}" aria-checked="${on}" class="${on ? 'active' : ''}">${text}</button>`;
          return `<div class="ahp-pair"><div class="ahp-scale ahp-who" role="radiogroup">${btn(start, cur > 1, esc(label(a)))}${btn(1, cur === 1, tr('Iguais', 'Equal'))}${btn(1 / start, cur < 1, esc(label(b)))}</div>
            ${cur === 1 ? '' : `<div class="ahp-scale" role="radiogroup">${[2, 3, 4, 5, 6, 7, 8, 9].map((k) => btn(cur > 1 ? k : 1 / k, k === level, String(k))).join('')}</div>`}
            <div class="ahp-verdict">${verdict(a, b, cur)}</div></div>`;
        })
        .join('')}
      <div class="table-scroll"><table class="results"><thead><tr><th>${tr('Indicador', 'Indicator')}</th><th class="num">${tr('Peso', 'Weight')}</th></tr></thead>
      <tbody>${weights.map((c) => `<tr><td>${esc(label(c.key))}</td><td class="num"><strong>${pct(c.weight)}%</strong></td></tr>`).join('')}</tbody></table></div>
      ${
        criteria.length > 2
          ? `<p class="status ${pr.consistent ? 'ok' : 'warn'}">${tr('Razão de consistência', 'Consistency ratio')}: ${pct(pr.cr * 100)}% ${
              pr.consistent
                ? tr('✓ as comparações são coerentes (abaixo de 10%)', '✓ the comparisons are coherent (below 10%)')
                : tr('⚠ as comparações contradizem-se (10% ou mais), por isso os pesos são pouco fiáveis.', '⚠ the comparisons contradict each other (10% or more), so the weights are not very reliable.')
            }</p>`
          : ''
      }
      ${
        worst
          ? `<p class="small">${tr('Comece por rever', 'Start by reviewing')} ${esc(label(criteria[worst.i].key))} / ${esc(label(criteria[worst.j].key))}. ${tr('Pelas outras comparações, seria de esperar:', 'From the other comparisons, one would expect:')} ${verdict(criteria[worst.i].key, criteria[worst.j].key, worst.suggested)}.</p>`
          : ''
      }`;
  }

  /** Atualiza os avisos dos limites, a soma dos pesos e o ranking sem redesenhar os campos. */
  function refreshDecision(): void {
    const R = results;
    const criteria = effectiveCriteria(exp());
    if (!R || !criteria.length) return;
    let limitsOk = true;
    for (const c of criteria) {
      const st = limitsState(c);
      if (st !== 'ok') limitsOk = false;
      const lo = Math.min(c.bad ?? NaN, c.good ?? NaN);
      const hi = Math.max(c.bad ?? NaN, c.good ?? NaN);
      const out = R.scenarios.filter((s) => meanOf(s, c.key) < lo || meanOf(s, c.key) > hi).map((s) => s.name);
      const text = {
        missing: tr('Preencha os dois valores.', 'Fill in both values.'),
        equal: tr('O valor mau e o bom têm de ser diferentes.', 'The bad and good values must be different.'),
        reversed: c.better === 'lower' ? tr('Se menos é melhor, o valor bom tem de ser menor do que o mau.', 'If lower is better, the good value must be lower than the bad one.') : tr('Se mais é melhor, o valor bom tem de ser maior do que o mau.', 'If higher is better, the good value must be higher than the bad one.'),
        ok: out.length ? `${tr('Fora destes limites, com a nota mínima ou máxima:', 'Outside these limits, with the minimum or maximum mark:')} ${out.join(', ')}.` : '',
      }[st];
      const el = [...host.querySelectorAll<HTMLElement>('[data-note]')].find((x) => x.dataset.note === c.key);
      if (el) {
        el.textContent = text;
        el.hidden = !text;
        el.classList.toggle('bad', st !== 'ok');
      }
    }
    const sum = weightSum(criteria);
    const ok = weightsOk(criteria);
    const sumEl = host.querySelector<HTMLElement>('[data-live=sum]');
    if (sumEl) {
      sumEl.innerHTML = `${tr('Soma dos pesos:', 'Sum of weights:')} <strong>${pct(sum, 2)}%</strong>${ok ? ' ✓' : sum < 100 ? tr(` (faltam ${pct(100 - sum, 2)}%)`, ` (${pct(100 - sum, 2)}% missing)`) : tr(` (sobram ${pct(sum - 100, 2)}%)`, ` (${pct(sum - 100, 2)}% too much)`)}`;
      sumEl.parentElement!.className = `dec-sum ${ok ? 'ok' : 'bad'}`;
      host.querySelector<HTMLButtonElement>('[data-rescale]')!.disabled = ok || sum <= 0;
    }
    const rankEl = host.querySelector<HTMLElement>('[data-live=rank]');
    const decision = limitsOk && ok ? decide(R, criteria) : null;
    if (rankEl) rankEl.innerHTML = `<h4>${tr('4. Ranking', '4. Ranking')}</h4>${decision ? rankingHtml(R, criteria, decision) : `<p class="muted">${limitsOk ? tr('O ranking aparece quando os pesos somarem 100%.', 'The ranking appears when the weights add up to 100%.') : tr('O ranking aparece quando os valores mau e bom estiverem corretos.', 'The ranking appears when the bad and good values are correct.')}</p>`}`;
    const whyEl = host.querySelector<HTMLElement>('[data-live=why]');
    if (whyEl) whyEl.innerHTML = decision ? decisionExplanation({ results: R, criteria, decision, experiment: exp(), config: simulatedConfig(), label, fmt, dec: pct }) : '';
  }

  /** Configuração com que os resultados guardados foram simulados. */
  const simulatedConfig = (): TradConfig | undefined => (saved ? (JSON.parse(saved.sig) as { experiment?: { c?: TradConfig } }).experiment?.c : undefined);

  function rankingHtml(R: TradResults, criteria: Criterion[], { ranking, noData }: Decision): string {
    const missing = noData.length ? `<p class="status warn">${tr('Fora do ranking, por não terem valor em todos os indicadores:', 'Left out of the ranking, for not having a value in every indicator:')} ${esc(noData.map((s) => s.name).join(', '))}.</p>` : '';
    if (!ranking.length) return missing;
    const [first, ...others] = ranking;
    const tied = others.filter((r) => r.tied);
    const conf = `${pct(R.confidence * 100)}%`;
    const points = `${pct(first.score)} ${tr('pontos', 'points')}`;
    const verdict = !others.length
      ? `<p class="muted">${tr('Precisa de pelo menos dois cenários com dados para os ordenar.', 'You need at least two scenarios with data to rank them.')}</p>`
      : tied.length
        ? `<p class="decision-winner best-tie">≈ <strong>${esc(first.name)}</strong> ${tr('tem a maior pontuação', 'has the highest score')} (${points}), ${tr(`mas, com ${conf} de confiança, não se distingue de`, `but, with ${conf} confidence, it cannot be distinguished from`)} <strong>${esc(tied.map((r) => r.name).join(', '))}</strong>.</p>
          <p>${tr('Escolha entre eles por outro motivo, como o custo ou a simplicidade, ou simule mais réplicas para os separar.', 'Choose between them for another reason, such as cost or simplicity, or simulate more replications to separate them.')}</p>`
        : `<p class="decision-winner">🏆 <strong>${esc(first.name)}</strong> ${tr('é o cenário recomendado', 'is the recommended scenario')} (${points}). ${tr(`A vantagem sobre os outros é estatisticamente significativa, com ${conf} de confiança.`, `Its advantage over the others is statistically significant, with ${conf} confidence.`)}</p>`;
    return `${missing}${verdict}
      <div class="table-scroll"><table class="results exp-rank"><thead><tr><th>#</th><th class="sticky">${tr('Cenário', 'Scenario')}</th>
      <th class="num">${tr('Pontuação', 'Score')}</th><th class="num">${tr('1.º lugar em', '1st place in')}</th>${criteria.map((c) => `<th class="num">${esc(label(c.key))}</th>`).join('')}</tr></thead>
      <tbody>${ranking
        .map(
          (r) => `<tr class="${r === first ? 'best' : r.tied ? 'tie' : ''}"><td>${r.rank}${r.tied ? ' ≈' : ''}</td><td class="sticky">${esc(r.name)}</td>
          <td class="num"><strong>${pct(r.score)}</strong></td><td class="num">${pct(r.firstShare, 0)}%</td>${r.parts.map((p) => `<td class="num">${pct(p)}</td>`).join('')}</tr>`,
        )
        .join('')}</tbody></table></div>
      <p class="muted small">${tr('As colunas dos indicadores mostram a parte da pontuação que vem de cada um (nota × peso).', 'The indicator columns show the part of the score that comes from each one (mark × weight).')}${tied.length ? ` ${tr('≈ não se distingue do primeiro.', '≈ not distinguishable from the first.')}` : ''}</p>`;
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
