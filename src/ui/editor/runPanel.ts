/**
 * Correr uma experiência com o modelo do editor e mostrar os resultados.
 */
import type { EditorStore } from '../../app/editorStore';
import { runInWorker } from '../../app/runner';
import { BASE_LIBRARY, meanSeries, validateModel, type ExperimentConfig, type ExperimentResult } from '../../engine';
import { renderSeriesChart, seriesLabel, type ChartState } from './charts';
import { download, esc, fmtNum } from '../util';
import { tr } from '../../app/i18n';
import { COUNT_STATS as COUNTS, statLabel } from '../statLabels';

const CONFIG_KEY = 'r4des.runConfig';
type RunSettings = Required<Pick<ExperimentConfig, 'length' | 'warmup' | 'replications' | 'seed' | 'confidence'>>;
const DEFAULTS: RunSettings = { length: 10000, warmup: 1000, replications: 10, seed: 1, confidence: 0.95 };

export interface RunPanel {
  element: HTMLElement;
  run(): void;
}

export function createRunPanel(store: EditorStore): RunPanel {
  let settings: RunSettings = { ...DEFAULTS };
  try {
    settings = { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(CONFIG_KEY) ?? '{}') as Partial<RunSettings>) };
  } catch {
    /* usa os valores por omissão */
  }
  let last: ExperimentResult | null = null;
  let running = false;

  const el = document.createElement('div');
  el.className = 'run-panel';
  el.innerHTML = `
    <h3>Experiência</h3>
    <form class="run-form">
      <label class="field-inline"><span>Duração de cada réplica</span><input name="length" type="number" min="1" step="any" value="${settings.length}"></label>
      <label class="field-inline"><span>Aquecimento</span><input name="warmup" type="number" min="0" step="any" value="${settings.warmup}"></label>
      <label class="field-inline"><span>Réplicas</span><input name="replications" type="number" min="2" max="1000" step="1" value="${settings.replications}"></label>
      <label class="field-inline"><span>Semente</span><input name="seed" type="number" step="1" value="${settings.seed}"></label>
      <label class="field-inline"><span>Confiança</span>
        <select name="confidence">
          <option value="0.9">90%</option><option value="0.95">95%</option><option value="0.99">99%</option>
        </select></label>
      <button type="submit" class="btn primary">Correr</button>
    </form>
    <p class="muted small">Os parâmetros usam o valor definido no separador Modelo.</p>
    <p class="status" aria-live="polite"></p>
    <div class="results-box"></div>`;
  const form = el.querySelector<HTMLFormElement>('form')!;
  form.querySelector<HTMLSelectElement>('[name=confidence]')!.value = String(settings.confidence);
  const status = el.querySelector<HTMLParagraphElement>('.status')!;
  const box = el.querySelector<HTMLDivElement>('.results-box')!;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void run();
  });

  async function run(): Promise<void> {
    if (running) return;
    const fd = new FormData(form);
    settings = {
      length: Number(fd.get('length')),
      warmup: Number(fd.get('warmup')),
      replications: Math.round(Number(fd.get('replications'))),
      seed: Math.round(Number(fd.get('seed'))),
      confidence: Number(fd.get('confidence')),
    };
    localStorage.setItem(CONFIG_KEY, JSON.stringify(settings));
    const model = store.model;
    const problems = validateModel(model, BASE_LIBRARY);
    if (problems.length) {
      status.className = 'status error';
      status.innerHTML = `O modelo tem problemas:<br>${problems.map(esc).join('<br>')}`;
      return;
    }
    running = true;
    form.querySelector('button')!.disabled = true;
    status.className = 'status';
    status.textContent = 'A correr…';
    try {
      last = await runInWorker(JSON.parse(JSON.stringify(model)), { ...settings, seriesPoints: 200 }, (d, t) => (status.textContent = `Réplica ${d} de ${t}…`));
      status.className = 'status ok';
      status.textContent = `${settings.replications} réplicas em ${(last.elapsedMs / 1000).toFixed(1)} s.`;
      const warn = warmupWarning(last);
      if (warn) {
        status.className = 'status warn';
        status.textContent += ` ${warn}`;
      }
      renderResults(last);
    } catch (err) {
      status.className = 'status error';
      status.textContent = (err as Error).message;
    } finally {
      running = false;
      form.querySelector('button')!.disabled = false;
    }
  }

  function renderResults(r: ExperimentResult): void {
    const groups = new Map<string, [string, (typeof r.summary)[string]][]>();
    for (const [k, s] of Object.entries(r.summary)) {
      const [obj, stat] = k.split('.');
      if (!groups.has(obj)) groups.set(obj, []);
      groups.get(obj)!.push([stat, s]);
    }
    const pct = Math.round((r.config.confidence ?? 0.95) * 100);
    box.innerHTML = `
      <div class="results-tabs" role="tablist"><button type="button" data-rt="t" class="active">Tabelas</button><button type="button" data-rt="g">Gráficos</button></div>
      <div data-rb="g" hidden></div>
      <div data-rb="t">
      <table class="results compact">
        <thead><tr><th>Estatística</th><th>Média</th><th>± IC ${pct}%</th></tr></thead>
        ${[...groups.entries()]
          .map(
            ([obj, rows]) => `<tbody><tr class="group"><th colspan="3">${esc(obj)}</th></tr>
            ${rows
              .map(([stat, s]) => {
                const d = COUNTS.has(stat) ? 1 : 3;
                return `<tr><td>${esc(statLabel(stat))}</td><td class="num">${fmtNum(s.mean, d)}</td><td class="num">${fmtNum(s.halfWidth, d)}</td></tr>`;
              })
              .join('')}</tbody>`,
          )
          .join('')}
      </table>
      <button type="button" class="btn small-btn" id="csv">Exportar réplicas (CSV)</button>
      </div>`;
    box.querySelectorAll<HTMLButtonElement>('[data-rt]').forEach((b) =>
      b.addEventListener('click', () => {
        box.querySelectorAll<HTMLButtonElement>('[data-rt]').forEach((x) => x.classList.toggle('active', x === b));
        box.querySelectorAll<HTMLElement>('[data-rb]').forEach((x) => (x.hidden = x.dataset.rb !== b.dataset.rt));
      }),
    );
    renderCharts(r, box.querySelector<HTMLElement>('[data-rb=g]')!);
    box.querySelector('#csv')!.addEventListener('click', () => {
      const keys = Object.keys(r.summary);
      const lines = [['Replica', ...keys].join(';'), ...r.replications.map((rep, i) => [i + 1, ...keys.map((k) => String(rep[k]).replace('.', ','))].join(';'))];
      download(`${store.model.name.replace(/[^\p{L}\p{N}_-]+/gu, '_')}-resultados.csv`, lines.join('\n'), 'text/csv');
    });
  }

  let chartState: ChartState = { name: 'Sistema.EmSistema', showReps: false, w: 5 };

  function renderCharts(r: ExperimentResult, gbox: HTMLElement): void {
    const series = r.series;
    if (!series) {
      gbox.innerHTML = '<p class="muted small">Sem séries nesta experiência.</p>';
      return;
    }
    const names = Object.keys(series.values);
    if (!names.includes(chartState.name)) chartState = { ...chartState, name: names[0] };
    gbox.innerHTML = `
      <div class="chart-controls">
        <select data-c="name" aria-label="Série">${names.map((n) => `<option value="${esc(n)}">${esc(seriesLabel(n))}</option>`).join('')}</select>
        <div class="row">
          <label><input type="checkbox" data-c="reps" ${chartState.showReps ? 'checked' : ''}> cada réplica</label>
          <label>janela de Welch w <input type="number" data-c="w" min="1" max="99" step="1" value="${chartState.w}" style="width:60px"></label>
        </div>
      </div>
      <div class="chart-wrap"></div>
      <div class="row-btns"><button type="button" class="btn small-btn" data-c="big">⤢ Ampliar</button>
      <button type="button" class="btn small-btn" data-c="csv">Exportar séries (CSV)</button></div>`;
    gbox.querySelector('[data-c=big]')!.addEventListener('click', () => {
      document.querySelector('.chart-modal')?.remove();
      const modal = document.createElement('div');
      modal.className = 'chart-modal';
      modal.innerHTML = `<div class="chart-modal-box"><div class="fx-head"><strong>${esc(seriesLabel(chartState.name))}</strong><button type="button" class="icon-btn small" aria-label="Fechar">✕</button></div><div class="chart-wrap"></div></div>`;
      modal.addEventListener('click', (e) => {
        if (e.target === modal || (e.target as HTMLElement).closest('.icon-btn')) modal.remove();
      });
      document.body.append(modal);
      renderSeriesChart(modal.querySelector<HTMLElement>('.chart-wrap')!, series, r.config.warmup ?? 0, chartState, store.model.timeUnit ?? '');
    });
    const sel = gbox.querySelector<HTMLSelectElement>('[data-c=name]')!;
    sel.value = chartState.name;
    const wrap = gbox.querySelector<HTMLElement>('.chart-wrap')!;
    const draw = () => renderSeriesChart(wrap, series, r.config.warmup ?? 0, chartState, store.model.timeUnit ?? '');
    sel.addEventListener('change', () => ((chartState = { ...chartState, name: sel.value }), draw()));
    gbox.querySelector<HTMLInputElement>('[data-c=reps]')!.addEventListener('change', (e) => ((chartState = { ...chartState, showReps: (e.target as HTMLInputElement).checked }), draw()));
    gbox.querySelector<HTMLInputElement>('[data-c=w]')!.addEventListener('change', (e) => {
      const w = Math.round(Number((e.target as HTMLInputElement).value));
      if (w >= 1) chartState = { ...chartState, w };
      draw();
    });
    gbox.querySelector('[data-c=csv]')!.addEventListener('click', () => {
      const n = series.values[names[0]][0]?.length ?? 0;
      const head = ['Tempo', ...names.map((k) => `${k} (média)`)];
      const rows = Array.from({ length: n }, (_, i) => [((i + 1) * series.every).toString(), ...names.map((k) => String(meanSeries(series.values[k])[i]))].map((x) => x.replace('.', ',')).join(';'));
      download(`${store.model.name.replace(/[^\p{L}\p{N}_-]+/gu, '_')}-series.csv`, [head.join(';'), ...rows].join('\n'), 'text/csv');
    });
    draw();
  }

  return { element: el, run: () => void run() };
}

/**
 * Aviso quando o aquecimento apaga tudo: se nada sai nem fica no sistema depois do aquecimento,
 * a atividade (por exemplo, um número máximo de chegadas pequeno) acabou antes de as estatísticas começarem.
 */
export function warmupWarning(r: ExperimentResult): string | null {
  const warmup = r.config.warmup ?? 0;
  if (!(warmup > 0)) return null;
  const out = r.summary['Sistema.Saidas']?.mean ?? 0;
  const wip = r.summary['Sistema.EmSistemaMedio']?.mean ?? 0;
  if (out > 0 || wip > 0) return null;
  return tr(
    `Nenhuma entidade saiu nem ficou no sistema depois do aquecimento (${warmup}): as estatísticas só contam a partir daí. Se o modelo tem um máximo de chegadas, as entidades saíram todas durante o aquecimento; ponha o aquecimento a 0.`,
    `No entity left or stayed in the system after the warm-up (${warmup}): statistics only count from then on. If the model has a maximum number of arrivals, every entity left during the warm-up; set the warm-up to 0.`,
  );
}
