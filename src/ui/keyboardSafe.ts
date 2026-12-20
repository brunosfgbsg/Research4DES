/**
 * Teclado no ecrã (iPhone, iPad): o campo que se está a editar nunca fica escondido.
 *
 * - Segue a área visível (visualViewport) e publica-a nas variáveis CSS --vv-top e --vv-h.
 * - Com o teclado aberto, a classe "kb-open" no <html> faz os painéis e janelas caberem na
 *   área acima do teclado (ver styles.css).
 * - Sempre que um campo ganha foco, o teclado abre, um painel muda de tamanho ou um menu
 *   aparece ou desaparece, o campo com foco é trazido para a área visível.
 */
const MARGIN = 12;
/** Diferença mínima (px) entre a janela e a área visível para se considerar o teclado aberto. */
const KB_MIN = 80;

const isEditable = (el: Element | null): el is HTMLElement =>
  !!el &&
  (el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement ||
    (el instanceof HTMLInputElement && !['button', 'submit', 'checkbox', 'radio', 'range', 'color', 'file', 'hidden'].includes(el.type)) ||
    (el instanceof HTMLElement && el.isContentEditable));

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 1) return p;
  }
  return null;
}

/** Área visível (sem o teclado), nas coordenadas de getBoundingClientRect. */
export function visibleArea(): { top: number; bottom: number; keyboard: number } {
  const vv = window.visualViewport;
  const top = vv ? vv.offsetTop : 0;
  const h = vv ? vv.height : window.innerHeight;
  return { top, bottom: top + h, keyboard: Math.max(0, window.innerHeight - h - top) };
}

/** Traz o elemento para dentro da área visível, deslocando os painéis que o contêm. */
export function revealField(el: HTMLElement): void {
  if (!el.isConnected) return;
  const area = visibleArea();
  const top = area.top + MARGIN;
  const bottom = area.bottom - MARGIN;
  for (let i = 0; i < 4; i++) {
    const r = el.getBoundingClientRect();
    if (r.height === 0 && r.width === 0) return;
    // campo mais alto do que a área: mostra o início
    const delta = r.bottom > bottom ? Math.min(r.bottom - bottom, r.top - top) : r.top < top ? r.top - top : 0;
    if (Math.abs(delta) < 1) return;
    let sc = scrollParent(el);
    let moved = false;
    while (sc && !moved) {
      const before = sc.scrollTop;
      sc.scrollTop = before + delta;
      moved = Math.abs(sc.scrollTop - before) >= 1;
      if (!moved) sc = scrollParent(sc);
    }
    if (!moved) return;
  }
}

export function startKeyboardSafe(): void {
  const root = document.documentElement;
  let pending = 0;
  const update = () => {
    pending = 0;
    const vv = window.visualViewport;
    const area = visibleArea();
    root.style.setProperty('--vv-top', `${vv ? vv.offsetTop : 0}px`);
    root.style.setProperty('--vv-h', `${area.bottom - area.top}px`);
    const focused = document.activeElement;
    const open = area.keyboard >= KB_MIN && isEditable(focused);
    root.classList.toggle('kb-open', open);
    if (isEditable(focused)) revealField(focused);
  };
  const schedule = () => {
    if (!pending) pending = requestAnimationFrame(update);
  };
  window.visualViewport?.addEventListener('resize', schedule);
  window.visualViewport?.addEventListener('scroll', schedule);
  window.addEventListener('resize', schedule);
  document.addEventListener('focusin', (e) => {
    if (!isEditable(e.target as Element)) return;
    schedule();
    // o teclado demora a abrir: volta a confirmar depois da animação
    setTimeout(schedule, 350);
  });
  document.addEventListener('focusout', () => setTimeout(schedule, 50));
  // menus e propriedades que aparecem ou desaparecem mudam a posição do campo com foco
  new MutationObserver(() => {
    if (isEditable(document.activeElement)) schedule();
  }).observe(document.body, { childList: true, subtree: true });
  update();
}
