/**
 * Vista Cenários: definição do problema, desenho em hipercubo latino e simulação dos cenários.
 */
import type { EditorStore } from '../../app/editorStore';
import { runStudyInWorker } from '../../app/runner';
import {
  BASE_LIBRARY,
  defaultStudy,
  makeDesign,
  runReplication,
  validateModel,
  validateStudy,
  type Design,
  type Model,
  type Point,
  type StudyDef,
  type StudyResult,
} from '../../engine';
import { download, esc, fmtNum } from '../util';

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
    render();
  };

  function render(): void {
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
        ${params.length === 0 ? '<p class="muted small">O modelo não tem parâmetros. Crie-os no separador Dados e use-os nas propriedades dos blocos.</p>' : ''}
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
        <button type="button" class="btn" data-s="design" ${errs.length ? 'disabled' : ''}>Gerar desenho</button>
        <div class="design-out"></div>
      </section>

      <section class="study-card wide">
        <h3>3. Simular os cenários</h3>
        <div class="row-line"><button type="button" class="btn primary" data-s="run" ${errs.length || !design ? 'disabled' : ''}>Simular ${design ? design.points.length : ''} cenários</button>
          ${running ? '<button type="button" class="btn" data-s="stop">Interromper</button>' : ''}<span class="status study-status"></span></div>
        <div class="result-out"></div>
      </section>
      </div>`;

    bindDefinition();
    if (design) renderDesign(s, design);
    if (result) renderResult(s, result);
    el.querySelector('[data-s=design]')!.addEventListener('click', () => {
      design = makeDesign(s);
      result = null;
      render();
    });
    el.querySelector('[data-s=run]')!.addEventListener('click', () => void simulate(s));
    el.querySelector('[data-s=stop]')?.addEventListener('click', () => running?.cancel());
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

  const ptLabel = (s: StudyDef, p: Point) => s.factors.map((f) => `${f.param} = ${fmtNum(p[f.param], f.integer ? 0 : 3)}`).join(', ');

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

  async function simulate(s: StudyDef): Promise<void> {
    if (!design || running) return;
    const problems = validateModel(store.model, BASE_LIBRARY);
    if (problems.length) return onMessage(`O modelo tem problemas: ${problems[0]}`, true);
    const status = () => el.querySelector<HTMLElement>('.study-status');
    const job = runStudyInWorker(clone(store.model), s, design.points, (d, t) => {
      const st = status();
      if (st) st.textContent = `Cenário ${d} de ${t}…`;
    });
    running = job;
    render();
    status()!.textContent = 'A simular…';
    try {
      result = await job.promise;
      running = null;
      render();
      status()!.className = 'status ok study-status';
      status()!.textContent = `${result.scenarios.length} cenários em ${(result.elapsedMs / 1000).toFixed(1)} s.`;
    } catch (e) {
      running = null;
      render();
      status()!.className = 'status error study-status';
      status()!.textContent = (e as Error).message;
    }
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
      ${best ? `<p class="best-line">Melhor cenário simulado: <strong>${esc(ptLabel(s, best.point))}</strong>, objetivo ${fmtNum(best.summary.mean, 3)} ± ${fmtNum(best.summary.halfWidth, 3)}.</p>` : '<p class="status error">Nenhum cenário cumpre as restrições.</p>'}
      <p class="muted small">É o melhor entre os cenários do desenho, não necessariamente o ótimo. Os passos seguintes (metamodelo kriging e seleção do melhor com garantia estatística) vêm nas próximas versões.</p>
      <div class="row-line small">Objetivo em função de <select data-ax="x">${names.map((n) => `<option ${n === axes.x ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
      ${scatter(r.scenarios.map((sc, i) => ({ x: sc.point[axes.x], y: sc.summary.mean, hw: sc.summary.halfWidth, best: i === r.best, tip: `Cenário ${i + 1}: ${ptLabel(s, sc.point)}\nObjetivo ${fmtNum(sc.summary.mean, 3)} ± ${fmtNum(sc.summary.halfWidth, 3)}${sc.feasible ? '' : ' (não admissível)'}` })), axes.x, 'objetivo')}
      <table class="results compact study-results"><thead><tr><th>#</th>${names.map((n) => `<th>${esc(n)}</th>`).join('')}<th>Objetivo</th><th>± IC 95%</th>${consStats.map((c) => `<th>${esc(c)}</th>`).join('')}<th>Admissível</th></tr></thead>
      <tbody>${order
        .map((i) => {
          const sc = r.scenarios[i];
          return `<tr class="${i === r.best ? 'best' : ''}"><td>${i + 1}</td>${s.factors.map((f) => `<td class="num">${fmtNum(sc.point[f.param], f.integer ? 0 : 3)}</td>`).join('')}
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
