/**
 * Gráficos das séries ao longo do tempo: cada réplica (cinzento), média das réplicas
 * e média móvel de Welch, com o fim do aquecimento marcado. SVG simples, com cursor.
 */
import { meanSeries, welchMovingAverage, type ExperimentSeries } from '../../engine';
import { esc, fmtNum } from '../util';

const W = 560;
const H = 260;
const PAD = { l: 48, r: 12, t: 12, b: 30 };

export interface ChartState {
  name: string;
  showReps: boolean;
  w: number;
}

export function seriesLabel(name: string): string {
  if (name === 'Sistema.EmSistema') return 'Entidades no sistema';
  if (name.endsWith('.Ocupados')) return `${name.slice(0, -9)}: recursos ocupados`;
  if (name.startsWith('Fila_')) return `${name}: entidades na fila`;
  return name;
}

function niceTicks(min: number, max: number, n = 5): number[] {
  if (max <= min) max = min + 1;
  const step0 = (max - min) / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= step0)!;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

export function renderSeriesChart(box: HTMLElement, series: ExperimentSeries, warmup: number, st: ChartState, unit: string): void {
  const reps = series.values[st.name] ?? [];
  const mean = meanSeries(reps);
  const m = mean.length;
  const w = Math.max(1, Math.min(st.w, Math.floor((m - 1) / 2)));
  const welch = welchMovingAverage(mean, w);
  const t = (i: number) => (i + 1) * series.every; // fim do intervalo i
  const tMax = m * series.every;
  const all = st.showReps ? reps.flat() : mean;
  const yMax = Math.max(1e-9, ...all, ...welch);
  const yTicks = niceTicks(0, yMax);
  const yTop = yTicks[yTicks.length - 1];
  const X = (time: number) => PAD.l + (time / tMax) * (W - PAD.l - PAD.r);
  const Y = (v: number) => H - PAD.b - (v / yTop) * (H - PAD.t - PAD.b);
  const path = (ys: number[]) => ys.map((v, i) => `${i ? 'L' : 'M'}${X(t(i)).toFixed(1)},${Y(v).toFixed(1)}`).join('');
  const xTicks = niceTicks(0, tMax);

  box.innerHTML = `
    <div class="chart-legend">
      ${st.showReps ? '<span><i class="sw sw-rep"></i>Cada réplica</span>' : ''}
      <span><i class="sw sw-mean"></i>Média das ${reps.length} réplicas</span>
      <span><i class="sw sw-welch"></i>Média móvel de Welch (w = ${w})</span>
      ${warmup > 0 ? '<span><i class="sw sw-warm"></i>Fim do aquecimento</span>' : ''}
    </div>
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(seriesLabel(st.name))} ao longo do tempo">
      <g class="grid">${yTicks.map((v) => `<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${Y(v)}" y2="${Y(v)}"/>`).join('')}</g>
      <g class="axis">
        ${yTicks.map((v) => `<text x="${PAD.l - 6}" y="${Y(v) + 4}" text-anchor="end">${fmtNum(v, v % 1 ? 2 : 0)}</text>`).join('')}
        ${xTicks.map((v) => `<text x="${X(v)}" y="${H - 10}" text-anchor="middle">${fmtNum(v, 0)}</text>`).join('')}
        <line x1="${PAD.l}" x2="${W - PAD.r}" y1="${H - PAD.b}" y2="${H - PAD.b}"/>
      </g>
      ${st.showReps ? `<g class="reps">${reps.map((r) => `<path d="${path(r)}"/>`).join('')}</g>` : ''}
      ${warmup > 0 && warmup < tMax ? `<line class="warm" x1="${X(warmup)}" x2="${X(warmup)}" y1="${PAD.t}" y2="${H - PAD.b}"/>` : ''}
      <path class="mean" d="${path(mean)}"/>
      <path class="welch" d="${path(welch)}"/>
      <g class="cursor" visibility="hidden"><line y1="${PAD.t}" y2="${H - PAD.b}"/><circle r="4" class="c-mean"/><circle r="4" class="c-welch"/></g>
      <rect class="hit" x="${PAD.l}" y="${PAD.t}" width="${W - PAD.l - PAD.r}" height="${H - PAD.t - PAD.b}"/>
    </svg>
    <div class="chart-tip" hidden></div>
    <p class="muted small">Tempo (${esc(unit || 'unidades do modelo')}); cada ponto é a média de um intervalo de ${fmtNum(series.every, 2)}.
      Método de Welch: escolha o aquecimento a partir do ponto em que a média móvel estabiliza.</p>`;

  const svg = box.querySelector<SVGSVGElement>('svg')!;
  const cursor = svg.querySelector<SVGGElement>('.cursor')!;
  const tip = box.querySelector<HTMLDivElement>('.chart-tip')!;
  const hit = svg.querySelector('.hit')!;
  hit.addEventListener('pointermove', (e) => {
    const ev = e as PointerEvent;
    const r = svg.getBoundingClientRect();
    const sx = ((ev.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(m - 1, Math.round(((sx - PAD.l) / (W - PAD.l - PAD.r)) * tMax / series.every) - 1));
    const x = X(t(i));
    cursor.setAttribute('visibility', 'visible');
    cursor.querySelector('line')!.setAttribute('x1', String(x));
    cursor.querySelector('line')!.setAttribute('x2', String(x));
    const cm = cursor.querySelector('.c-mean')!;
    cm.setAttribute('cx', String(x));
    cm.setAttribute('cy', String(Y(mean[i])));
    const cw = cursor.querySelector<SVGCircleElement>('.c-welch')!;
    cw.style.display = i < welch.length ? '' : 'none';
    if (i < welch.length) {
      cw.setAttribute('cx', String(x));
      cw.setAttribute('cy', String(Y(welch[i])));
    }
    tip.hidden = false;
    tip.innerHTML = `<strong>t = ${fmtNum(t(i), 1)}</strong><br>Média: ${fmtNum(mean[i], 3)}${i < welch.length ? `<br>Welch: ${fmtNum(welch[i], 3)}` : ''}`;
    const px = (x / W) * r.width;
    tip.style.left = `${Math.min(px + 12, r.width - 130)}px`;
    tip.style.top = `${r.top - box.getBoundingClientRect().top + r.height * 0.15}px`;
  });
  hit.addEventListener('pointerleave', () => {
    cursor.setAttribute('visibility', 'hidden');
    tip.hidden = true;
  });
}
