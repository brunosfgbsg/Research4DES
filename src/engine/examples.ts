/** Modelos de exemplo, usados nos testes e na demonstração. */
import { MODEL_FORMAT, MODEL_FORMAT_VERSION, type Model } from './model';

/** Fila M/M/c: chegadas de Poisson, c servidores com serviço exponencial. */
export const MMC_MODEL: Model = {
  format: MODEL_FORMAT,
  formatVersion: MODEL_FORMAT_VERSION,
  name: 'Fila M/M/c',
  description: 'Chegadas exponenciais, um posto com c servidores e tempos de serviço exponenciais.',
  timeUnit: 'min',
  parameters: {
    TempoEntreChegadas: { default: 1, min: 0.5, max: 2, description: 'Média do tempo entre chegadas.' },
    TempoServico: { default: 0.8, min: 0.1, max: 2, description: 'Média do tempo de serviço.' },
    Servidores: { default: 1, min: 1, max: 5, integer: true, description: 'Número de servidores.' },
  },
  objects: [
    {
      id: 'Chegadas',
      type: 'Source',
      properties: { InterarrivalTime: { dist: 'exponential', mean: { param: 'TempoEntreChegadas' } } },
      position: { x: 0, y: 0 },
    },
    {
      id: 'Posto',
      type: 'Server',
      properties: {
        Capacity: { param: 'Servidores' },
        ProcessingTime: { dist: 'exponential', mean: { param: 'TempoServico' } },
      },
      position: { x: 200, y: 0 },
    },
    { id: 'Saida', type: 'Sink', position: { x: 400, y: 0 } },
  ],
  links: [
    { from: 'Chegadas', to: 'Posto' },
    { from: 'Posto', to: 'Saida' },
  ],
};

/** Resultados teóricos da fila M/M/c em regime estacionário (fórmula de Erlang C). */
export function mmcTheory(meanInterarrival: number, meanService: number, c: number) {
  const lambda = 1 / meanInterarrival;
  const mu = 1 / meanService;
  const a = lambda / mu;
  const rho = a / c;
  if (rho >= 1) return null;
  let sum = 0;
  let term = 1;
  for (let k = 0; k < c; k++) {
    if (k > 0) term *= a / k;
    sum += term;
  }
  const last = (term * a) / c; // a^c / c!
  const p0 = 1 / (sum + last / (1 - rho));
  const pWait = (last / (1 - rho)) * p0;
  const wq = pWait / (c * mu - lambda);
  return {
    utilization: rho,
    waitingTime: wq,
    timeInSystem: wq + 1 / mu,
    queueLength: lambda * wq,
    inSystem: lambda * (wq + 1 / mu),
  };
}
