/**
 * Textos do relatório de progresso da Decisão autónoma: o que se faz, porquê, e o que se conclui
 * de cada parte (problema, desenho, simulação, ciclo sequencial, escolha) e a conclusão final.
 */
import { tr } from '../../app/i18n';
import type { Design, IterationInfo, Model, Point, SelectionResult, SequentialResult, StudyDef, StudyResult } from '../../engine';
import { fmtNum } from '../util';
import type { ProgressReport } from './progressReport';

export const ptLabel = (s: StudyDef, p: Point) => s.factors.map((f) => `${f.param} = ${fmtNum(p[f.param], f.integer ? 0 : 3)}`).join(', ');
const pct = (x: number, d = 1) => `${fmtNum(x * 100, d)}%`;
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${tr('e', 'and')} ${xs[xs.length - 1]}`);

/** Correlação de Pearson (0 se não houver variação). */
function corr(a: number[], b: number[]): number {
  const n = a.length;
  if (n < 3) return 0;
  const ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) {
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
}

export function reportProblem(r: ProgressReport, m: Model, s: StudyDef): void {
  const sense = s.objective.sense === 'min' ? tr('Minimizar', 'Minimise') : tr('Maximizar', 'Maximise');
  const obj = s.objective.terms.map((t) => `${fmtNum(t.weight, 3).replace(/[.,]?0+$/, '')} × ${t.name}`).join(' + ');
  const allInt = s.factors.every((f) => f.integer);
  const size = allInt ? s.factors.reduce((p, f) => p * (Math.floor(f.max) - Math.ceil(f.min) + 1), 1) : Infinity;
  r.begin(
    'problem',
    tr('1. Problema', '1. Problem'),
    tr(`Definir o espaço de procura: ${s.factors.length} parâmetro(s) a variar e o objetivo **${sense} ${obj}**.`, `Defining the search space: ${s.factors.length} parameter(s) to vary and the objective **${sense} ${obj}**.`),
    tr('Sem um objetivo único e intervalos fechados não é possível comparar cenários nem saber onde procurar.', 'Without a single objective and closed ranges it is impossible to compare scenarios or know where to search.'),
  );
  const ranges = s.factors.map((f) => `${f.param} ${tr('de', 'from')} ${fmtNum(f.min, f.integer ? 0 : 3)} ${tr('a', 'to')} ${fmtNum(f.max, f.integer ? 0 : 3)} (${tr('atual', 'current')} ${fmtNum(m.parameters?.[f.param]?.default ?? NaN, f.integer ? 0 : 3)})`);
  const cons = (s.constraints ?? []).map((c) => `${c.stat} ${c.op} ${fmtNum(c.value, 3)}`);
  r.done(
    'problem',
    `${ranges.join('; ')}. ` +
      (Number.isFinite(size)
        ? tr(`Há **${size.toLocaleString()} combinações** possíveis; simular todas com réplicas seria caro, por isso usa-se uma procura guiada.`, `There are **${size.toLocaleString()} possible combinations**; simulating them all with replications would be costly, so a guided search is used.`)
        : tr('O espaço é contínuo (infinitas combinações), por isso usa-se uma procura guiada.', 'The space is continuous (infinitely many combinations), so a guided search is used.')) +
      (cons.length ? ` ${tr('Restrições (na média):', 'Constraints (on the mean):')} ${cons.join('; ')}.` : ''),
  );
}

export function reportDesignStart(r: ProgressReport, s: StudyDef): void {
  const k = s.factors.length;
  const n = s.points ?? 10 * Math.max(1, k);
  r.begin(
    'design',
    tr('2. Desenho inicial (hipercubo latino)', '2. Initial design (Latin hypercube)'),
    tr(`Gerar ${n} cenários espalhados pelo espaço (semente ${s.seed ?? 1}).`, `Generating ${n} scenarios spread over the space (seed ${s.seed ?? 1}).`),
    tr(
      `O hipercubo latino cobre todo o intervalo de cada parâmetro com poucos cenários e sem supor a forma da resposta. Cerca de 10 cenários por parâmetro (aqui ${fmtNum(n / Math.max(1, k), 1)}) chegam para ajustar depois um modelo de previsão (kriging).`,
      `The Latin hypercube covers the whole range of each parameter with few scenarios and without assuming the shape of the response. About 10 scenarios per parameter (here ${fmtNum(n / Math.max(1, k), 1)}) are enough to fit a prediction model (kriging) later.`,
    ),
  );
}

export function reportDesignDone(r: ProgressReport, s: StudyDef, d: Design): void {
  const asked = s.points ?? 10 * Math.max(1, s.factors.length);
  const fewer = d.points.length < asked
    ? ' ' + tr(`(pediram-se ${asked}, mas com parâmetros inteiros só há ${d.points.length} combinações distintas nesta grelha; os repetidos foram retirados)`, `(${asked} were requested, but with integer parameters there are only ${d.points.length} distinct combinations on this grid; duplicates were removed)`)
    : '';
  const c = d.quality.maxCorrelation;
  const q =
    c < 0.1
      ? tr('os parâmetros variam de forma praticamente independente', 'the parameters vary almost independently')
      : c < 0.3
        ? tr('a correlação entre parâmetros é baixa, o que permite separar os seus efeitos', 'the correlation between parameters is low, so their effects can be told apart')
        : tr('a correlação entre parâmetros é alta; aumente o número de cenários ou mude a semente', 'the correlation between parameters is high; increase the number of scenarios or change the seed');
  r.done(
    'design',
    tr(`${d.points.length} cenários${fewer}, distância mínima ${fmtNum(d.quality.minDistance, 3)}, maior correlação ${fmtNum(c, 3)}: ${q}.`, `${d.points.length} scenarios${fewer}, minimum distance ${fmtNum(d.quality.minDistance, 3)}, largest correlation ${fmtNum(c, 3)}: ${q}.`),
  );
}

export function reportSimStart(r: ProgressReport, s: StudyDef, n: number): void {
  const reps = s.replications ?? 10;
  r.begin(
    'sim',
    tr('3. Simulação dos cenários', '3. Simulating the scenarios'),
    tr(`Simular ${n} cenários × ${reps} réplicas (duração ${fmtNum(s.length ?? 10000, 0)}, aquecimento ${fmtNum(s.warmup ?? 0, 0)}).`, `Simulating ${n} scenarios × ${reps} replications (length ${fmtNum(s.length ?? 10000, 0)}, warm-up ${fmtNum(s.warmup ?? 0, 0)}).`),
    tr(
      'As réplicas dão a média e o intervalo de confiança de cada cenário. Todos usam as mesmas sementes (números aleatórios comuns), por isso as diferenças entre cenários vêm dos parâmetros e não do acaso. O aquecimento retira o período inicial, ainda fora do regime normal.',
      'Replications give the mean and confidence interval of each scenario. All use the same seeds (common random numbers), so differences between scenarios come from the parameters and not from chance. The warm-up removes the initial period, not yet in steady state.',
    ),
  );
}

export function reportSimDone(r: ProgressReport, s: StudyDef, res: StudyResult, name: (i: number) => string): void {
  const sc = res.scenarios;
  const feas = sc.filter((x) => x.feasible);
  if (res.best < 0) {
    r.done('sim', tr(`Nenhum dos ${sc.length} cenários cumpre as restrições. Reveja as restrições ou alargue os intervalos.`, `None of the ${sc.length} scenarios meets the constraints. Review the constraints or widen the ranges.`));
    return;
  }
  const b = sc[res.best];
  const means = feas.map((x) => x.summary.mean);
  const lo = Math.min(...means), hi = Math.max(...means);
  const relHw = feas.reduce((a, x) => a + x.summary.halfWidth / (Math.abs(x.summary.mean) || 1), 0) / feas.length;
  const infl = s.factors
    .map((f) => ({ p: f.param, c: corr(sc.map((x) => x.point[f.param]), sc.map((x) => x.summary.mean)) }))
    .sort((a, c) => Math.abs(c.c) - Math.abs(a.c));
  const up = s.objective.sense === 'min' ? tr('piora', 'worsens') : tr('melhora', 'improves');
  const down = s.objective.sense === 'min' ? tr('melhora', 'improves') : tr('piora', 'worsens');
  const top = infl[0] && Math.abs(infl[0].c) >= 0.2
    ? ' ' + tr(`O parâmetro mais associado ao objetivo é **${infl[0].p}** (correlação ${fmtNum(infl[0].c, 2)}: quando aumenta, o objetivo ${infl[0].c > 0 ? up : down}).`, `The parameter most associated with the objective is **${infl[0].p}** (correlation ${fmtNum(infl[0].c, 2)}: as it increases, the objective ${infl[0].c > 0 ? up : down}).`)
    : '';
  r.done(
    'sim',
    tr(
      `${feas.length} de ${sc.length} cenários admissíveis; objetivo entre ${fmtNum(lo, 3)} e ${fmtNum(hi, 3)}, com intervalo de confiança médio de ±${pct(relHw)}. Melhor do desenho: **${name(res.best)}** (${ptLabel(s, b.point)}), ${fmtNum(b.summary.mean, 3)} ± ${fmtNum(b.summary.halfWidth, 3)}.${top} É o melhor dos cenários testados, não necessariamente o ótimo.`,
      `${feas.length} of ${sc.length} scenarios feasible; objective between ${fmtNum(lo, 3)} and ${fmtNum(hi, 3)}, with an average confidence interval of ±${pct(relHw)}. Best of the design: **${name(res.best)}** (${ptLabel(s, b.point)}), ${fmtNum(b.summary.mean, 3)} ± ${fmtNum(b.summary.halfWidth, 3)}.${top} It is the best of the scenarios tested, not necessarily the optimum.`,
    ),
  );
}

export function reportSeqStart(r: ProgressReport, n: number, max: number): void {
  r.begin(
    'seq',
    tr('4. Ciclo sequencial (kriging e melhoria esperada)', '4. Sequential loop (kriging and expected improvement)'),
    tr(`Ajustar o kriging estocástico aos ${n} cenários simulados e escolher onde simular a seguir (até ${max} cenários).`, `Fitting stochastic kriging to the ${n} simulated scenarios and choosing where to simulate next (up to ${max} scenarios).`),
    tr(
      'O kriging prevê o objetivo, e a incerteza dessa previsão, em todo o espaço, incluindo onde ainda não se simulou. A melhoria esperada equilibra aprofundar zonas promissoras e explorar zonas incertas, por isso encontra bons cenários com muito menos simulações do que testar tudo.',
      'Kriging predicts the objective, and the uncertainty of that prediction, over the whole space, including where nothing was simulated yet. Expected improvement balances refining promising areas and exploring uncertain ones, so it finds good scenarios with far fewer simulations than testing everything.',
    ),
  );
}

export function reportSeqIter(r: ProgressReport, s: StudyDef, i: IterationInfo): void {
  const added = i.added.map((p) => ptLabel(s, p)).join(' | ');
  r.doing('seq', tr(`Iteração ${i.iteration}: ${i.scenarios + i.added.length} cenários simulados…`, `Iteration ${i.iteration}: ${i.scenarios + i.added.length} scenarios simulated…`));
  r.log('seq', tr(`It. ${i.iteration}: melhoria esperada ${fmtNum(i.maxEI, 4)}, melhor previsto ${fmtNum(i.best, 3)}${added ? `; simula ${added}` : ''}`, `It. ${i.iteration}: expected improvement ${fmtNum(i.maxEI, 4)}, best predicted ${fmtNum(i.best, 3)}${added ? `; simulates ${added}` : ''}`));
}

export function reportSeqDone(r: ProgressReport, s: StudyDef, seq: SequentialResult, initialCount: number, designBest: number, name: (i: number) => string): void {
  const added = seq.scenarios.length - initialCount;
  if (seq.best < 0) {
    r.done('seq', `${seq.stopReason} ${tr('Nenhum cenário admissível.', 'No feasible scenario.')}`);
    return;
  }
  const b = seq.scenarios[seq.best];
  const sign = s.objective.sense === 'min' ? 1 : -1;
  const gain = Number.isFinite(designBest) ? (sign * (designBest - b.summary.mean)) / (Math.abs(designBest) || 1) : NaN;
  const fromLoop = seq.best >= initialCount;
  r.done(
    'seq',
    `${seq.stopReason} ` +
      tr(
        `Acrescentou ${added} cenário(s). ${fromLoop ? `O melhor passou a ser **${name(seq.best)}** (${ptLabel(s, b.point)}), ${fmtNum(b.summary.mean, 3)}${gain > 0 ? `, ${pct(gain)} melhor do que o melhor do desenho` : ''}.` : `O melhor continua a ser **${name(seq.best)}** do desenho inicial: o kriging não prevê melhorias relevantes noutras zonas.`}`,
        `Added ${added} scenario(s). ${fromLoop ? `The best is now **${name(seq.best)}** (${ptLabel(s, b.point)}), ${fmtNum(b.summary.mean, 3)}${gain > 0 ? `, ${pct(gain)} better than the best of the design` : ''}.` : `The best is still **${name(seq.best)}** from the initial design: kriging predicts no relevant improvement elsewhere.`}`,
      ),
  );
}

export function reportSelStart(r: ProgressReport, finals: number[], opts: { method: 'KN' | 'OCBA'; delta: number; alpha: number; n0: number; budget: number }, name: (i: number) => string): void {
  const names = list(finals.map((i) => name(i)));
  const kn = opts.method === 'KN';
  r.begin(
    'sel',
    tr(`5. Escolha do melhor (${opts.method})`, `5. Choosing the best (${opts.method})`),
    kn
      ? tr(`Comparar ${finals.length} finalistas (${names}) com réplicas novas: ${opts.n0} iniciais e depois uma a uma, eliminando os piores (δ = ${fmtNum(opts.delta, 3)}, confiança ${pct(1 - opts.alpha, 0)}).`, `Comparing ${finals.length} finalists (${names}) with new replications: ${opts.n0} first and then one at a time, eliminating the worst (δ = ${fmtNum(opts.delta, 3)}, confidence ${pct(1 - opts.alpha, 0)}).`)
      : tr(`Comparar ${finals.length} finalistas (${names}) repartindo ${opts.budget} réplicas novas pelos mais renhidos.`, `Comparing ${finals.length} finalists (${names}) by spreading ${opts.budget} new replications over the closest ones.`),
    tr(
      `Os finalistas são os cenários admissíveis cujo intervalo de confiança se sobrepõe ao do melhor: com os dados que já há, não se pode dizer qual é melhor. As réplicas novas são independentes das que os escolheram, para não favorecer quem teve sorte. ${kn ? 'O KN garante, com a confiança pedida, que o escolhido está a menos de δ do verdadeiro melhor.' : 'O OCBA gasta o orçamento onde a decisão é mais incerta e estima a probabilidade de a escolha estar certa.'}`,
      `The finalists are the feasible scenarios whose confidence interval overlaps the best one's: with the data so far, it is not possible to say which is better. The new replications are independent of those used to pick them, so lucky scenarios are not favoured. ${kn ? 'KN guarantees, with the requested confidence, that the chosen one is within δ of the true best.' : 'OCBA spends the budget where the decision is most uncertain and estimates the probability that the choice is right.'}`,
    ),
  );
}

