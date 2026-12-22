/**
 * Quadro "Como se chegou a esta decisão" (Experiências › Decisão): percorre, com os números desta
 * experiência, os passos desde a simulação dos cenários até à recomendação.
 */
import { tr } from '../../app/i18n';
import { criteriaMatrix, priorities, rowOf, type Criterion, type Decision, type TradConfig, type TradExperiment, type TradResults } from '../../engine';
import { esc } from '../util';

export interface ExplanationInput {
  results: TradResults;
  /** Critérios com os pesos em vigor. */
  criteria: Criterion[];
  decision: Decision;
  experiment: TradExperiment;
  /** Configuração com que os resultados foram simulados (pode já não ser a do modelo). */
  config?: TradConfig;
  label: (key: string) => string;
  /** Formata valores dos indicadores. */
  fmt: (v: number | undefined) => string;
  /** Formata pontos, notas e percentagens com `d` casas. */
  dec: (v: number, d?: number) => string;
}

export function decisionExplanation({ results: R, criteria, decision, experiment, config, label, fmt, dec }: ExplanationInput): string {
  const { ranking, noData } = decision;
  if (!ranking.length) return '';
  const [first, ...others] = ranking;
  const conf = `${dec(R.confidence * 100)}%`;
  const name = (c: Criterion) => esc(label(c.key));
  const mean = (id: string, key: string) => rowOf(R.scenarios.find((s) => s.scenarioId === id), key)?.summary.mean ?? NaN;
  /** Duas casas, sem o "-0" que resulta de arredondar. */
  const two = (v: number) => dec(Math.abs(v) < 0.005 ? 0 : v, 2);
  const signed = (v: number) => (v >= 0.005 ? '+' : '') + two(v);
  const table = (head: string[], rows: string[][]) =>
    `<div class="table-scroll"><table class="results"><thead><tr>${head.map((h, i) => `<th class="${i ? 'num' : 'sticky'}">${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((x, i) => `<td class="${i ? 'num' : 'sticky'}">${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const scenario = tr('Cenário', 'Scenario');
  const indicator = tr('Indicador', 'Indicator');

  const steps: [string, string][] = [];

  // 1. Simulação
  steps.push([
    tr('Simularam-se os cenários', 'The scenarios were simulated'),
    `<p>${tr(
      `${R.scenarios.length} cenários (${esc(R.scenarios.map((s) => s.name).join(', '))}), com ${R.replications} réplicas cada um.`,
      `${R.scenarios.length} scenarios (${esc(R.scenarios.map((s) => s.name).join(', '))}), with ${R.replications} replications each.`,
    )}${
      config
        ? ` ${tr(`Duração de cada réplica: ${fmt(config.length)}; aquecimento: ${fmt(config.warmup)}; semente: ${config.seed}.`, `Replication length: ${fmt(config.length)}; warm-up: ${fmt(config.warmup)}; seed: ${config.seed}.`)}`
        : ''
    } ${tr('Todos usaram os mesmos números aleatórios, para que as diferenças venham dos cenários e não do acaso.', 'All used the same random numbers, so that differences come from the scenarios and not from chance.')}</p>`,
  ]);

  // 2. Critérios
  steps.push([
    tr('Definiu-se o que conta e o que é mau e bom', 'What counts, and what is bad and good, was defined'),
    `<p>${tr('O valor mau vale nota 0 e o valor bom vale nota 1.', 'The bad value is worth a mark of 0 and the good value a mark of 1.')}</p>
    ${table(
      [indicator, tr('Melhor', 'Better'), tr('Mau', 'Bad'), tr('Bom', 'Good')],
      criteria.map((c) => [name(c), c.better === 'lower' ? tr('menos', 'lower') : tr('mais', 'higher'), fmt(c.bad), fmt(c.good)]),
    )}`,
  ]);

  // 3. Pesos
  const byAhp = experiment.weightMode === 'ahp' && criteria.length > 1;
  const pr = byAhp && criteria.length > 2 ? priorities(criteriaMatrix(criteria, experiment.ahp)) : null;
  steps.push([
    tr('Deram-se pesos aos indicadores', 'Weights were given to the indicators'),
    `<p>${criteria.map((c) => `${name(c)}: <strong>${dec(c.weight, 2)}%</strong>`).join('; ')}. ${
      byAhp ? tr('Os pesos foram calculados pelo AHP, a partir das suas comparações dois a dois.', 'The weights were computed by AHP, from your pairwise comparisons.') : tr('Os pesos são os que escreveu.', 'The weights are the ones you typed.')
    }${
      pr
        ? ` ${tr('Razão de consistência', 'Consistency ratio')}: ${dec(pr.cr * 100)}%, ${pr.consistent ? tr('as comparações são coerentes.', 'the comparisons are coherent.') : tr('as comparações contradizem-se, por isso a decisão deve ser lida com cuidado.', 'the comparisons contradict each other, so the decision should be read with care.')}`
        : ''
    }</p>`,
  ]);

  // 4. Notas, com a conta de um caso
  const c0 = criteria[0];
  const v0 = mean(first.scenarioId, c0.key);
  const raw = (v0 - c0.bad!) / (c0.good! - c0.bad!);
  const clipped = raw < 0 || raw > 1;
  steps.push([
    tr('Transformou-se cada média numa nota de 0 a 1', 'Each mean was turned into a mark from 0 to 1'),
    `<p>${tr('Nota = (média − mau) / (bom − mau), sem passar de 0 nem de 1.', 'Mark = (mean − bad) / (good − bad), never below 0 or above 1.')} ${tr('Por exemplo', 'For example')}, ${esc(first.name)}, ${name(c0)}: (${fmt(v0)} − ${fmt(c0.bad)}) / (${fmt(c0.good)} − ${fmt(c0.bad)}) = ${dec(raw, 2)}${clipped ? `, ${tr('que fica em', 'which becomes')} ${dec(first.notes[0], 2)}` : ''}.</p>
    ${table([scenario, ...criteria.map(name)], ranking.map((r) => [esc(r.name), ...criteria.map((c, k) => `${fmt(mean(r.scenarioId, c.key))} → <strong>${dec(r.notes[k], 2)}</strong>`)]))}`,
  ]);

  // 5. Pontuação
  steps.push([
    tr('Somaram-se as notas multiplicadas pelos pesos', 'The marks multiplied by the weights were added up'),
    `${table(
      [scenario, ...criteria.map(name), tr('Pontuação', 'Score')],
      ranking.map((r) => [esc(r.name), ...criteria.map((c, k) => `${dec(r.notes[k], 2)} × ${dec(c.weight, 2)} = ${dec(r.parts[k])}`), `<strong>${dec(r.score)}</strong>`]),
    )}
    <p>${tr('A maior pontuação é a de', 'The highest score is that of')} <strong>${esc(first.name)}</strong>.${
      noData.length ? ` ${tr('Ficaram de fora, por falta de valores:', 'Left out, for lack of values:')} ${esc(noData.map((s) => s.name).join(', '))}.` : ''
    } <span class="muted">${tr('Os números mostrados estão arredondados.', 'The numbers shown are rounded.')}</span></p>`,
  ]);

  // 6. Teste estatístico
  const tied = others.filter((r) => r.tied);
  if (others.length)
    steps.push([
      tr('Verificou-se se a vantagem é real ou fruto do acaso', 'It was checked whether the advantage is real or due to chance'),
      `<p>${tr(
        `Calculou-se a pontuação em cada réplica e comparou-se ${esc(first.name)} com cada um dos outros (t de Student emparelhado${others.length > 1 ? ', com a correção de Bonferroni' : ''}, ${conf} de confiança${others.length > 1 ? ' no conjunto' : ''}). Se o intervalo da diferença inclui o zero, os dois não se distinguem.`,
        `The score was computed in each replication and ${esc(first.name)} was compared with each of the others (paired Student’s t${others.length > 1 ? ', with the Bonferroni correction' : ''}, ${conf} confidence${others.length > 1 ? ' overall' : ''}). If the interval of the difference includes zero, the two cannot be distinguished.`,
      )}</p>
      ${table(
        [`${esc(first.name)} ${tr('contra', 'versus')}`, tr('Vantagem média', 'Mean advantage'), tr('Intervalo', 'Interval'), tr('Conclusão', 'Conclusion')],
        others.map((r) => {
          const d = r.lead;
          return [
            esc(r.name),
            d && Number.isFinite(d.mean) ? signed(d.mean) : '–',
            d && Number.isFinite(d.halfWidth) ? `[${two(d.mean - d.halfWidth)}; ${two(d.mean + d.halfWidth)}]` : '–',
            r.tied ? tr('≈ não se distingue', '≈ not distinguishable') : tr('✓ melhor', '✓ better'),
          ];
        }),
      )}
      ${Number.isFinite(first.firstShare) ? `<p>${tr(`${esc(first.name)} ficou em 1.º lugar em ${dec(first.firstShare, 0)}% das réplicas.`, `${esc(first.name)} came first in ${dec(first.firstShare, 0)}% of the replications.`)}</p>` : ''}`,
    ]);

  // 7. Decisão
  let final: string;
  if (!others.length) final = tr('Só um cenário tem dados em todos os indicadores, por isso não há comparação nem recomendação.', 'Only one scenario has data in every indicator, so there is no comparison and no recommendation.');
  else {
    const second = others[0];
    const gaps = criteria.map((c, k) => ({ c, gap: first.parts[k] - second.parts[k] })).filter((x) => Math.abs(x.gap) >= 0.05);
    const list = (up: boolean) =>
      gaps
        .filter((x) => x.gap > 0 === up)
        .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap))
        .map((x) => `${name(x.c)} (${up ? '+' : '−'}${dec(Math.abs(x.gap))})`)
        .join(', ');
    const pro = list(true);
    const con = list(false);
    const why = `${pro ? ` ${tr(`Face a ${esc(second.name)}, o segundo classificado, ganha pontos em: ${pro}.`, `Against ${esc(second.name)}, ranked second, it gains points in: ${pro}.`)}` : ''}${con ? ` ${tr(`Perde em: ${con}.`, `It loses in: ${con}.`)}` : ''}`;
    final = tied.length
      ? `${tr(
          `<strong>${esc(first.name)}</strong> tem a maior pontuação (${dec(first.score)}), mas não se distingue de <strong>${esc(tied.map((r) => r.name).join(', '))}</strong>. Não há um vencedor único: escolha entre estes por outro motivo ou simule mais réplicas.`,
          `<strong>${esc(first.name)}</strong> has the highest score (${dec(first.score)}), but cannot be distinguished from <strong>${esc(tied.map((r) => r.name).join(', '))}</strong>. There is no single winner: choose between them for another reason or simulate more replications.`,
        )}${why}`
      : `${tr(
          `Recomenda-se <strong>${esc(first.name)}</strong>: tem a maior pontuação (${dec(first.score)}) e a vantagem sobre todos os outros é estatisticamente significativa.`,
          `<strong>${esc(first.name)}</strong> is recommended: it has the highest score (${dec(first.score)}) and its advantage over all the others is statistically significant.`,
        )}${why}`;
  }
  steps.push([tr('Decisão final', 'Final decision'), `<p>${final}</p>`]);

  return `<h4>${tr('5. Como se chegou a esta decisão', '5. How this decision was reached')}</h4>
    <ol class="dec-steps">${steps.map(([title, html], i) => `<li class="${i === steps.length - 1 ? 'final' : ''}"><h5>${title}</h5>${html}</li>`).join('')}</ol>`;
}
