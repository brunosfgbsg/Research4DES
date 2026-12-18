/**
 * Correr uma experiência com o modelo do editor e mostrar os resultados.
 */
import type { EditorStore } from '../../app/editorStore';
import { runInWorker } from '../../app/runner';
import { BASE_LIBRARY, validateModel, type ExperimentConfig, type ExperimentResult } from '../../engine';
import { download, esc, fmtNum } from '../util';

const STAT_LABELS: Record<string, string> = {
  TempoEmSistema: 'Tempo médio em sistema',
  EmSistemaMedio: 'Nº médio em sistema',
  Saidas: 'Entidades que saíram',
  Debito: 'Débito (por unidade de tempo)',
  Criadas: 'Entidades criadas',
  Utilizacao: 'Utilização',
  EmServicoMedio: 'Nº médio em serviço',
  FilaMedia: 'Fila média',
  FilaMaxima: 'Fila máxima',
  TempoEspera: 'Tempo médio de espera',
  Processadas: 'Entidades processadas',
  Destruidas: 'Entidades destruídas',
  NumeroMedio: 'Nº médio na fila',
  NumeroMaximo: 'Nº máximo na fila',
  TempoMedio: 'Tempo médio na fila',
  TempoMaximo: 'Tempo máximo na fila',
  Entradas: 'Entradas na fila',
  OcupadosMedio: 'Nº médio ocupado',
  OcupadosMaximo: 'Nº máximo ocupado',
  Media: 'Média',
  DesvioPadrao: 'Desvio-padrão',
  Minimo: 'Mínimo',
  Maximo: 'Máximo',
  Observacoes: 'Observações',
  Contagem: 'Contagem',
};
const COUNTS = new Set(['Saidas', 'Criadas', 'FilaMaxima', 'Processadas', 'Destruidas', 'NumeroMaximo', 'Entradas', 'OcupadosMaximo', 'Observacoes', 'Contagem']);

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
    <p class="muted small">Os parâmetros usam o valor definido no separador Dados.</p>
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
      last = await runInWorker(JSON.parse(JSON.stringify(model)), settings, (d, t) => (status.textContent = `Réplica ${d} de ${t}…`));
      status.className = 'status ok';
      status.textContent = `${settings.replications} réplicas em ${(last.elapsedMs / 1000).toFixed(1)} s.`;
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
      <table class="results compact">
        <thead><tr><th>Estatística</th><th>Média</th><th>± IC ${pct}%</th></tr></thead>
        ${[...groups.entries()]
          .map(
            ([obj, rows]) => `<tbody><tr class="group"><th colspan="3">${esc(obj)}</th></tr>
            ${rows
              .map(([stat, s]) => {
                const d = COUNTS.has(stat) ? 1 : 3;
                return `<tr><td>${esc(STAT_LABELS[stat] ?? stat)}</td><td class="num">${fmtNum(s.mean, d)}</td><td class="num">${fmtNum(s.halfWidth, d)}</td></tr>`;
              })
              .join('')}</tbody>`,
          )
          .join('')}
      </table>
      <button type="button" class="btn small-btn" id="csv">Exportar réplicas (CSV)</button>`;
    box.querySelector('#csv')!.addEventListener('click', () => {
      const keys = Object.keys(r.summary);
      const lines = [['Replica', ...keys].join(';'), ...r.replications.map((rep, i) => [i + 1, ...keys.map((k) => String(rep[k]).replace('.', ','))].join(';'))];
      download(`${store.model.name.replace(/[^\p{L}\p{N}_-]+/gu, '_')}-resultados.csv`, lines.join('\n'), 'text/csv');
    });
  }

  return { element: el, run: () => void run() };
}
