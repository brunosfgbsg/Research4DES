/** Paleta de tipos de objeto: arrastar para a tela (rato ou toque), ou tocar para acrescentar. */
import type { EditorStore } from '../../app/editorStore';
import { availableTypes, getType } from '../../app/modelOps';
import { BASE_LIBRARY } from '../../engine';
import { esc } from '../util';

export interface PaletteTarget {
  isOver(clientX: number, clientY: number): boolean;
  place(type: string, clientX?: number, clientY?: number): void;
  hoverDrop(clientX?: number, clientY?: number): void;
}

export function createPalette(store: EditorStore, target: PaletteTarget): HTMLElement {
  const el = document.createElement('div');
  el.className = 'palette';
  let lastKey = '';

  function render(): void {
    const types = availableTypes(store.model);
    const key = types.join('|');
    if (key === lastKey) return;
    lastKey = key;
    const descr = (name: string) =>
      store.model.objectTypes?.find((t) => t.name === name)?.description ?? BASE_LIBRARY.find((t) => t.name === name)?.description ?? '';
    const item = (t: string) => {
      const rt = getType(store.model, t);
      const base = rt.lineage[0];
      const label = rt.label && t === base ? rt.label : t;
      return `<div class="palette-item t-${esc(base)}" data-type="${esc(t)}" title="${esc(descr(t))}">
            ${rt.icon ? `<span class="pal-icon">${esc(rt.icon)}</span>` : '<span class="swatch"></span>'}<span>${esc(label)}</span></div>`;
    };
    const flow = types.filter((t) => getType(store.model, t).group === 'fluxo');
    const others = types.filter((t) => !flow.includes(t) && getType(store.model, t).group !== 'interno');
    el.innerHTML =
      `<h3>Fluxo do processo</h3>${flow.map(item).join('')}` +
      `<details class="pal-group"${others.some((t) => store.model.objects.some((o) => o.type === t)) ? ' open' : ''}><summary>Objetos</summary>${others.map(item).join('')}</details>` +
      `<p class="muted small">Arraste para a tela ou toque para acrescentar.</p>`;
    el.querySelectorAll<HTMLElement>('.palette-item').forEach(bindItem);
  }

  /** Arrastar com o rato ou o dedo. Com toque: arrastar para fora da paleta ou manter premido. */
  function bindItem(item: HTMLElement): void {
    let st: { id: number; x: number; y: number; t: number; touch: boolean; drag: boolean; ghost?: HTMLElement; timer?: number } | null = null;
    const type = item.dataset.type!;
    const begin = () => {
      if (!st || st.drag) return;
      st.drag = true;
      const g = document.createElement('div');
      g.className = 'drag-ghost';
      g.innerHTML = item.innerHTML;
      document.body.append(g);
      st.ghost = g;
      item.classList.add('dragging');
      try {
        item.setPointerCapture(st.id);
      } catch {
        /* sem captura */
      }
    };
    const moveGhost = (x: number, y: number) => {
      if (!st?.ghost) return;
      st.ghost.style.left = `${x}px`;
      st.ghost.style.top = `${y}px`;
      const over = target.isOver(x, y);
      st.ghost.classList.toggle('ok', over);
      if (over) target.hoverDrop(x, y);
      else target.hoverDrop();
    };
    const onCancel = (e: PointerEvent) => {
      if (st && e.pointerId === st.id) end();
    };
    const end = () => {
      if (st?.drag) target.hoverDrop();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      if (st?.timer) clearTimeout(st.timer);
      st?.ghost?.remove();
      item.classList.remove('dragging');
      st = null;
    };
    // os movimentos seguem-se na janela inteira (não depende da captura do ponteiro)
    const onMove = (e: PointerEvent) => {
      if (!st || e.pointerId !== st.id) return;
      const dx = e.clientX - st.x, dy = e.clientY - st.y;
      if (!st.drag) {
        if (Math.hypot(dx, dy) < 6) return;
        if (st.touch) {
          // movimento no sentido do scroll da paleta: deixa fazer scroll
          const cs = getComputedStyle(el);
          const horizontal = cs.display === 'flex' && cs.flexDirection.startsWith('row');
          const alongScroll = horizontal ? Math.abs(dx) > Math.abs(dy) : Math.abs(dy) > Math.abs(dx);
          if (alongScroll) {
            end();
            return;
          }
          if (st.timer) clearTimeout(st.timer);
        }
        begin();
      }
      moveGhost(e.clientX, e.clientY);
    };
    const onUp = (e: PointerEvent) => {
      if (!st || e.pointerId !== st.id) return;
      const wasDrag = st.drag;
      end();
      if (wasDrag) {
        if (target.isOver(e.clientX, e.clientY)) target.place(type, e.clientX, e.clientY);
      } else if (e.type === 'pointerup') target.place(type);
    };
    item.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const touch = e.pointerType !== 'mouse';
      end();
      st = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), touch, drag: false };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      if (touch) {
        st.timer = window.setTimeout(() => {
          begin();
          moveGhost(e.clientX, e.clientY);
          navigator.vibrate?.(10);
        }, 280);
      } else e.preventDefault();
    });
    // durante o arrasto com o dedo, impedir o scroll da página
    item.addEventListener('touchmove', (e) => st?.drag && e.preventDefault(), { passive: false });
    item.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  store.subscribe(render);
  render();
  return el;
}
