/** Separador Modelo: nome, descrição, unidade de tempo e aspeto 3D das entidades. */
import type { EditorStore } from '../../app/editorStore';
import { tr } from '../../app/i18n';
import { fieldHelp } from '../../app/helpTexts';
import { helpTitle } from '../helpPop';
import { esc } from '../util';

export function createModelInfo(store: EditorStore, onMessage: (msg: string, isError?: boolean) => void): HTMLElement {
  const el = document.createElement('div');
  el.className = 'model-info';
  let lastKey = '';
  const commit = (fn: (m: typeof store.model) => void) => {
    const err = store.edit(fn);
    if (err) onMessage(err, true);
  };
  function render(): void {
    const m = store.model;
    const key = JSON.stringify([m.name, m.description, m.timeUnit, m.entityVisual, m.objects.length, m.links.length]);
    if (key === lastKey || el.contains(document.activeElement)) return;
    lastKey = key;
    el.innerHTML = `
      <h3>${tr('Modelo', 'Model')}</h3>
      <label class="field">${helpTitle(tr('Nome', 'Name'), fieldHelp('modelName'))}<input id="m-name" value="${esc(m.name)}"></label>
      <label class="field">${helpTitle(tr('Descrição', 'Description'), fieldHelp('modelDescription'))}<textarea id="m-desc" rows="3">${esc(m.description ?? '')}</textarea></label>
      <label class="field">${helpTitle(tr('Unidade de tempo', 'Time unit'), fieldHelp('modelUnit'))}<input id="m-unit" value="${esc(m.timeUnit ?? '')}" placeholder="${tr('ex.: min', 'e.g. min')}"></label>
      <label class="field">${helpTitle(tr('Modelo 3D das entidades (endereço .glb)', '3D model of the entities (.glb address)'), fieldHelp('modelEntity'))}<input id="m-ent" value="${esc(m.entityVisual?.model ?? '')}" placeholder="${tr('vazio = esfera', 'empty = sphere')}"></label>
      <p class="muted small">${tr(`${m.objects.length} objetos, ${m.links.length} ligações.`, `${m.objects.length} objects, ${m.links.length} connections.`)}</p>`;
    el.querySelector<HTMLInputElement>('#m-ent')!.addEventListener('change', (e) =>
      commit((mm) => {
        const url = (e.target as HTMLInputElement).value.trim();
        if (url) mm.entityVisual = { ...(mm.entityVisual ?? {}), model: url };
        else delete mm.entityVisual;
      }),
    );
    el.querySelector<HTMLInputElement>('#m-name')!.addEventListener('change', (e) =>
      commit((mm) => void (mm.name = (e.target as HTMLInputElement).value.trim() || tr('Modelo sem nome', 'Untitled model'))),
    );
    el.querySelector<HTMLTextAreaElement>('#m-desc')!.addEventListener('change', (e) =>
      commit((mm) => void (mm.description = (e.target as HTMLTextAreaElement).value.trim() || undefined)),
    );
    el.querySelector<HTMLInputElement>('#m-unit')!.addEventListener('change', (e) =>
      commit((mm) => void (mm.timeUnit = (e.target as HTMLInputElement).value.trim() || undefined)),
    );
  }
  el.addEventListener('focusout', () => setTimeout(render, 0));
  store.subscribe(render);
  render();
  return el;
}
