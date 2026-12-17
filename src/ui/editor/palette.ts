/** Paleta de tipos de objeto: arrastar para a tela, ou clicar para pôr ao centro. */
import type { EditorStore } from '../../app/editorStore';
import { addObject, availableTypes, getType } from '../../app/modelOps';
import { BASE_LIBRARY } from '../../engine';
import { esc } from '../util';

export function createPalette(store: EditorStore, center: () => { x: number; y: number }): HTMLElement {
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
    el.innerHTML = `<h3>Objetos</h3>` +
      types
        .map((t) => {
          const base = getType(store.model, t).lineage[0];
          return `<div class="palette-item t-${esc(base)}" draggable="true" data-type="${esc(t)}" title="${esc(descr(t))}">
            <span class="swatch"></span><span>${esc(t)}</span></div>`;
        })
        .join('') +
      `<p class="muted small">Arraste para a tela ou clique para acrescentar.</p>`;
    el.querySelectorAll<HTMLElement>('.palette-item').forEach((item) => {
      item.addEventListener('dragstart', (e) => {
        e.dataTransfer!.setData('application/x-r4des-type', item.dataset.type!);
        e.dataTransfer!.effectAllowed = 'copy';
      });
      item.addEventListener('click', () => {
        const c = center();
        let id = '';
        store.edit((m) => {
          id = addObject(m, item.dataset.type!, Math.round(c.x / 10) * 10 + Math.round(Math.random() * 4) * 10, Math.round(c.y / 10) * 10);
        });
        store.select({ kind: 'object', id });
      });
    });
  }
  store.subscribe(render);
  render();
  return el;
}
