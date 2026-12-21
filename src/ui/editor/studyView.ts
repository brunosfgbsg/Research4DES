/**
 * Vista Cenários: definição do problema, desenho em hipercubo latino e simulação dos cenários.
 */
import { tr } from '../../app/i18n';
import type { EditorStore } from '../../app/editorStore';
import { runSelectionInWorker, runSequentialInWorker, runStudyInWorker } from '../../app/runner';
import {
  BASE_LIBRARY,
  defaultStudy,
  makeDesign,
  objectiveSurface,
  pickFinalists,
  runReplication,
  validateModel,
  validateStudy,
  type Design,
  type IterationInfo,
  type SelectionResult,
  type SequentialResult,
  type Model,
  type StudyDef,
  type StudyResult,
} from '../../engine';
import { download, esc, fmtNum } from '../util';
import { createProgressReport } from './progressReport';
import {
  ptLabel,
  reportDesignDone,
  reportDesignStart,
  reportFinal,
  reportProblem,
  reportSelDone,
  reportSelStart,
  reportSeqDone,
  reportSeqIter,
  reportSeqStart,
  reportSimDone,
  reportSimStart,
} from './reportTexts';

export interface StudyView {
  element: HTMLElement;
  setActive(on: boolean): void;
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/** Nomes das estatísticas do modelo (de uma réplica curta). */
function statNames(model: Model): string[] {
  try {
    if (validateModel(model, BASE_LIBRARY).length) return [];
    return Object.keys(runReplication(model, { length: 500, seed: 1 }));
  } catch {
    return [];
  }
}

export function createStudyView(store: EditorStore, onMessage: (m: string, err?: boolean) => void): StudyView {
  const el = document.createElement('div');
  el.className = 'study-view';
  el.hidden = true;
  let active = false;
  let lastModelKey = '';
  let stats: string[] = [];
  let design: Design | null = null;
  let result: StudyResult | null = null;
  let running: { cancel: () => void } | null = null;
  let axes = { x: '', y: '' };
  let seq: SequentialResult | null = null;
  let iters: IterationInfo[] = [];
  let initialCount = 0;
  let sel: SelectionResult | null = null;
  let selDelta = 0;
  /** Índices (nos cenários simulados) dos finalistas da última escolha. */
  let selFinals: number[] = [];
  let autoMsg = '';
  /** Nome de um cenário pelo seu número de ordem. */
  const scName = (i: number) => `${tr('Cenário', 'Scenario')} ${i + 1}`;
  /** Melhor objetivo do desenho inicial (para medir o ganho do ciclo sequencial). */
  let designBest = NaN;
  const report = createProgressReport((text) =>
    download(`${store.model.name.replace(/[^\p{L}\p{N}_-]+/gu, '_')}-${tr('relatorio', 'report')}.txt`, text, 'text/plain'),
  );
  /** Começa um relatório novo com o problema e o desenho. */
  const newDesign = (s: StudyDef): Design => {
    report.reset();
    reportProblem(report, store.model, s);
    reportDesignStart(report, s);
    const d = makeDesign(s);
    reportDesignDone(report, s, d);
    return d;
  };

  const study = (): StudyDef => clone(store.model.study ?? defaultStudy(store.model));
  const save = (fn: (s: StudyDef) => string | void) => {
    const err = store.edit((m) => {
      const s = clone(m.study ?? defaultStudy(m));
      const e = fn(s);
      if (e) return e;
      m.study = s;
    });
    if (err) onMessage(err, true);
    design = null;
    result = null;
    seq = null;
    iters = [];
    sel = null;
    render();
  };

  function render(): void {
    const sm = store.model.study?.selection?.method ?? 'KN';
    const finals = result ? pickFinalists(study(), result.scenarios, store.model.study?.selection?.finalists ?? 5) : [];
    const defDelta = (() => {
      const b = result && result.best >= 0 ? result.scenarios[result.best].summary.mean : 0;
      return Number((Math.abs(b) * 0.01 || 0.01).toPrecision(2));
    })();
    if (!active) return;
    const m = store.model;
    const key = JSON.stringify([m.objects, m.links, m.parameters, m.resources]);
    if (key !== lastModelKey) {
      lastModelKey = key;
      stats = statNames(m);
    }
    const s = study();
    const params = Object.entries(m.parameters ?? {});
    const k = s.factors.length;
    const statOpts = (sel: string) =>
      [...new Set([...stats, sel])].filter(Boolean).map((n) => `<option value="${esc(n)}" ${n === sel ? 'selected' : ''}>${esc(n)}</option>`).join('');
    const paramOpts = (sel: string) => params.map(([n]) => `<option value="${esc(n)}" ${n === sel ? 'selected' : ''}>${esc(n)}</option>`).join('');
    const errs = validateStudy(m, s);

    el.innerHTML = `
      <div class="study-cols">
      <section class="study-card">
        <h3>1. Problema</h3>
        <h4>Parâmetros a variar</h4>
        ${params.length === 0 ? '<p class="muted small">O modelo não tem parâmetros. Crie-os no separador Modelo e use-os nas propriedades dos blocos.</p>' : ''}
        <table class="study-table"><thead><tr><th></th><th>Parâmetro</th><th>Mínimo</th><th>Máximo</th><th>Inteiro</th></tr></thead><tbody>
        ${params
          .map(([n, p]) => {
            const f = s.factors.find((x) => x.param === n);
            const on = !!f;
            return `<tr data-p="${esc(n)}"><td><input type="checkbox" data-f="on" ${on ? 'checked' : ''}></td><td>${esc(n)}<br><span class="muted small">atual ${fmtNum(p.default, 3)}</span></td>
              <td><input data-f="min" inputmode="decimal" value="${on ? f!.min : p.min ?? ''}" ${on ? '' : 'disabled'}></td>
              <td><input data-f="max" inputmode="decimal" value="${on ? f!.max : p.max ?? ''}" ${on ? '' : 'disabled'}></td>
              <td><input type="checkbox" data-f="int" ${(on ? f!.integer : p.integer) ? 'checked' : ''} ${on ? '' : 'disabled'}></td></tr>`;
          })
          .join('')}
        </tbody></table>
        <h4>Objetivo</h4>
        <div class="row-line"><select data-o="sense"><option value="min" ${s.objective.sense === 'min' ? 'selected' : ''}>Minimizar</option><option value="max" ${s.objective.sense === 'max' ? 'selected' : ''}>Maximizar</option></select>
          <span class="muted small">a soma dos termos (peso × valor)</span></div>
        ${s.objective.terms
          .map(
            (t, i) => `<div class="row-line" data-t="${i}"><input data-t-f="w" value="${t.weight}" inputmode="decimal" class="w-num" title="Peso">
            <select data-t-f="kind"><option value="stat" ${t.kind === 'stat' ? 'selected' : ''}>estatística</option><option value="param" ${t.kind === 'param' ? 'selected' : ''}>parâmetro</option></select>
            <select data-t-f="name">${t.kind === 'stat' ? statOpts(t.name) : paramOpts(t.name)}</select>
            <button type="button" class="icon-btn small" data-t-del>✕</button></div>`,
          )
          .join('')}
        <button type="button" class="link-btn" data-add="term">+ termo</button>
        <p class="muted small">Exemplo: tempo médio na fila + 0,5 × número de caixas (custo por caixa).</p>
        <h4>Restrições <span class="muted small">(opcional, sobre a média)</span></h4>
        ${(s.constraints ?? [])
          .map(
            (c, i) => `<div class="row-line" data-c="${i}"><select data-c-f="stat">${statOpts(c.stat)}</select>
            <select data-c-f="op"><option ${c.op === '<=' ? 'selected' : ''}>&lt;=</option><option ${c.op === '>=' ? 'selected' : ''}>&gt;=</option></select>
            <input data-c-f="v" value="${c.value}" inputmode="decimal" class="w-num"><button type="button" class="icon-btn small" data-c-del>✕</button></div>`,
          )
          .join('')}
        <button type="button" class="link-btn" data-add="cons">+ restrição</button>
        ${errs.length ? `<p class="status error small">${errs.map(esc).join('<br>')}</p>` : ''}
      </section>

      <section class="study-card">
        <h3>2. Desenho inicial: hipercubo latino</h3>
        <div class="param-grid">
          <label><span>Cenários</span><input data-d="points" value="${s.points ?? 10 * Math.max(1, k)}" inputmode="numeric"></label>
          <label><span>Réplicas por cenário</span><input data-d="replications" value="${s.replications ?? 10}" inputmode="numeric"></label>
          <label><span>Semente</span><input data-d="seed" value="${s.seed ?? 1}" inputmode="numeric"></label>
          <label><span>Duração</span><input data-d="length" value="${s.length ?? 10000}" inputmode="decimal"></label>
          <label><span>Aquecimento</span><input data-d="warmup" value="${s.warmup ?? 1000}" inputmode="decimal"></label>
        </div>
        <p class="muted small">Regra prática: cerca de 10 cenários por parâmetro. Todos os cenários usam as mesmas sementes (números aleatórios comuns).</p>
        <p class="muted small">${tr('Depois deste clique tudo corre sozinho até ao resultado final: gera o desenho, simula os cenários, corre o ciclo sequencial (kriging e melhoria esperada) e escolhe o melhor com', 'After this click everything runs by itself up to the final result: it generates the design, simulates the scenarios, runs the sequential loop (kriging and expected improvement) and picks the best with')} ${sm === 'OCBA' ? 'OCBA' : 'KN'}. ${tr('No fim pode mudar o método de escolha (passo 5) e repetir só essa parte.', 'At the end you can change the selection method (step 5) and repeat only that part.')}</p>
        <div class="row-line"><button type="button" class="btn primary big" data-s="auto" ${errs.length || running ? 'disabled' : ''}>▶ ${tr('Analisar tudo', 'Analyse everything')}</button>
          <button type="button" class="btn" data-s="design" ${errs.length ? 'disabled' : ''}>${tr('Só gerar o desenho (passo a passo)', 'Only generate the design (step by step)')}</button></div>
        <p class="status auto-status">${autoMsg}</p>
        ${sel ? `<p class="best-line final-line">${tr('Resultado final:', 'Final result:')} <strong>${esc(scName(selFinals[sel.best]))}</strong> (${esc(ptLabel(s, sel.systems[sel.best].point))}), ${tr('objetivo', 'objective')} ${fmtNum(sel.systems[sel.best].mean, 3)}, ${tr('escolhido por', 'chosen by')} ${sel.method}.</p>` : ''}
        <div class="design-out"></div>
      </section>
      <div class="report-slot"></div>

      <section class="study-card wide">
        <h3>3. Simular os cenários</h3>
        <div class="row-line"><button type="button" class="btn primary" data-s="run" ${errs.length || !design ? 'disabled' : ''}>${tr('Simular', 'Simulate')} ${design ? design.points.length : ''} ${tr('cenários', 'scenarios')}</button>
          ${running ? '<button type="button" class="btn" data-s="stop">Interromper</button>' : ''}<span class="status study-status"></span></div>
        <div class="result-out"></div>
      </section>

      <section class="study-card wide">
        <h3>4. Ciclo sequencial: kriging estocástico e melhoria esperada</h3>
        <p class="muted small">Ajusta uma superfície (kriging estocástico) aos cenários já simulados, escolhe onde a melhoria esperada é maior (com a probabilidade de cumprir as restrições), simula e repete. Pára quando a melhoria esperada fica abaixo da tolerância em duas iterações seguidas ou se chega ao máximo de cenários. Não é preciso escolher pontos.</p>
        <div class="param-grid">
          <label><span>Cenários por iteração</span><input data-q="batch" value="${s.sequential?.batch ?? 1}" inputmode="numeric"></label>
          <label><span>Máximo de cenários</span><input data-q="maxScenarios" value="${s.sequential?.maxScenarios ?? (s.points ?? 10 * Math.max(1, k)) + 10 * Math.max(1, k)}" inputmode="numeric"></label>
          <label><span>Tolerância (%)</span><input data-q="tolerance" value="${(s.sequential?.tolerance ?? 0.001) * 100}" inputmode="decimal"></label>
        </div>
        <div class="row-line"><button type="button" class="btn primary" data-s="seq" ${!result || running ? 'disabled' : ''}>Iniciar ciclo</button>
          <span class="status seq-status">${result ? '' : 'Simule primeiro o desenho inicial (passo 3).'}</span></div>
        <div class="seq-out"></div>
      </section>

      <section class="study-card wide">
        <h3>5. Escolher o melhor com garantia estatística</h3>
        <p class="muted small">Ficam como finalistas os cenários admissíveis cujo intervalo de confiança se sobrepõe ao do melhor. Depois simulam-se réplicas novas e independentes das anteriores (com números aleatórios comuns entre finalistas). <strong>KN</strong> (Kim e Nelson) acrescenta réplicas uma a uma e elimina os piores até sobrar um, garantindo com probabilidade 1 − α que o escolhido está a menos de δ do verdadeiro melhor. <strong>OCBA</strong> reparte um orçamento fixo de réplicas pelos cenários mais renhidos e indica a probabilidade aproximada de a escolha estar certa.</p>
        <div class="param-grid">
          <label><span>Método</span><select data-r="method"><option value="KN" ${sm === 'KN' ? 'selected' : ''}>KN (zona de indiferença)</option><option value="OCBA" ${sm === 'OCBA' ? 'selected' : ''}>OCBA (orçamento fixo)</option></select></label>
          <label><span>Máximo de finalistas</span><input data-r="finalists" value="${s.selection?.finalists ?? 5}" inputmode="numeric"></label>
          <label><span>Réplicas iniciais (n₀)</span><input data-r="n0" value="${s.selection?.n0 ?? 10}" inputmode="numeric"></label>
          ${sm === 'KN'
            ? `<label><span>Diferença irrelevante δ</span><input data-r="delta" value="${s.selection?.delta ?? defDelta}" inputmode="decimal"></label>
               <label><span>Confiança 1 − α (%)</span><input data-r="alpha" value="${100 - (s.selection?.alpha ?? 0.05) * 100}" inputmode="decimal"></label>`
            : `<label><span>Orçamento total de réplicas</span><input data-r="budget" value="${s.selection?.budget ?? 200}" inputmode="numeric"></label>`}
        </div>
        <div class="row-line"><button type="button" class="btn primary" data-s="select" ${!result || running || !finals.length ? 'disabled' : ''}>Escolher o melhor</button>
          <span class="status sel-status">${!result ? 'Simule primeiro os cenários (passo 3 ou 4).' : finals.length ? `${finals.length} finalistas: ${finals.map((i) => `${esc(scName(i))} (${esc(ptLabel(s, result!.scenarios[i].point))})`).join(' · ')}` : 'Nenhum cenário admissível.'}</span></div>
        <div class="sel-out"></div>
      </section>
      </div>`;

    el.querySelector('.report-slot')!.replaceWith(report.element);
    bindDefinition();
    if (design) renderDesign(s, design);
    if (result) renderResult(s, result);
    el.querySelector('[data-s=design]')!.addEventListener('click', () => {
      design = newDesign(s);
      result = null;
      render();
    });
    el.querySelector('[data-s=run]')!.addEventListener('click', () => void simulate(s));
    el.querySelectorAll('[data-s=stop]').forEach((b) => b.addEventListener('click', () => running?.cancel()));
    el.querySelector('[data-s=seq]')!.addEventListener('click', () => void sequential(s));
    el.querySelector('[data-s=select]')!.addEventListener('click', () => void select(s, finals, defDelta));
    el.querySelector('[data-s=auto]')!.addEventListener('click', () => void auto());
    el.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-r]').forEach((inp) =>
      inp.addEventListener('change', () => {
        const keep = { result, design, seq, iters, initialCount, sel };
        save((st) => {
          const q = (st.selection ??= {});
          const key = inp.dataset.r!;
          if (key === 'method') {
            q.method = inp.value as 'KN' | 'OCBA';
            return;
          }
          const v = Number(inp.value.replace(',', '.'));
          if (!Number.isFinite(v) || v <= 0) return 'Valor inválido.';
          if (key === 'alpha') {
            if (v <= 50 || v >= 100) return 'A confiança tem de estar entre 50 e 100%.';
            q.alpha = (100 - v) / 100;
          } else if (key === 'delta') q.delta = v;
          else if (key === 'n0') {
            if (v < 2) return 'São precisas pelo menos 2 réplicas iniciais.';
            q.n0 = Math.round(v);
          } else q[key as 'budget' | 'finalists'] = Math.max(key === 'finalists' ? 2 : 1, Math.round(v));
        });
        ({ result, design, seq, iters, initialCount, sel } = keep);
        render();
      }),
    );
    if (sel) renderSel(s);
    el.querySelectorAll<HTMLInputElement>('[data-q]').forEach((inp) =>
      inp.addEventListener('change', () => {
        const keep = { result, design, seq, iters, initialCount, sel };
        save((st) => {
          const v = Number(inp.value.replace(',', '.'));
          if (!Number.isFinite(v) || v <= 0) return 'Valor inválido.';
          const q = (st.sequential ??= {});
          if (inp.dataset.q === 'tolerance') q.tolerance = v / 100;
          else q[inp.dataset.q as 'batch' | 'maxScenarios'] = Math.round(v);
        });
        ({ result, design, seq, iters, initialCount, sel } = keep);
        render();
      }),
    );
    if (iters.length) renderSeq(s);
  }

  function bindDefinition(): void {
    const num = (v: string) => Number(v.replace(',', '.'));
    el.querySelectorAll<HTMLTableRowElement>('tr[data-p]').forEach((tr) => {
      const name = tr.dataset.p!;
      const get = (f: string) => tr.querySelector<HTMLInputElement>(`[data-f=${f}]`)!;
      tr.querySelectorAll('input').forEach((inp) =>
        inp.addEventListener('change', () =>
          save((st) => {
            st.factors = st.factors.filter((f) => f.param !== name);
            if (!get('on').checked) return;
            const p = store.model.parameters![name];
            const min = get('min').value.trim() === '' ? p.min ?? p.default : num(get('min').value);
            const max = get('max').value.trim() === '' ? p.max ?? p.default : num(get('max').value);
            const order = Object.keys(store.model.parameters ?? {});
            st.factors.push({ param: name, min, max, integer: get('int').checked || undefined });
            st.factors.sort((a, b) => order.indexOf(a.param) - order.indexOf(b.param));
          }),
        ),
      );
    });
    el.querySelector<HTMLSelectElement>('[data-o=sense]')!.addEventListener('change', (e) => save((st) => void (st.objective.sense = (e.target as HTMLSelectElement).value as 'min' | 'max')));
    el.querySelectorAll<HTMLElement>('[data-t]').forEach((row) => {
      const i = Number(row.dataset.t);
      const f = (x: string) => row.querySelector<HTMLInputElement & HTMLSelectElement>(`[data-t-f=${x}]`)!;
      row.querySelectorAll('input, select').forEach((inp) =>
        inp.addEventListener('change', () =>
          save((st) => {
            const kind = f('kind').value as 'stat' | 'param';
            const changedKind = kind !== st.objective.terms[i].kind;
            const name = changedKind ? (kind === 'param' ? Object.keys(store.model.parameters ?? {})[0] ?? '' : stats[0] ?? '') : f('name').value;
            const w = num(f('w').value);
            if (!Number.isFinite(w)) return 'O peso tem de ser um número.';
            st.objective.terms[i] = { kind, name, weight: w };
          }),
        ),
      );
      row.querySelector('[data-t-del]')!.addEventListener('click', () => save((st) => void st.objective.terms.splice(i, 1)));
    });
    el.querySelectorAll<HTMLElement>('[data-c]').forEach((row) => {
      const i = Number(row.dataset.c);
      const f = (x: string) => row.querySelector<HTMLInputElement & HTMLSelectElement>(`[data-c-f=${x}]`)!;
      row.querySelectorAll('input, select').forEach((inp) =>
        inp.addEventListener('change', () =>
          save((st) => {
            const v = num(f('v').value);
            if (!Number.isFinite(v)) return 'O limite tem de ser um número.';
            st.constraints![i] = { stat: f('stat').value, op: f('op').value as '<=' | '>=', value: v };
          }),
        ),
      );
      row.querySelector('[data-c-del]')!.addEventListener('click', () => save((st) => void st.constraints!.splice(i, 1)));
    });
    el.querySelector('[data-add=term]')!.addEventListener('click', () => save((st) => void st.objective.terms.push({ kind: 'stat', name: stats[0] ?? 'Sistema.TempoEmSistema', weight: 1 })));
    el.querySelector('[data-add=cons]')!.addEventListener('click', () => save((st) => void (st.constraints ??= []).push({ stat: stats[0] ?? 'Sistema.TempoEmSistema', op: '<=', value: 1 })));
    el.querySelectorAll<HTMLInputElement>('[data-d]').forEach((inp) =>
      inp.addEventListener('change', () =>
        save((st) => {
          const v = num(inp.value);
          const f = inp.dataset.d as 'points' | 'replications' | 'seed' | 'length' | 'warmup';
          if (!Number.isFinite(v) || v < 0) return 'Valor inválido.';
          if ((f === 'points' || f === 'replications') && v < 2) return 'Tem de ser pelo menos 2.';
          if (f === 'warmup' && v >= (st.length ?? 10000)) return 'O aquecimento tem de ser menor do que a duração.';
          st[f] = f === 'length' || f === 'warmup' ? v : Math.round(v);
        }),
      ),
    );
  }

  function scatter(points: { x: number; y: number; hw?: number; best?: boolean; tip: string }[], xl: string, yl: string): string {
    const W = 460, H = 280, P = { l: 52, r: 12, t: 12, b: 36 };
    const xs = points.map((p) => p.x), ys = points.flatMap((p) => [p.y - (p.hw ?? 0), p.y + (p.hw ?? 0)]);
    const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
    const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
    const pad = (a: number, b: number) => (b - a || Math.abs(a) || 1) * 0.06;
    const X = (v: number) => P.l + ((v - x0 + pad(x0, x1)) / (x1 - x0 + 2 * pad(x0, x1))) * (W - P.l - P.r);
    const Y = (v: number) => H - P.b - ((v - y0 + pad(y0, y1)) / (y1 - y0 + 2 * pad(y0, y1))) * (H - P.t - P.b);
    const ticks = (a: number, b: number) => [0, 0.25, 0.5, 0.75, 1].map((t) => a + t * (b - a));
    return `<svg class="chart scatter" viewBox="0 0 ${W} ${H}">
      <g class="grid">${ticks(y0, y1).map((v) => `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(v)}" y2="${Y(v)}"/>`).join('')}</g>
      <g class="axis">${ticks(y0, y1).map((v) => `<text x="${P.l - 6}" y="${Y(v) + 4}" text-anchor="end">${fmtNum(v, 2)}</text>`).join('')}
        ${ticks(x0, x1).map((v) => `<text x="${X(v)}" y="${H - 20}" text-anchor="middle">${fmtNum(v, 2)}</text>`).join('')}
        <text x="${(W + P.l) / 2}" y="${H - 4}" text-anchor="middle">${esc(xl)}</text>
        <text x="12" y="${H / 2}" text-anchor="middle" transform="rotate(-90 12 ${H / 2})">${esc(yl)}</text></g>
      ${points.map((p) => (p.hw ? `<line class="ci" x1="${X(p.x)}" x2="${X(p.x)}" y1="${Y(p.y - p.hw)}" y2="${Y(p.y + p.hw)}"/>` : '')).join('')}
      ${points.map((p) => `<circle class="pt${p.best ? ' best' : ''}" cx="${X(p.x)}" cy="${Y(p.y)}" r="${p.best ? 6 : 4.5}"><title>${esc(p.tip)}</title></circle>`).join('')}
    </svg>`;
  }


  function renderDesign(s: StudyDef, d: Design): void {
    const out = el.querySelector<HTMLElement>('.design-out')!;
    const names = s.factors.map((f) => f.param);
    if (!names.includes(axes.x)) axes.x = names[0];
    if (!names.includes(axes.y)) axes.y = names[1] ?? names[0];
    const sel = (a: 'x' | 'y') => `<select data-ax="${a}">${names.map((n) => `<option ${n === axes[a] ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
    out.innerHTML = `
      <p class="small">${d.points.length} cenários · distância mínima ${fmtNum(d.quality.minDistance, 3)} · maior correlação entre parâmetros ${fmtNum(d.quality.maxCorrelation, 3)}</p>
      ${names.length > 1 ? `<div class="row-line small">Eixos: ${sel('x')} × ${sel('y')}</div>` : ''}
      ${scatter(d.points.map((p, i) => ({ x: p[axes.x], y: names.length > 1 ? p[axes.y] : i + 1, tip: `Cenário ${i + 1}: ${ptLabel(s, p)}` })), axes.x, names.length > 1 ? axes.y : 'cenário')}
      <details><summary class="small">Ver os cenários</summary><table class="results compact"><thead><tr><th>#</th>${names.map((n) => `<th>${esc(n)}</th>`).join('')}</tr></thead>
      <tbody>${d.points.map((p, i) => `<tr><td>${i + 1}</td>${s.factors.map((f) => `<td class="num">${fmtNum(p[f.param], f.integer ? 0 : 3)}</td>`).join('')}</tr>`).join('')}</tbody></table></details>`;
    out.querySelectorAll<HTMLSelectElement>('[data-ax]').forEach((x) =>
      x.addEventListener('change', () => {
        axes[x.dataset.ax as 'x' | 'y'] = x.value;
        renderDesign(s, d);
      }),
    );
  }

  async function simulate(s: StudyDef): Promise<boolean> {
    if (!design || running) return false;
    const problems = validateModel(store.model, BASE_LIBRARY);
    if (problems.length) {
      onMessage(`O modelo tem problemas: ${problems[0]}`, true);
      return false;
    }
    const status = () => el.querySelector<HTMLElement>('.study-status');
    reportSimStart(report, s, design.points.length);
    const job = runStudyInWorker(clone(store.model), s, design.points, (d, t) => {
      const st = status();
      if (st) st.textContent = `Cenário ${d} de ${t}…`;
      report.doing('sim', tr(`A simular: cenário ${d} de ${t}…`, `Simulating: scenario ${d} of ${t}…`));
    });
    running = job;
    render();
    status()!.textContent = 'A simular…';
    try {
      result = await job.promise;
      initialCount = result.scenarios.length;
      designBest = result.best >= 0 ? result.scenarios[result.best].summary.mean : NaN;
      report.doing('sim', tr(`Simulados ${initialCount} cenários × ${s.replications ?? 10} réplicas.`, `Simulated ${initialCount} scenarios × ${s.replications ?? 10} replications.`));
      reportSimDone(report, s, result, scName);
      seq = null;
      iters = [];
      sel = null;
      running = null;
      render();
      status()!.className = 'status ok study-status';
      status()!.textContent = `${result.scenarios.length} cenários em ${(result.elapsedMs / 1000).toFixed(1)} s.`;
      return true;
    } catch (e) {
      running = null;
      report.fail('sim', (e as Error).message);
      render();
      status()!.className = 'status error study-status';
      status()!.textContent = (e as Error).message;
      return false;
    }
  }

  async function sequential(s: StudyDef): Promise<boolean> {
    if (!result || running) return false;
    const st = () => el.querySelector<HTMLElement>('.seq-status');
    const base = seq ? seq.scenarios : result.scenarios.slice(0, initialCount || result.scenarios.length);
    if (!seq) iters = [];
    const opts = {
      batch: s.sequential?.batch ?? 1,
      maxScenarios: s.sequential?.maxScenarios ?? (s.points ?? 10 * s.factors.length) + 10 * s.factors.length,
      tolerance: s.sequential?.tolerance ?? 0.001,
    };
    reportSeqStart(report, base.length, opts.maxScenarios);
    const job = runSequentialInWorker(clone(store.model), s, base, opts, (_d, _t, info) => {
      if (!info) return;
      iters.push(info);
      reportSeqIter(report, s, info);
      renderSeq(s);
      const x = st();
      if (x) x.textContent = `Iteração ${info.iteration}: ${info.scenarios + info.added.length} cenários…`;
    });
    running = job;
    render();
    st()!.innerHTML = 'A ajustar o kriging… <button type="button" class="btn" data-s="stop2">Interromper</button>';
    st()!.querySelector('[data-s=stop2]')!.addEventListener('click', () => job.cancel());
    try {
      seq = await job.promise;
      iters = seq.iterations;
      result = seq;
      report.doing('seq', tr(`${seq.iterations.length} iterações; ${seq.scenarios.length} cenários simulados no total.`, `${seq.iterations.length} iterations; ${seq.scenarios.length} scenarios simulated in total.`));
      reportSeqDone(report, s, seq, initialCount, designBest, scName);
      sel = null;
      running = null;
      render();
      st()!.className = 'status ok seq-status';
      st()!.textContent = `${seq.stopReason} ${seq.scenarios.length} cenários no total, ${(seq.elapsedMs / 1000).toFixed(1)} s.`;
      return true;
    } catch (e) {
      running = null;
      report.fail('seq', (e as Error).message);
      render();
      st()!.className = 'status error seq-status';
      st()!.textContent = (e as Error).message;
      return false;
    }
  }

  async function select(s: StudyDef, finals: number[], defDelta: number): Promise<boolean> {
    if (!result || running || !finals.length) return false;
    selFinals = finals;
    const st = () => el.querySelector<HTMLElement>('.sel-status');
    const method = s.selection?.method ?? 'KN';
    const opts = { method, delta: s.selection?.delta ?? defDelta, alpha: s.selection?.alpha ?? 0.05, n0: s.selection?.n0 ?? 10, budget: s.selection?.budget ?? 200 };
    selDelta = opts.delta;
    const points = finals.map((i) => result!.scenarios[i].point);
    reportSelStart(report, finals, opts, scName);
    const job = runSelectionInWorker(clone(store.model), s, points, opts, (d, t) => {
      const x = st()?.querySelector('span');
      if (x) x.textContent = method === 'KN' ? `Réplica ${d}: ${t} em competição…` : `${d} de ${t} réplicas…`;
      report.doing('sel', method === 'KN' ? tr(`Réplica ${d}: ${t} finalistas ainda em competição…`, `Replication ${d}: ${t} finalists still competing…`) : tr(`${d} de ${t} réplicas…`, `${d} of ${t} replications…`));
    });
    running = job;
    sel = null;
    render();
    st()!.innerHTML = '<span>A simular…</span> <button type="button" class="btn" data-s="stop3">Interromper</button>';
    st()!.querySelector('[data-s=stop3]')!.addEventListener('click', () => job.cancel());
    try {
      sel = await job.promise;
      running = null;
      report.doing('sel', tr(`${sel.totalReplications} réplicas novas simuladas.`, `${sel.totalReplications} new replications simulated.`));
      reportSelDone(report, sel, finals, scName);
      reportFinal(report, store.model, s, result, sel, finals, { initialCount: initialCount || result.scenarios.length, sequential: !!seq, delta: opts.delta }, scName);
      render();
      st()!.className = 'status ok sel-status';
      st()!.textContent = `${sel.totalReplications} réplicas em ${(sel.elapsedMs / 1000).toFixed(1)} s.`;
      return true;
    } catch (e) {
      running = null;
      report.fail('sel', (e as Error).message);
      render();
      st()!.className = 'status error sel-status';
      st()!.textContent = (e as Error).message;
      return false;
    }
  }

  /** Análise automática: desenho → simulação → ciclo sequencial → escolha do melhor. */
  async function auto(): Promise<void> {
    const s = study();
    const say = (m: string) => {
      autoMsg = m;
      const x = el.querySelector<HTMLElement>('.auto-status');
      if (x) x.textContent = m;
    };
    say('1/4 A gerar o desenho…');
    design = newDesign(s);
    result = null;
    seq = null;
    iters = [];
    sel = null;
    render();
    say('2/4 A simular os cenários do desenho…');
    if (!(await simulate(s))) return say('Parou na simulação dos cenários (ver passo 3).');
    say('3/4 Ciclo sequencial (kriging e melhoria esperada)…');
    if (!(await sequential(s))) return say('Parou no ciclo sequencial (ver passo 4).');
    const finals = pickFinalists(s, result!.scenarios, s.selection?.finalists ?? 5);
    if (!finals.length) return say('Nenhum cenário cumpre as restrições.');
    const b = result!.best >= 0 ? result!.scenarios[result!.best].summary.mean : 0;
    say(`4/4 A escolher o melhor entre ${finals.length} finalistas…`);
    if (!(await select(s, finals, Number((Math.abs(b) * 0.01 || 0.01).toPrecision(2))))) return say('Parou na escolha do melhor (ver passo 5).');
    say(`Concluída: ${result!.scenarios.length} cenários simulados.`);
    render();
    el.querySelector('.final-line')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function renderSel(s: StudyDef): void {
    const out = el.querySelector<HTMLElement>('.sel-out');
    if (!out || !sel) return;
    const r = sel;
    const b = r.systems[r.best];
    const order = r.systems.map((_, i) => i).sort((a, c) => (a === r.best ? -1 : c === r.best ? 1 : (s.objective.sense === 'min' ? 1 : -1) * (r.systems[a].mean - r.systems[c].mean)));
    const conf = r.method === 'KN'
      ? `Com confiança de ${fmtNum(100 - (s.selection?.alpha ?? 0.05) * 100, 1)}%, este cenário está a menos de δ = ${fmtNum(selDelta, 3)} do melhor dos finalistas.`
      : `Probabilidade aproximada de a escolha estar certa: ${fmtNum((r.pcs ?? 0) * 100, 1)}%.`;
    out.innerHTML = `
      <p class="best-line">${tr('Escolhido:', 'Chosen:')} <strong>${esc(scName(selFinals[r.best]))}</strong> (${esc(ptLabel(s, b.point))}), ${tr('objetivo', 'objective')} ${fmtNum(b.mean, 3)} (${b.n} ${tr('réplicas novas', 'new replications')}).</p>
      <p class="muted small">${conf}</p>
      <table class="results compact"><thead><tr><th>Finalista</th><th>Objetivo médio</th><th>Desvio-padrão</th><th>Réplicas</th>${r.method === 'KN' ? '<th>Resultado</th>' : ''}</tr></thead><tbody>
        ${order.map((i) => {
          const x = r.systems[i];
          return `<tr class="${i === r.best ? 'best' : ''}"><td><strong>${esc(scName(selFinals[i]))}</strong><br><span class="muted small">${esc(ptLabel(s, x.point))}</span></td><td class="num">${fmtNum(x.mean, 3)}</td><td class="num">${fmtNum(x.std, 3)}</td><td class="num">${x.n}</td>${r.method === 'KN' ? `<td>${x.eliminatedAt !== undefined ? `eliminado na réplica ${x.eliminatedAt}` : i === r.best ? 'escolhido' : 'em competição (limite de réplicas)'}</td>` : ''}</tr>`;
        }).join('')}
      </tbody></table>
      <div class="row-btns"><button type="button" class="btn small-btn" data-s="apply2">Usar o escolhido nos parâmetros do modelo</button></div>`;
    out.querySelector('[data-s=apply2]')!.addEventListener('click', () => {
      store.edit((m) => {
        for (const [k, v] of Object.entries(b.point)) if (m.parameters?.[k]) m.parameters[k].default = v;
      });
      onMessage('Os parâmetros do modelo passaram a ter os valores do cenário escolhido.');
    });
  }

  function renderSeq(s: StudyDef): void {
    const out = el.querySelector<HTMLElement>('.seq-out');
    if (!out) return;
    const sign = s.objective.sense === 'min' ? 1 : -1;
    let surface = '';
    if (seq?.fit && seq.scenarios.length >= 2) {
      const k = objectiveSurface(s, seq.scenarios, seq.fit);
      const names = s.factors.map((f) => f.param);
      if (!names.includes(axes.x)) axes.x = names[0];
      const fx = s.factors.find((f) => f.param === axes.x)!;
      const bestP = seq.best >= 0 ? seq.scenarios[seq.best].point : seq.scenarios[0].point;
      const grid = Array.from({ length: 61 }, (_, i) => fx.min + (i / 60) * (fx.max - fx.min));
      const pred = grid.map((v) => {
        const u = s.factors.map((f) => ((f.param === fx.param ? v : bestP[f.param]) - f.min) / (f.max - f.min));
        const p = k.predict(u);
        return { x: v, m: sign * p.mean, h: 1.96 * Math.sqrt(p.mse) };
      });
      const pts = seq.scenarios.map((sc, i) => ({ x: sc.point[fx.param], y: sc.summary.mean, h: sc.summary.halfWidth, best: i === seq!.best, seqPt: i >= initialCount }));
      const W = 560, H = 290, P = { l: 52, r: 12, t: 12, b: 36 };
      const ys = [...pred.flatMap((p) => [p.m - p.h, p.m + p.h]), ...pts.flatMap((p) => [p.y - p.h, p.y + p.h])];
      const y0 = Math.min(...ys), y1 = Math.max(...ys);
      const X = (v: number) => P.l + ((v - fx.min) / (fx.max - fx.min || 1)) * (W - P.l - P.r);
      const Y = (v: number) => H - P.b - ((v - y0) / (y1 - y0 || 1)) * (H - P.t - P.b);
      const tk = [0, 0.25, 0.5, 0.75, 1];
      const band = `M${pred.map((p) => `${X(p.x)},${Y(p.m + p.h)}`).join('L')}L${[...pred].reverse().map((p) => `${X(p.x)},${Y(p.m - p.h)}`).join('L')}Z`;
      surface = `
        <h4>Superfície estimada ${names.length > 1 ? `(corte pelo melhor cenário, com os outros parâmetros fixos)` : ''}</h4>
        ${names.length > 1 ? `<div class="row-line small">Parâmetro no eixo: <select data-ax2>${names.map((n) => `<option ${n === axes.x ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>` : ''}
        <div class="chart-legend"><span><i class="sw sw-mean"></i>Previsão do kriging ± 95%</span><span><i class="sw sw-welch"></i>Cenários do ciclo</span><span><i class="sw sw-rep"></i>Desenho inicial</span></div>
        <svg class="chart scatter" viewBox="0 0 ${W} ${H}">
          <g class="grid">${tk.map((t) => `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(y0 + t * (y1 - y0))}" y2="${Y(y0 + t * (y1 - y0))}"/>`).join('')}</g>
          <g class="axis">${tk.map((t) => `<text x="${P.l - 6}" y="${Y(y0 + t * (y1 - y0)) + 4}" text-anchor="end">${fmtNum(y0 + t * (y1 - y0), 2)}</text>`).join('')}
            ${tk.map((t) => `<text x="${X(fx.min + t * (fx.max - fx.min))}" y="${H - 20}" text-anchor="middle">${fmtNum(fx.min + t * (fx.max - fx.min), 2)}</text>`).join('')}
            <text x="${(W + P.l) / 2}" y="${H - 4}" text-anchor="middle">${esc(fx.param)}</text></g>
          <path class="band" d="${band}"/>
          <path class="mean" d="M${pred.map((p) => `${X(p.x)},${Y(p.m)}`).join('L')}"/>
          ${pts.map((p) => `<line class="ci" x1="${X(p.x)}" x2="${X(p.x)}" y1="${Y(p.y - p.h)}" y2="${Y(p.y + p.h)}"/>`).join('')}
          ${pts.map((p) => `<circle class="pt${p.seqPt ? ' seq' : ' init'}${p.best ? ' best' : ''}" cx="${X(p.x)}" cy="${Y(p.y)}" r="${p.best ? 6 : 4.5}"><title>${esc(fx.param)} = ${fmtNum(p.x, 3)}: ${fmtNum(p.y, 3)}</title></circle>`).join('')}
        </svg>`;
    }
    out.innerHTML = `
      ${iters.length ? `<table class="results compact"><thead><tr><th>Iteração</th><th>Cenários</th><th>Maior melhoria esperada</th><th>Melhor previsto</th><th>Novos cenários</th></tr></thead><tbody>
        ${iters.map((i) => `<tr><td>${i.iteration}</td><td class="num">${i.scenarios}</td><td class="num">${fmtNum(i.maxEI, 4)}</td><td class="num">${fmtNum(i.best, 3)}</td><td class="small">${i.added.map((p) => esc(ptLabel(s, p))).join('<br>') || '—'}</td></tr>`).join('')}
      </tbody></table>` : ''}
      ${surface}`;
    out.querySelector<HTMLSelectElement>('[data-ax2]')?.addEventListener('change', (e) => {
      axes.x = (e.target as HTMLSelectElement).value;
      renderSeq(s);
    });
  }

  function renderResult(s: StudyDef, r: StudyResult): void {
    const out = el.querySelector<HTMLElement>('.result-out')!;
    const sign = s.objective.sense === 'min' ? 1 : -1;
    const order = r.scenarios.map((_, i) => i).sort((a, b) => {
      const fa = r.scenarios[a].feasible ? 0 : 1, fb = r.scenarios[b].feasible ? 0 : 1;
      return fa - fb || sign * (r.scenarios[a].summary.mean - r.scenarios[b].summary.mean);
    });
    const consStats = [...new Set((s.constraints ?? []).map((c) => c.stat))];
    const names = s.factors.map((f) => f.param);
    if (!names.includes(axes.x)) axes.x = names[0];
    const best = r.best >= 0 ? r.scenarios[r.best] : null;
    out.innerHTML = `
      ${best ? `<p class="best-line">${tr('Melhor cenário simulado:', 'Best simulated scenario:')} <strong>${esc(scName(r.best))}</strong> (${esc(ptLabel(s, best.point))}), ${tr('objetivo', 'objective')} ${fmtNum(best.summary.mean, 3)} ± ${fmtNum(best.summary.halfWidth, 3)}.</p>` : '<p class="status error">Nenhum cenário cumpre as restrições.</p>'}
      <p class="muted small">${seq ? 'É o melhor cenário simulado (desenho inicial e ciclo sequencial).' : 'É o melhor entre os cenários do desenho, não necessariamente o ótimo. O ciclo sequencial (passo 4) procura melhor.'} Para escolher com garantia estatística, use o passo 5.</p>
      <div class="row-line small">Objetivo em função de <select data-ax="x">${names.map((n) => `<option ${n === axes.x ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
      ${scatter(r.scenarios.map((sc, i) => ({ x: sc.point[axes.x], y: sc.summary.mean, hw: sc.summary.halfWidth, best: i === r.best, tip: `${scName(i)}: ${ptLabel(s, sc.point)}\n${tr('Objetivo', 'Objective')} ${fmtNum(sc.summary.mean, 3)} ± ${fmtNum(sc.summary.halfWidth, 3)}${sc.feasible ? '' : tr(' (não admissível)', ' (not feasible)')}` })), axes.x, tr('objetivo', 'objective'))}
      <table class="results compact study-results"><thead><tr><th>Cenário</th>${names.map((n) => `<th>${esc(n)}</th>`).join('')}<th>Objetivo</th><th>± IC 95%</th>${consStats.map((c) => `<th>${esc(c)}</th>`).join('')}<th>Admissível</th></tr></thead>
      <tbody>${order
        .map((i) => {
          const sc = r.scenarios[i];
          return `<tr class="${i === r.best ? 'best' : ''}"><td>${esc(scName(i))}${initialCount && i >= initialCount ? ' <span class="badge-seq">ciclo</span>' : ''}</td>${s.factors.map((f) => `<td class="num">${fmtNum(sc.point[f.param], f.integer ? 0 : 3)}</td>`).join('')}
          <td class="num">${fmtNum(sc.summary.mean, 3)}</td><td class="num">${fmtNum(sc.summary.halfWidth, 3)}</td>
          ${consStats.map((c) => `<td class="num">${fmtNum(sc.stats[c]?.mean ?? NaN, 3)}</td>`).join('')}<td>${sc.feasible ? 'sim' : 'não'}</td></tr>`;
        })
        .join('')}</tbody></table>
      <div class="row-btns"><button type="button" class="btn small-btn" data-s="csv">Exportar (CSV)</button>
      ${best ? '<button type="button" class="btn small-btn" data-s="apply">Usar o melhor nos parâmetros do modelo</button>' : ''}</div>`;
    out.querySelector<HTMLSelectElement>('[data-ax=x]')!.addEventListener('change', (e) => {
      axes.x = (e.target as HTMLSelectElement).value;
      renderResult(s, r);
    });
    out.querySelector('[data-s=csv]')!.addEventListener('click', () => {
      const head = ['Cenario', ...names, 'Objetivo', 'MeiaAmplitude', ...consStats, 'Admissivel'];
      const rows = r.scenarios.map((sc, i) => [i + 1, ...names.map((n) => sc.point[n]), sc.summary.mean, sc.summary.halfWidth, ...consStats.map((c) => sc.stats[c]?.mean ?? ''), sc.feasible ? 1 : 0].map((x) => String(x).replace('.', ',')).join(';'));
      download(`${store.model.name.replace(/[^\p{L}\p{N}_-]+/gu, '_')}-cenarios.csv`, [head.join(';'), ...rows].join('\n'), 'text/csv');
    });
    out.querySelector('[data-s=apply]')?.addEventListener('click', () => {
      store.edit((m) => {
        for (const [k, v] of Object.entries(best!.point)) if (m.parameters?.[k]) m.parameters[k].default = v;
      });
      onMessage('Os parâmetros do modelo passaram a ter os valores do melhor cenário.');
    });
  }

  store.subscribe(() => {
    if (active && !running) render();
  });
  return {
    element: el,
    setActive(on: boolean) {
      active = on;
      el.hidden = !on;
      if (on) render();
    },
  };
}
