/** Separador Ajuda das Definições: o que faz cada bloco e cada função do construtor de expressões. */
import { blockEntries, functionGroups } from '../app/helpTexts';
import { tr } from '../app/i18n';
import { esc } from './util';

export function createHelpTab(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'help-tab';
  const blocks = blockEntries()
    .map((b) => `<dt><span class="ht-icon">${esc(b.icon)}</span>${esc(b.label)}</dt><dd data-notr>${esc(b.text)}</dd>`)
    .join('');
  const groups = functionGroups()
    .map(
      (g) => `<h3>${esc(g.title)}</h3>${g.note ? `<p class="muted small">${esc(g.note)}</p>` : ''}
        <dl>${g.items.map((f) => `<dt><code>${esc(f.use)}</code></dt><dd>${esc(f.text)}</dd>`).join('')}</dl>`,
    )
    .join('');
  el.innerHTML = `
    <div class="ht-switch">
      <button type="button" data-ht="blocks" aria-pressed="true">${tr('Blocos', 'Blocks')}</button>
      <button type="button" data-ht="funcs" aria-pressed="false">${tr('Funções', 'Functions')}</button>
    </div>
    <div data-hb="blocks">
      <p class="muted small">${tr('O que faz cada bloco de modelação.', 'What each modelling block does.')}</p>
      <dl>${blocks}</dl>
    </div>
    <div data-hb="funcs" data-notr hidden>
      <p class="muted small">${tr('O que faz cada função do construtor de expressões (botão ƒx).', 'What each function of the expression builder does (ƒx button).')}</p>
      ${groups}
    </div>`;
  el.querySelectorAll<HTMLButtonElement>('[data-ht]').forEach((b) =>
    b.addEventListener('click', () => {
      el.querySelectorAll('[data-ht]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      el.querySelectorAll<HTMLElement>('[data-hb]').forEach((p) => (p.hidden = p.dataset.hb !== b.dataset.ht));
      const sc = el.closest('.settings');
      if (sc) sc.scrollTop = 0;
    }),
  );
  return el;
}
