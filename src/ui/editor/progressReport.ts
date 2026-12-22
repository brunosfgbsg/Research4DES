/**
 * Relatório de progresso da Decisão autónoma: para cada parte do processo mostra o que está a ser
 * feito, porquê, e a conclusão quando termina. Fecha com a conclusão final e a sua justificação.
 * O elemento é criado uma vez e mantém-se entre renderizações da vista (não perde o scroll).
 */
import { tr } from '../../app/i18n';
import { esc, fmtNum } from '../util';

type StepState = 'run' | 'ok' | 'err' | 'stop';

interface Step {
  id: string;
  title: string;
  doing: string;
  why: string;
  /** Linhas de progresso (por exemplo, uma por iteração). */
  log: string[];
  conclusion?: string;
  state: StepState;
  t0: number;
  ms?: number;
}

export interface ProgressReport {
  element: HTMLElement;
  reset(): void;
  begin(id: string, title: string, doing: string, why: string): void;
  doing(id: string, text: string): void;
  log(id: string, line: string): void;
  done(id: string, conclusion: string): void;
  fail(id: string, msg: string): void;
  finish(conclusion: string, why: string[]): void;
  hasContent(): boolean;
  text(): string;
}

/** Converte **negrito** em <strong> depois de escapar o texto. */
const rich = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
const plain = (s: string) => s.replace(/\*\*(.+?)\*\*/g, '$1');

