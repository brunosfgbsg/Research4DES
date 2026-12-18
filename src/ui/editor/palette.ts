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
    const item = (t: string) => {
      const rt = getType(store.model, t);
      const base = rt.lineage[0];
      const label = rt.label && t === base ? rt.label : t;
      return `<div class="palette-item t-${esc(base)}" draggable="true" data-type="${esc(t)}" title="${esc(descr(t))}">
            ${rt.icon ? `<span class="pal-icon">${esc(rt.icon)}</span>` : '<span class="swatch"></span>'}<span>${esc(label)}</span></div>`;
    };
    const flow = types.filter((t) => getType(store.model, t).group === 'fluxo');
    const others = types.filter((t) => !flow.includes(t));
    el.innerHTML =
      `<h3>Fluxo do processo</h3>${flow.map(item).join('')}` +
      `<details class="pal-group"${others.some((t) => store.model.objects.some((o) => o.type === t)) ? ' open' : ''}><summary>Objetos</summary>${others.map(item).join('')}</details>` +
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