export function reportSelDone(r: ProgressReport, sel: SelectionResult, finals: number[], name: (i: number) => string): void {
  const b = sel.systems[sel.best];
  const elim = sel.systems
    .map((x, i) => ({ x, i }))
    .filter((o) => o.x.eliminatedAt !== undefined)
    .sort((a, c) => a.x.eliminatedAt! - c.x.eliminatedAt!)
    .map((o) => tr(`${name(finals[o.i])} na réplica ${o.x.eliminatedAt}`, `${name(finals[o.i])} at replication ${o.x.eliminatedAt}`));
  const alive = sel.systems.filter((x, i) => i !== sel.best && x.eliminatedAt === undefined).length;
  r.done(
    'sel',
    tr(`Escolhido **${name(finals[sel.best])}**, objetivo ${fmtNum(b.mean, 3)} em ${b.n} réplicas novas (${sel.totalReplications} no total).`, `Chosen **${name(finals[sel.best])}**, objective ${fmtNum(b.mean, 3)} over ${b.n} new replications (${sel.totalReplications} in total).`) +
      (sel.method === 'KN'
        ? (elim.length ? ` ${tr('Eliminados:', 'Eliminated:')} ${elim.join('; ')}.` : '') + (alive ? ` ${tr(`${alive} ainda em competição quando se chegou ao limite de réplicas.`, `${alive} still competing when the replication limit was reached.`)}` : '')
        : ` ${tr('Probabilidade aproximada de a escolha estar certa:', 'Approximate probability that the choice is right:')} ${pct(sel.pcs ?? 0)}.`),
  );
}