export function createProgressReport(onExport: (text: string) => void): ProgressReport {
  const el = document.createElement('section');
  el.className = 'study-card report-card';
  el.innerHTML = `
    <div class="report-head"><h3>${tr('Relatório de progresso', 'Progress report')}</h3>
      <button type="button" class="link-btn" data-rep="export" hidden>${tr('Exportar', 'Export')}</button></div>
    <div class="report-body" aria-live="polite"></div>`;
  const body = el.querySelector<HTMLElement>('.report-body')!;
  const exportBtn = el.querySelector<HTMLButtonElement>('[data-rep=export]')!;
  let steps: Step[] = [];
  let final: { conclusion: string; why: string[] } | null = null;
  let timer = 0;
  /** Segue o fim do relatório enquanto o utilizador não subir para ler o que ficou para trás. */
  let follow = true;
  let jumpToFinal = false;
  body.addEventListener('scroll', () => {
    follow = body.scrollHeight - body.scrollTop - body.clientHeight < 40;
  }, { passive: true });

  const find = (id: string) => steps.find((s) => s.id === id);
  const icon = (s: StepState) => (s === 'run' ? '<i class="rep-spin" aria-hidden="true"></i>' : s === 'ok' ? '✓' : s === 'stop' ? '■' : '!');
  const secs = (ms: number) => {
    const s = ms / 1000;
    if (s < 0.05) return `< ${fmtNum(0.1, 1)} s`;
    if (s < 60) return `${fmtNum(s, 1)} s`;
    const m = Math.floor(s / 60);
    return `${m} min ${String(Math.round(s - 60 * m)).padStart(2, '0')} s`;
  };
  /** Tempo de cada etapa e total (soma das etapas, sem contar pausas entre passos feitos à mão). */
  const times = () => {
    const per = steps.map((s) => ({ title: s.title, ms: s.ms ?? 0 }));
    return { per, total: per.reduce((a, x) => a + x.ms, 0) };
  };

  function paint(): void {
    timer = 0;
    if (!steps.length) {
      body.innerHTML = `<p class="muted small">${tr(
        'Aqui aparece, passo a passo, o que a análise está a fazer, porquê, e o que se concluiu de cada parte. Escolha o Processo autónomo ou o Processo passo-a-passo.',
        'Here you will see, step by step, what the analysis is doing, why, and what was concluded from each part. Choose the Autonomous process or the Step-by-step process.',
      )}</p>`;
      exportBtn.hidden = true;
      return;
    }
    exportBtn.hidden = false;
    body.innerHTML = `<ol class="rep-steps">${steps
      .map(
        (s) => `<li class="rep-step ${s.state}">
          <div class="rep-title"><span class="rep-icon">${icon(s.state)}</span><strong>${esc(s.title)}</strong>${s.ms !== undefined && s.ms >= 100 ? `<span class="muted small rep-time">${secs(s.ms)}</span>` : ''}</div>
          <p class="rep-doing">${rich(s.doing)}</p>
          <p class="rep-why"><span class="rep-label">${tr('Porquê', 'Why')}</span> ${rich(s.why)}</p>
          ${s.log.length ? `<ul class="rep-log">${s.log.map((l) => `<li>${rich(l)}</li>`).join('')}</ul>` : ''}
          ${s.conclusion ? `<p class="rep-concl"><span class="rep-label">${tr('Conclusão', 'Conclusion')}</span> ${rich(s.conclusion)}</p>` : ''}
        </li>`,
      )
      .join('')}</ol>
      ${final ? `<div class="rep-final"><h4>${tr('Conclusão final', 'Final conclusion')}</h4><p>${rich(final.conclusion)}</p>
        <h4>${tr('Justificação', 'Justification')}</h4><ul>${final.why.map((w) => `<li>${rich(w)}</li>`).join('')}</ul>
        ${(() => {
          const tm = times();
          return `<h4>${tr('Tempo decorrido', 'Elapsed time')}: ${secs(tm.total)}</h4><table class="rep-times">${tm.per.map((x) => `<tr><td>${esc(x.title)}</td><td class="num">${secs(x.ms)}</td></tr>`).join('')}</table>`;
        })()}</div>` : ''}`;
    const fin = body.querySelector<HTMLElement>('.rep-final');
    if (jumpToFinal && fin) {
      jumpToFinal = false;
      body.scrollTop = fin.offsetTop - body.offsetTop - 8;
    } else if (follow) body.scrollTop = body.scrollHeight;
  }
  /** Agrupa atualizações rápidas (iterações, réplicas) num só desenho por frame. */
  const schedule = () => {
    if (!timer) timer = requestAnimationFrame(paint);
  };
  exportBtn.addEventListener('click', () => onExport(api.text()));

  const api: ProgressReport = {
    element: el,
    reset() {
      steps = [];
      final = null;
      follow = true;
      paint();
    },
    begin(id, title, doing, why) {
      steps = steps.filter((s) => s.id !== id);
      final = null;
      steps.push({ id, title, doing, why, log: [], state: 'run', t0: performance.now() });
      follow = true;
      schedule();
    },
    doing(id, text) {
      const s = find(id);
      if (s) s.doing = text;
      schedule();
    },
    log(id, line) {
      find(id)?.log.push(line);
      schedule();
    },
    done(id, conclusion) {
      const s = find(id);
      if (!s) return;
      s.conclusion = conclusion;
      s.state = 'ok';
      s.ms = performance.now() - s.t0;
      schedule();
    },
    fail(id, msg) {
      const s = find(id);
      if (!s) return;
      const stopped = /interromp|cancel/i.test(msg);
      s.conclusion = stopped ? tr('Interrompido pelo utilizador.', 'Stopped by the user.') : msg;
      s.state = stopped ? 'stop' : 'err';
      s.ms = performance.now() - s.t0;
      schedule();
    },
    finish(conclusion, why) {
      final = { conclusion, why };
      jumpToFinal = true;
      schedule();
    },
    hasContent: () => steps.length > 0,
    text() {
      const L: string[] = [tr('Relatório de progresso', 'Progress report'), ''];
      steps.forEach((s) => {
        L.push(`${s.title}${s.ms !== undefined ? ` (${secs(s.ms)})` : ''}`);
        L.push(`   ${plain(s.doing)}`);
        L.push(`   ${tr('Porquê', 'Why')}: ${plain(s.why)}`);
        s.log.forEach((l) => L.push(`   - ${plain(l)}`));
        if (s.conclusion) L.push(`   ${tr('Conclusão', 'Conclusion')}: ${plain(s.conclusion)}`);
        L.push('');
      });
      if (final) {
        L.push(tr('Conclusão final', 'Final conclusion'), plain(final.conclusion), '', tr('Justificação', 'Justification'));
        final.why.forEach((w) => L.push(`- ${plain(w)}`));
        const tm = times();
        L.push('', `${tr('Tempo decorrido', 'Elapsed time')}: ${secs(tm.total)}`);
        tm.per.forEach((x) => L.push(`- ${x.title}: ${secs(x.ms)}`));
      }
      return L.join('\n');
    },
  };
  paint();
  return api;
}
