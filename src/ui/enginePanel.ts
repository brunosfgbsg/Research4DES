import { MMC_MODEL, mmcTheory, type ExperimentResult } from '../engine';
import { runInWorker } from '../app/runner';

const LABELS: Record<string, string> = {
  'Sistema.TempoEmSistema': 'Tempo médio em sistema',
  'Sistema.EmSistemaMedio': 'Nº médio em sistema',
  'Sistema.Saidas': 'Entidades que saíram',
  'Sistema.Debito': 'Débito (por unidade de tempo)',
  'Chegadas.Criadas': 'Entidades criadas',
  'Posto.Utilizacao': 'Utilização do posto',
  'Posto.EmServicoMedio': 'Nº médio em serviço',
  'Posto.FilaMedia': 'Fila média',
  'Posto.FilaMaxima': 'Fila máxima',
  'Posto.TempoEspera': 'Tempo médio de espera',
  'Posto.Processadas': 'Entidades processadas',
  'Saida.Destruidas': 'Entidades que chegaram à saída',
  'Saida.TempoEmSistema': 'Tempo em sistema (na saída)',
};

const isCount = (k: string) => /\.(Criadas|Saidas|Processadas|Destruidas|FilaMaxima)$/.test(k);
const fmt = (x: number, d = 3) => (Number.isFinite(x) ? x.toLocaleString('pt-PT', { maximumFractionDigits: d, minimumFractionDigits: d }) : '–');

/** Painel de demonstração do motor: corre a fila M/M/c e compara com a teoria. */
export function createEnginePanel(): HTMLElement {
  const model = MMC_MODEL;
  const params = model.parameters ?? {};
  const el = document.createElement('section');
  el.className = 'card engine-demo';
  el.innerHTML = `
    <h2>Motor de simulação: demonstração</h2>
    <p class="muted">Modelo de exemplo <strong>${model.name}</strong> (Source → Server → Sink).
      Corre várias réplicas no browser e compara os resultados com a teoria das filas.</p>
    <form class="demo-form">
      <fieldset>
        <legend>Parâmetros do modelo</legend>
        ${Object.entries(params)
          .map(
            ([k, p]) => `<label title="${p.description ?? ''}"><span>${(p.description ?? k).replace(/\.$/, '')}</span>
              <input type="number" name="p:${k}" value="${p.default}" step="${p.integer ? 1 : 0.1}" min="${p.min ?? ''}" max="${p.max ?? ''}" required></label>`,
          )
          .join('')}
      </fieldset>
      <fieldset>
        <legend>Experiência</legend>
        <label><span>Duração de cada réplica</span><input type="number" name="length" value="10000" min="1" required></label>
        <label><span>Aquecimento</span><input type="number" name="warmup" value="1000" min="0" required></label>
        <label><span>Réplicas</span><input type="number" name="replications" value="10" min="2" max="500" step="1" required></label>
        <label><span>Semente</span><input type="number" name="seed" value="1" step="1" required></label>
      </fieldset>
      <div class="demo-actions">
        <button type="submit" class="btn primary">Correr</button>
        <span class="status" id="demo-status" aria-live="polite"></span>
      </div>
    </form>
    <div id="demo-results"></div>
    <details><summary>Ver o modelo em JSON</summary><pre class="json">${JSON.stringify(model, null, 2)}</pre></details>
  `;

  const form = el.querySelector<HTMLFormElement>('form')!;
  const status = el.querySelector<HTMLSpanElement>('#demo-status')!;
  const out = el.querySelector<HTMLDivElement>('#demo-results')!;
  const button = form.querySelector<HTMLButtonElement>('button')!;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const p: Record<string, number> = {};
    for (const k of Object.keys(params)) p[k] = Number(fd.get(`p:${k}`));
    const config = {
      length: Number(fd.get('length')),
      warmup: Number(fd.get('warmup')),
      replications: Number(fd.get('replications')),
      seed: Number(fd.get('seed')),
      params: p,
    };
    button.disabled = true;
    status.className = 'status';
    status.textContent = 'A correr…';
    try {
      const result = await runInWorker(model, config, (d, t) => (status.textContent = `Réplica ${d} de ${t}…`));
      status.className = 'status ok';
      status.textContent = `${config.replications} réplicas em ${(result.elapsedMs / 1000).toFixed(1)} s.`;
      out.innerHTML = renderResults(result, mmcTheory(p.TempoEntreChegadas, p.TempoServico, p.Servidores));
    } catch (err) {
      status.className = 'status error';
      status.textContent = (err as Error).message;
    } finally {
      button.disabled = false;
    }
  });
  return el;
}

function renderResults(r: ExperimentResult, th: ReturnType<typeof mmcTheory>): string {
  const theory: Record<string, number | undefined> = th
    ? {
        'Posto.Utilizacao': th.utilization,
        'Posto.TempoEspera': th.waitingTime,
        'Posto.FilaMedia': th.queueLength,
        'Sistema.TempoEmSistema': th.timeInSystem,
        'Sistema.EmSistemaMedio': th.inSystem,
      }
    : {};
  const rows = Object.entries(r.summary)
    .map(([k, s]) => {
      const t = theory[k];
      const inside = t !== undefined && t >= s.ciLow && t <= s.ciHigh;
      return `<tr>
        <td>${LABELS[k] ?? k}</td>
        <td class="num">${fmt(s.mean, isCount(k) ? 1 : 3)}</td>
        <td class="num">± ${fmt(s.halfWidth, isCount(k) ? 1 : 3)}</td>
        <td class="num">${t === undefined ? '' : fmt(t)}</td>
        <td>${t === undefined ? '' : inside ? '<span class="ok">dentro do IC</span>' : '<span class="error">fora do IC</span>'}</td>
      </tr>`;
    })
    .join('');
  const note = th
    ? ''
    : '<p class="status error">Com estes valores a fila é instável (utilização ≥ 1): não há resultado teórico.</p>';
  return `${note}<table class="results">
    <thead><tr><th>Estatística</th><th>Média</th><th>IC 95%</th><th>Teoria</th><th></th></tr></thead>
    <tbody>${rows}</tbody></table>`;
}
