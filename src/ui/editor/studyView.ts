/**
 * Decisão autónoma: definição do problema, desenho em hipercubo latino, simulação dos cenários,
 * ciclo sequencial e escolha do melhor. Corre tudo seguido (processo autónomo) ou um passo de cada
 * vez (processo passo-a-passo), em que só o botão do passo seguinte está disponível (studyFlow.ts).
 */
import { tr } from '../../app/i18n';
import type { EditorStore } from '../../app/editorStore';
import { runSelectionInWorker, runSequentialInWorker, runStudyInWorker } from '../../app/runner';
import { STUDY_STEPS, modelFingerprint, studyFlow, type FlowState, type RunStep, type StudyStep } from '../../app/studyFlow';
import {
  BASE_LIBRARY,
  defaultStudy,
  makeDesign,
  objectiveSurface,
  pickFinalists,
  runReplication,
  suggestRange,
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
  /** Processo autónomo a decorrer (também entre dois passos). */
  let auto = false;
  /** Passo a correr neste momento. */
  let runningStep: RunStep | null = null;
  /** Problema e desenho tal como estavam no arranque: a análise usa-os até ao fim. */
  let frozen: StudyDef | null = null;
  let frozenModel = '';
  /** As definições da escolha mudaram depois de escolher. */
  let selOutdated = false;
  /** À espera da confirmação de "Reiniciar processo de análise". */
  let confirmReset = false;
  /** Último estado de cada passo (progresso, resumo ou erro). */
  let msgs: Partial<Record<RunStep, { text: string; cls: '' | 'ok' | 'error' }>> = {};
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

  const stepName = (x: StudyStep) =>
    ({
      problem: tr('1. Problema', '1. Problem'),
      design: tr('2. Desenho inicial', '2. Initial design'),
      sim: tr('3. Simular os cenários', '3. Simulate the scenarios'),
      seq: tr('4. Ciclo sequencial', '4. Sequential loop'),
      sel: tr('5. Escolher o melhor', '5. Pick the best'),
    })[x];
  /** Mostra o progresso no próprio passo e na barra de cima, sem redesenhar a vista. */
  const progress = (step: RunStep, text: string) => {
    msgs[step] = { text, cls: '' };
    el.querySelectorAll<HTMLElement>(`[data-msg=${step}]`).forEach((x) => (x.textContent = text));
  };
  /** Apaga os resultados e o relatório e volta ao passo 1. O problema e as definições ficam. */
  const reset = () => {
    design = null;
    result = null;
    seq = null;
    iters = [];
    initialCount = 0;
    sel = null;
    selFinals = [];
    selOutdated = false;
    frozen = null;
    confirmReset = false;
    msgs = {};
    report.reset();
    render();
    el.scrollTop = 0;
  };
  /** Arranca a análise: fixa o problema e o desenho e gera os cenários. */
  const start = (s: StudyDef) => {
    frozen = clone(s);
    frozenModel = modelFingerprint(store.model, s);
    msgs = {};
    design = newDesign(s);
  };

  const study = (): StudyDef => {
    const s = clone(store.model.study ?? defaultStudy());
    return frozen ? { ...clone(frozen), sequential: s.sequential, selection: s.selection } : s;
  };
  const save = (fn: (s: StudyDef) => string | void) => {
    const err = store.edit((m) => {
      const s = study();
      const e = fn(s);
      if (e) return e;
      // durante a análise só mudam as definições dos passos 4 e 5; o problema do modelo fica como está
      m.study = frozen ? { ...(m.study ?? defaultStudy()), sequential: s.sequential, selection: s.selection } : s;
    });
    if (err) onMessage(err, true);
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
    const errs = frozen ? [] : validateStudy(m, s);
    const modelChanged = !!frozen && modelFingerprint(m, s) !== frozenModel;
    const flow = studyFlow({
      problemErrors: errs.length > 0,
      hasDesign: !!design,
      hasSim: !!result,
      hasSeq: !!seq,
      hasSel: !!sel,
      selOutdated,
      running: runningStep,
      auto,
      modelChanged,
      hasFinalists: finals.length > 0,
    });
    /** Etiqueta ao lado do título de cada passo. */
    const tag = (x: StudyStep) => {
      const st = flow.steps[x];
      if (!flow.started) return '';
      const txt = { done: tr('Concluído', 'Done'), next: tr('Passo seguinte', 'Next step'), run: tr('A correr', 'Running'), wait: tr('A aguardar', 'Waiting') }[st];
      return `<span class="step-tag ${st}">${txt}</span>`;
    };
    const status = (x: RunStep, fallback: string) =>
      `<span class="status ${msgs[x]?.cls ?? ''}" data-msg="${x}">${msgs[x] ? esc(msgs[x]!.text) : fallback}</span>`;
    const lockNote = flow.started ? `<p class="lock-note small">${tr('Bloqueado durante a análise. Para mudar, use "Reiniciar processo de análise".', 'Locked during the analysis. To change it, use "Restart analysis process".')}</p>` : '';
    const runBtn = (x: RunStep, label: string) => `<button type="button" class="btn ${flow.next === x ? 'primary' : ''}" data-s="${x}" ${flow.next === x ? '' : 'disabled'}>${label}</button>`;

    el.innerHTML = `
      ${guideBar(flow, errs.length > 0, modelChanged)}
      <div class="study-cols">
      <section class="study-card" data-card="problem">
        <h3>1. Problema ${tag('problem')}</h3>
        ${lockNote}
        <fieldset class="plain-set" ${flow.started ? 'disabled' : ''}>
        <h4>Parâmetros a variar</h4>
        ${params.length ? `<p class="muted small">${tr('Escolha os parâmetros e o intervalo a experimentar em cada um. Ao escolher um parâmetro sem intervalo, a app sugere de metade ao dobro do valor atual.', 'Choose the parameters and the range to try for each one. When you choose a parameter without a range, the app suggests from half to double the current value.')}</p>` : ''}
        ${params.length === 0 ? '<p class="muted small">O modelo não tem parâmetros. Crie-os no separador Modelo e use-os nas propriedades dos blocos.</p>' : ''}
        <table class="study-table"><thead><tr><th></th><th>Parâmetro</th><th>Mínimo</th><th>Máximo</th><th>Inteiro</th></tr></thead><tbody>
        ${params
          .map(([n, p]) => {
            const f = s.factors.find((x) => x.param === n);
            const on = !!f;
            const r = f ?? s.ranges?.[n];
            return `<tr data-p="${esc(n)}"><td><input type="checkbox" data-f="on" ${on ? 'checked' : ''}></td><td>${esc(n)}<br><span class="muted small">atual ${fmtNum(p.default, 3)}</span></td>
              <td><input data-f="min" inputmode="decimal" value="${r?.min ?? ''}" ${on ? '' : 'disabled'}></td>
              <td><input data-f="max" inputmode="decimal" value="${r?.max ?? ''}" ${on ? '' : 'disabled'}></td>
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
        </fieldset>
        ${errs.length ? `<p class="status error small">${errs.map(esc).join('<br>')}</p>` : ''}
      </section>

      <section class="study-card" data-card="design">
        <h3>2. Desenho inicial: hipercubo latino ${tag('design')}</h3>
        ${lockNote}
        <fieldset class="plain-set" ${flow.started ? 'disabled' : ''}><div class="param-grid">
          <label><span>Cenários</span><input data-d="points" value="${s.points ?? 10 * Math.max(1, k)}" inputmode="numeric"></label>
          <label><span>Réplicas por cenário</span><input data-d="replications" value="${s.replications ?? 10}" inputmode="numeric"></label>
          <label><span>Semente</span><input data-d="seed" value="${s.seed ?? 1}" inputmode="numeric"></label>
          <label><span>Duração</span><input data-d="length" value="${s.length ?? 10000}" inputmode="decimal"></label>
          <label><span>Aquecimento</span><input data-d="warmup" value="${s.warmup ?? 1000}" inputmode="decimal"></label>
        </div></fieldset>
        <p class="muted small">Regra prática: cerca de 10 cenários por parâmetro. Todos os cenários usam as mesmas sementes (números aleatórios comuns).</p>
        <div class="start-choices">
          <div><button type="button" class="btn primary big" data-s="auto" ${flow.canStart ? '' : 'disabled'}>▶ ${tr('Processo autónomo', 'Autonomous process')}</button>
            <p class="muted small">${tr('Faz tudo seguido até à recomendação final, com a escolha por', 'Does everything in one go up to the final recommendation, choosing with')} ${sm}.</p></div>
          <div><button type="button" class="btn big" data-s="design" ${flow.canStart ? '' : 'disabled'}>${tr('Processo passo-a-passo', 'Step-by-step process')}</button>
            <p class="muted small">${tr('Gera o desenho e pára. Depois avança um passo de cada vez, com tempo para ver cada resultado.', 'Generates the design and stops. Then you move one step at a time, with time to look at each result.')}</p></div>
        </div>
        ${sel ? `<p class="best-line final-line">${tr('Resultado final:', 'Final result:')} <strong>${esc(scName(selFinals[sel.best]))}</strong> (${esc(ptLabel(s, sel.systems[sel.best].point))}), ${tr('objetivo', 'objective')} ${fmtNum(sel.systems[sel.best].mean, 3)}, ${tr('escolhido por', 'chosen by')} ${sel.method}.</p>` : ''}
        <div class="design-out"></div>
      </section>
      <div class="report-slot"></div>

      <section class="study-card wide ${flow.steps.sim}" data-card="sim">
        <h3>3. Simular os cenários ${tag('sim')}</h3>
        <div class="row-line">${runBtn('sim', `${tr('Simular', 'Simulate')} ${design ? design.points.length : ''} ${tr('cenários', 'scenarios')}`)}
          ${status('sim', design ? '' : tr('Disponível depois do passo 2.', 'Available after step 2.'))}</div>
        <div class="result-out"></div>
      </section>

      <section class="study-card wide ${flow.steps.seq}" data-card="seq">
        <h3>4. Ciclo sequencial: kriging estocástico e melhoria esperada ${tag('seq')}</h3>
        <p class="muted small">Ajusta uma superfície (kriging estocástico) aos cenários já simulados, escolhe onde a melhoria esperada é maior (com a probabilidade de cumprir as restrições), simula e repete. Pára quando a melhoria esperada fica abaixo da tolerância em duas iterações seguidas ou se chega ao máximo de cenários. Não é preciso escolher pontos.</p>
        <fieldset class="plain-set" ${seq || flow.busy || modelChanged ? 'disabled' : ''}><div class="param-grid">
          <label><span>Cenários por iteração</span><input data-q="batch" value="${s.sequential?.batch ?? 1}" inputmode="numeric"></label>
          <label><span>Máximo de cenários</span><input data-q="maxScenarios" value="${s.sequential?.maxScenarios ?? (s.points ?? 10 * Math.max(1, k)) + 10 * Math.max(1, k)}" inputmode="numeric"></label>
          <label><span>Tolerância (%)</span><input data-q="tolerance" value="${(s.sequential?.tolerance ?? 0.001) * 100}" inputmode="decimal"></label>
        </div></fieldset>
        <div class="row-line">${runBtn('seq', tr('Iniciar ciclo', 'Start loop'))}
          ${status('seq', result ? '' : tr('Disponível depois do passo 3.', 'Available after step 3.'))}</div>
        <div class="seq-out"></div>
      </section>

      <section class="study-card wide ${flow.steps.sel}" data-card="sel">
        <h3>5. Escolher o melhor com garantia estatística ${tag('sel')}</h3>
        <p class="muted small">Ficam como finalistas os cenários admissíveis cujo intervalo de confiança se sobrepõe ao do melhor. Depois simulam-se réplicas novas e independentes das anteriores (com números aleatórios comuns entre finalistas). <strong>KN</strong> (Kim e Nelson) acrescenta réplicas uma a uma e elimina os piores até sobrar um, garantindo com probabilidade 1 − α que o escolhido está a menos de δ do verdadeiro melhor. <strong>OCBA</strong> reparte um orçamento fixo de réplicas pelos cenários mais renhidos e indica a probabilidade aproximada de a escolha estar certa.</p>
        <fieldset class="plain-set" ${flow.busy || modelChanged ? 'disabled' : ''}><div class="param-grid">
          <label><span>Método</span><select data-r="method"><option value="KN" ${sm === 'KN' ? 'selected' : ''}>KN (zona de indiferença)</option><option value="OCBA" ${sm === 'OCBA' ? 'selected' : ''}>OCBA (orçamento fixo)</option></select></label>
          <label><span>Máximo de finalistas</span><input data-r="finalists" value="${s.selection?.finalists ?? 5}" inputmode="numeric"></label>
          <label><span>Réplicas iniciais (n₀)</span><input data-r="n0" value="${s.selection?.n0 ?? 10}" inputmode="numeric"></label>
          ${sm === 'KN'
            ? `<label><span>Diferença irrelevante δ</span><input data-r="delta" value="${s.selection?.delta ?? defDelta}" inputmode="decimal"></label>
               <label><span>Confiança 1 − α (%)</span><input data-r="alpha" value="${100 - (s.selection?.alpha ?? 0.05) * 100}" inputmode="decimal"></label>`
            : `<label><span>Orçamento total de réplicas</span><input data-r="budget" value="${s.selection?.budget ?? 200}" inputmode="numeric"></label>`}
        </div></fieldset>
        <div class="row-line">${runBtn('sel', sel ? tr('Repetir a escolha', 'Repeat the choice') : tr('Escolher o melhor', 'Pick the best'))}
          ${status(
            'sel',
            !seq
              ? tr('Disponível depois do passo 4.', 'Available after step 4.')
              : finals.length
                ? `${finals.length} ${tr('finalistas', 'finalists')}: ${finals.map((i) => `${esc(scName(i))} (${esc(ptLabel(s, result!.scenarios[i].point))})`).join(' · ')}`
                : tr('Nenhum cenário admissível.', 'No feasible scenario.'),
          )}</div>
        ${sel && !flow.busy && !modelChanged ? `<p class="muted small">${selOutdated ? tr('As definições mudaram: o resultado em baixo ainda é o da escolha anterior.', 'The settings changed: the result below is still from the previous choice.') : tr('Para repetir só a escolha, mude o método ou outra definição deste passo.', 'To repeat only the choice, change the method or another setting of this step.')}</p>` : ''}
        <div class="sel-out"></div>
      </section>
      </div>`;

    el.querySelector('.report-slot')!.replaceWith(report.element);
    bindDefinition();
    if (design) renderDesign(s, design);
    if (result) renderResult(s, result);
    const on = (q: string, fn: () => void) => el.querySelectorAll(q).forEach((b) => b.addEventListener('click', fn));
    on('[data-s=design]', () => {
      start(s);
      render();
    });
    on('[data-s=sim]', () => void simulate(s));
    on('[data-s=seq]', () => void sequential(s));
    on('[data-s=sel]', () => void select(s, finals, defDelta));
    on('[data-s=auto]', () => void runAll(s));
    on('[data-g=stop]', () => running?.cancel());
    on('[data-g=reset]', () => {
      // Só pede confirmação quando há simulações feitas para perder
      if (!result) return reset();
      confirmReset = true;
      render();
      el.querySelector<HTMLElement>('[data-g=reset-yes]')?.focus();
    });
    on('[data-g=reset-yes]', reset);
    on('[data-g=reset-no]', () => {
      confirmReset = false;
      render();
    });
    el.querySelectorAll<HTMLElement>('[data-goto]').forEach((b) =>
      b.addEventListener('click', () => el.querySelector(`[data-card=${b.dataset.goto}]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })),
    );
    el.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-r]').forEach((inp) =>
      inp.addEventListener('change', () => {
        const before = JSON.stringify(study().selection ?? {});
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
        if (sel && JSON.stringify(study().selection ?? {}) !== before) {
          selOutdated = true;
          delete msgs.sel;
          render();
        }
      }),
    );
    if (sel) renderSel(s);
    el.querySelectorAll<HTMLInputElement>('[data-q]').forEach((inp) =>
      inp.addEventListener('change', () => {
        save((st) => {
          const v = Number(inp.value.replace(',', '.'));
          if (!Number.isFinite(v) || v <= 0) return 'Valor inválido.';
          const q = (st.sequential ??= {});
          if (inp.dataset.q === 'tolerance') q.tolerance = v / 100;
          else q[inp.dataset.q as 'batch' | 'maxScenarios'] = Math.round(v);
        });
      }),
    );
    if (iters.length) renderSeq(s);
  }

  /** Barra fixa no topo: os cinco passos, o que fazer a seguir e o reinício. */
  function guideBar(f: FlowState, problemErrors: boolean, modelChanged: boolean): string {
    const short: Record<StudyStep, string> = {
      problem: tr('Problema', 'Problem'),
      design: tr('Desenho', 'Design'),
      sim: tr('Simulação', 'Simulation'),
      seq: tr('Ciclo', 'Loop'),
      sel: tr('Escolha', 'Choice'),
    };
    const word = { done: tr('concluído', 'done'), next: tr('passo seguinte', 'next step'), run: tr('a correr', 'running'), wait: tr('a aguardar', 'waiting') };
    const link = (x: StudyStep) => `<button type="button" class="link-btn" data-goto="${x}">${stepName(x)}</button>`;
    let msg: string;
    if (confirmReset) msg = tr('Reiniciar apaga os resultados e o relatório. O problema e as definições ficam.', 'Restarting deletes the results and the report. The problem and the settings are kept.');
    else if (f.busy) msg = `${runningStep ? `${tr('A correr:', 'Running:')} <strong>${stepName(runningStep)}</strong>. <span data-msg="${runningStep}">${esc(msgs[runningStep]?.text ?? '')}</span>` : tr('A preparar o passo seguinte…', 'Preparing the next step…')}`;
    else if (modelChanged) msg = `<span class="warn-text">${tr('O modelo mudou desde o início desta análise. Reinicie o processo para analisar o modelo atual.', 'The model changed since this analysis started. Restart the process to analyse the current model.')}</span>`;
    else if (f.noFeasible) msg = `<span class="warn-text">${tr('Nenhum cenário cumpre as restrições. Reinicie o processo e reveja as restrições ou os intervalos.', 'No scenario meets the constraints. Restart the process and review the constraints or the ranges.')}</span>`;
    else if (f.finished) msg = `${tr('Análise concluída. Veja a escolha em', 'Analysis finished. See the choice in')} ${link('sel')}.`;
    else if (f.next) msg = `${tr('Passo seguinte:', 'Next step:')} ${link(f.next)}`;
    else if (problemErrors) msg = `${tr('Comece por completar', 'Start by completing')} ${link('problem')}.`;
    else msg = `${tr('Reveja', 'Review')} ${link('problem')} ${tr('e', 'and')} ${link('design')}. ${tr('Depois escolha o processo autónomo ou o passo-a-passo.', 'Then choose the autonomous or the step-by-step process.')}`;
    const btns = confirmReset
      ? `<button type="button" class="btn danger-outline" data-g="reset-yes">${tr('Reiniciar', 'Restart')}</button><button type="button" class="btn" data-g="reset-no">${tr('Cancelar', 'Cancel')}</button>`
      : f.busy
        ? `<button type="button" class="btn" data-g="stop">${tr('Interromper', 'Stop')}</button>`
        : `<button type="button" class="btn" data-g="reset" ${f.started ? '' : 'disabled'}>↺ ${tr('Reiniciar processo de análise', 'Restart analysis process')}</button>`;
    return `<div class="guide-bar"><div class="guide-in">
      <ol class="guide-steps">${STUDY_STEPS.map(
        (x, i) => `<li class="${f.steps[x]}"${f.steps[x] === 'next' || f.steps[x] === 'run' ? ' aria-current="step"' : ''}><button type="button" data-goto="${x}" aria-label="${stepName(x)}: ${word[f.steps[x]]}"><i>${f.steps[x] === 'done' ? '✓' : i + 1}</i><span>${short[x]}</span></button></li>`,
      ).join('')}</ol>
      <p class="guide-msg" aria-live="polite">${msg}</p>
      <div class="guide-btns">${btns}</div>
    </div></div>`;
  }

  function bindDefinition(): void {
    const num = (v: string) => Number(v.replace(',', '.'));
    el.querySelectorAll<HTMLTableRowElement>('tr[data-p]').forEach((tr) => {
      const name = tr.dataset.p!;
      const get = (f: string) => tr.querySelector<HTMLInputElement>(`[data-f=${f}]`)!;
      tr.querySelectorAll('input').forEach((inp) =>
        inp.addEventListener('change', () =>
          save((st) => {
            const old = st.factors.find((f) => f.param === name);
            st.factors = st.factors.filter((f) => f.param !== name);
            if (!get('on').checked) {
              // o intervalo fica guardado para quando o parâmetro voltar a ser escolhido
              if (old) (st.ranges ??= {})[name] = { min: old.min, max: old.max };
              return;
            }
            delete st.ranges?.[name];
            const hint = suggestRange(store.model.parameters![name].default, get('int').checked);
            const min = get('min').value.trim() === '' ? hint.min : num(get('min').value);
            const max = get('max').value.trim() === '' ? hint.max : num(get('max').value);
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
    reportSimStart(report, s, design.points.length);
    const job = runStudyInWorker(clone(store.model), s, design.points, (d, t) => {
      progress('sim', tr(`Cenário ${d} de ${t}…`, `Scenario ${d} of ${t}…`));
      report.doing('sim', tr(`A simular: cenário ${d} de ${t}…`, `Simulating: scenario ${d} of ${t}…`));
    });
    running = job;
    runningStep = 'sim';
    msgs.sim = { text: tr('A simular…', 'Simulating…'), cls: '' };
    render();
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
      runningStep = null;
      const took = fmtNum(result.elapsedMs / 1000, 1);
      msgs.sim = { text: tr(`${initialCount} cenários em ${took} s.`, `${initialCount} scenarios in ${took} s.`), cls: 'ok' };
      render();
      return true;
    } catch (e) {
      running = null;
      runningStep = null;
      report.fail('sim', (e as Error).message);
      msgs.sim = { text: (e as Error).message, cls: 'error' };
      render();
      return false;
    }
  }

  async function sequential(s: StudyDef): Promise<boolean> {
    if (!result || running) return false;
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
      progress('seq', tr(`Iteração ${info.iteration}: ${info.scenarios + info.added.length} cenários…`, `Iteration ${info.iteration}: ${info.scenarios + info.added.length} scenarios…`));
    });
    running = job;
    runningStep = 'seq';
    msgs.seq = { text: tr('A ajustar o kriging…', 'Fitting the kriging…'), cls: '' };
    render();
    try {
      seq = await job.promise;
      iters = seq.iterations;
      result = seq;
      report.doing('seq', tr(`${seq.iterations.length} iterações; ${seq.scenarios.length} cenários simulados no total.`, `${seq.iterations.length} iterations; ${seq.scenarios.length} scenarios simulated in total.`));
      reportSeqDone(report, s, seq, initialCount, designBest, scName);
      sel = null;
      running = null;
      runningStep = null;
      const took = fmtNum(seq.elapsedMs / 1000, 1);
      msgs.seq = { text: `${seq.stopReason} ${tr(`${seq.scenarios.length} cenários no total, ${took} s.`, `${seq.scenarios.length} scenarios in total, ${took} s.`)}`, cls: 'ok' };
      render();
      return true;
    } catch (e) {
      running = null;
      runningStep = null;
      report.fail('seq', (e as Error).message);
      msgs.seq = { text: (e as Error).message, cls: 'error' };
      render();
      return false;
    }
  }

  async function select(s: StudyDef, finals: number[], defDelta: number): Promise<boolean> {
    if (!result || running || !finals.length) return false;
    selFinals = finals;
    const method = s.selection?.method ?? 'KN';
    const opts = { method, delta: s.selection?.delta ?? defDelta, alpha: s.selection?.alpha ?? 0.05, n0: s.selection?.n0 ?? 10, budget: s.selection?.budget ?? 200 };
    selDelta = opts.delta;
    const points = finals.map((i) => result!.scenarios[i].point);
    reportSelStart(report, finals, opts, scName);
    const job = runSelectionInWorker(clone(store.model), s, points, opts, (d, t) => {
      const text = method === 'KN' ? tr(`Réplica ${d}: ${t} finalistas ainda em competição…`, `Replication ${d}: ${t} finalists still competing…`) : tr(`${d} de ${t} réplicas…`, `${d} of ${t} replications…`);
      progress('sel', text);
      report.doing('sel', text);
    });
    running = job;
    runningStep = 'sel';
    sel = null;
    selOutdated = false;
    msgs.sel = { text: tr('A simular…', 'Simulating…'), cls: '' };
    render();
    try {
      sel = await job.promise;
      running = null;
      runningStep = null;
      report.doing('sel', tr(`${sel.totalReplications} réplicas novas simuladas.`, `${sel.totalReplications} new replications simulated.`));
      reportSelDone(report, sel, finals, scName);
      reportFinal(report, store.model, s, result, sel, finals, { initialCount: initialCount || result.scenarios.length, sequential: !!seq, delta: opts.delta }, scName);
      const took = fmtNum(sel.elapsedMs / 1000, 1);
      msgs.sel = { text: tr(`${sel.totalReplications} réplicas em ${took} s.`, `${sel.totalReplications} replications in ${took} s.`), cls: 'ok' };
      render();
      return true;
    } catch (e) {
      running = null;
      runningStep = null;
      report.fail('sel', (e as Error).message);
      msgs.sel = { text: (e as Error).message, cls: 'error' };
      render();
      return false;
    }
  }

  /**
   * Processo autónomo: desenho → simulação → ciclo sequencial → escolha do melhor. Se for
   * interrompido, o que já está feito fica e pode continuar-se passo-a-passo a partir daí.
   */
  async function runAll(s: StudyDef): Promise<void> {
    if (auto || running) return;
    auto = true;
    let ok = false;
    try {
      start(s);
      if (!(await simulate(s)) || !(await sequential(s))) return;
      const finals = pickFinalists(s, result!.scenarios, s.selection?.finalists ?? 5);
      const b = result!.best >= 0 ? result!.scenarios[result!.best].summary.mean : 0;
      ok = await select(s, finals, Number((Math.abs(b) * 0.01 || 0.01).toPrecision(2)));
    } finally {
      auto = false;
      render();
    }
    if (ok) el.querySelector('.final-line')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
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