export function reportFinal(
  r: ProgressReport,
  m: Model,
  s: StudyDef,
  res: StudyResult,
  sel: SelectionResult,
  finals: number[],
  info: { initialCount: number; sequential: boolean; delta: number },
  name: (i: number) => string,
): void {
  const b = sel.systems[sel.best];
  const sign = s.objective.sense === 'min' ? 1 : -1;
  const why: string[] = [];
  const n = res.scenarios.length;
  why.push(
    info.sequential
      ? tr(`Foi escolhido entre ${n} cenários simulados (${info.initialCount} do desenho inicial e ${n - info.initialCount} propostos pelo ciclo sequencial), dos quais ${finals.length} ficaram finalistas por serem estatisticamente próximos do melhor.`, `It was chosen among ${n} simulated scenarios (${info.initialCount} from the initial design and ${n - info.initialCount} proposed by the sequential loop), of which ${finals.length} became finalists for being statistically close to the best.`)
      : tr(`Foi escolhido entre ${n} cenários simulados do desenho inicial (o ciclo sequencial não foi corrido, por isso pode haver melhores), dos quais ${finals.length} ficaram finalistas.`, `It was chosen among ${n} simulated scenarios of the initial design (the sequential loop was not run, so better ones may exist), of which ${finals.length} became finalists.`),
  );
  why.push(
    sel.method === 'KN'
      ? tr(`O KN, com réplicas novas, garante com ${pct(1 - (s.selection?.alpha ?? 0.05), 0)} de confiança que está a menos de δ = ${fmtNum(info.delta, 3)} do verdadeiro melhor dos finalistas.`, `KN, with new replications, guarantees with ${pct(1 - (s.selection?.alpha ?? 0.05), 0)} confidence that it is within δ = ${fmtNum(info.delta, 3)} of the true best of the finalists.`)
      : tr(`O OCBA estima em ${pct(sel.pcs ?? 0)} a probabilidade de a escolha estar certa.`, `OCBA estimates a ${pct(sel.pcs ?? 0)} probability that the choice is right.`),
  );
  const others = sel.systems.map((x, i) => ({ x, i })).filter((o) => o.i !== sel.best).sort((a, c) => sign * (a.x.mean - c.x.mean));
  if (others.length) {
    const o = others[0];
    const diff = sign * (o.x.mean - b.mean);
    why.push(
      diff < info.delta
        ? tr(`O 2.º melhor, ${name(finals[o.i])} (${ptLabel(s, o.x.point)}), fica a ${fmtNum(Math.abs(diff), 3)}, menos do que δ: na prática são equivalentes, por isso pode preferir o que for mais barato ou fácil de pôr em prática.`, `The runner-up, ${name(finals[o.i])} (${ptLabel(s, o.x.point)}), is ${fmtNum(Math.abs(diff), 3)} away, less than δ: in practice they are equivalent, so you may prefer whichever is cheaper or easier to implement.`)
        : tr(`O 2.º melhor, ${name(finals[o.i])}, fica a ${fmtNum(diff, 3)} (${pct(diff / (Math.abs(b.mean) || 1))} pior).`, `The runner-up, ${name(finals[o.i])}, is ${fmtNum(diff, 3)} away (${pct(diff / (Math.abs(b.mean) || 1))} worse).`),
    );
  }
  const changes = s.factors
    .map((f) => ({ f, cur: m.parameters?.[f.param]?.default, v: b.point[f.param] }))
    .filter((c) => c.cur !== undefined && Math.abs(c.cur - c.v) > 1e-9)
    .map((c) => `${c.f.param} ${fmtNum(c.cur!, c.f.integer ? 0 : 3)} → ${fmtNum(c.v, c.f.integer ? 0 : 3)}`);
  why.push(changes.length ? tr(`Em relação aos valores atuais do modelo muda: ${changes.join(', ')}.`, `Compared with the model's current values it changes: ${changes.join(', ')}.`) : tr('Coincide com os valores atuais do modelo: não há nada a mudar.', "It matches the model's current values: nothing to change."));
  if (s.constraints?.length) why.push(tr('Cumpre as restrições (na média das réplicas).', 'It meets the constraints (on the mean of the replications).'));
  const edge = s.factors.filter((f) => !f.integer || f.max - f.min > 1).filter((f) => b.point[f.param] <= f.min + 1e-9 || b.point[f.param] >= f.max - 1e-9);
  if (edge.length)
    why.push(
      tr(`Atenção: ${list(edge.map((f) => `**${f.param}** = ${fmtNum(b.point[f.param], f.integer ? 0 : 3)} (${b.point[f.param] <= f.min + 1e-9 ? 'mínimo' : 'máximo'})`))} está no limite do intervalo; o ótimo pode estar fora dele. Se fizer sentido, alargue o intervalo e repita.`, `Note: ${list(edge.map((f) => `**${f.param}** = ${fmtNum(b.point[f.param], f.integer ? 0 : 3)} (${b.point[f.param] <= f.min + 1e-9 ? 'minimum' : 'maximum'})`))} is at the edge of its range; the optimum may lie outside it. If it makes sense, widen the range and repeat.`),
    );
  r.finish(
    tr(`Recomenda-se o **${name(finals[sel.best])}**: ${ptLabel(s, b.point)}, com objetivo ${fmtNum(b.mean, 3)} (desvio-padrão ${fmtNum(b.std, 3)}).`, `The recommendation is **${name(finals[sel.best])}**: ${ptLabel(s, b.point)}, with objective ${fmtNum(b.mean, 3)} (standard deviation ${fmtNum(b.std, 3)}).`),
    why,
  );
}
