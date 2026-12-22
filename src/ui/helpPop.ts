/**
 * Pop-up de ajuda das propriedades: ao clicar no título de um campo aparece uma descrição curta
 * do que ele representa. O título cria-se com helpTitle(); um só ouvinte no documento trata de todos.
 */
import { tr } from '../app/i18n';
import { visibleArea } from './keyboardSafe';
import { esc } from './util';

const GAP = 6;
const EDGE = 8;

/** Título de um campo que mostra a ajuda ao ser clicado. */
export const helpTitle = (label: string, help: string): string => `<span class="help-title" data-help="${esc(help)}">${esc(label)}</span>`;

export function startHelpPop(): void {
  let pop: HTMLElement | null = null;
  let anchor: HTMLElement | null = null;

  const close = () => {
    pop?.remove();
    pop = anchor = null;
  };

  const open = (title: HTMLElement) => {
    close();
    anchor = title;
    pop = document.createElement('div');
    pop.className = 'help-pop';
    pop.setAttribute('role', 'status');
    pop.dataset.notr = '';
    pop.innerHTML = `<strong>${esc((title.textContent ?? '').trim())}</strong><p>${esc(title.dataset.help ?? '')}</p>
      <button type="button" class="icon-btn small" aria-label="${tr('Fechar', 'Close')}">✕</button>`;
    pop.querySelector('button')!.addEventListener('click', close);
    document.body.append(pop);
    // por baixo do título; se não couber (ecrã pequeno ou teclado aberto), por cima
    const r = title.getBoundingClientRect();
    const area = visibleArea();
    const below = r.bottom + GAP;
    const top = below + pop.offsetHeight + EDGE <= area.bottom ? below : r.top - GAP - pop.offsetHeight;
    pop.style.top = `${Math.max(area.top + EDGE, top)}px`;
    pop.style.left = `${Math.max(EDGE, Math.min(r.left, window.innerWidth - pop.offsetWidth - EDGE))}px`;
  };

  const titleOf = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>('[data-help]') ?? null;

  // Sem isto, o campo em edição perdia o foco antes do clique e o painel era redesenhado, perdendo-o.
  document.addEventListener('mousedown', (e) => titleOf(e) && e.preventDefault());
  document.addEventListener('click', (e) => {
    const title = titleOf(e);
    if (!title) return;
    // o título está dentro do <label>: não abre o teclado nem muda a caixa de verificação
    e.preventDefault();
    if (title === anchor) close();
    else open(title);
  });
  document.addEventListener('pointerdown', (e) => {
    if (pop && !pop.contains(e.target as Node) && titleOf(e) !== anchor) close();
  }, true);
  // Esc fecha só a pop-up, não a janela que está por baixo
  window.addEventListener('keydown', (e) => {
    if (!pop) return;
    if (e.key === 'Escape') e.stopImmediatePropagation();
    if (e.key === 'Escape' || e.key === 'Tab') close();
  }, true);
  window.addEventListener('scroll', (e) => {
    if (pop && !pop.contains(e.target as Node)) close();
  }, true);
  window.addEventListener('resize', close);
  // o painel foi redesenhado ou escondido
  new MutationObserver(() => {
    if (anchor && !anchor.getClientRects().length) close();
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
}
