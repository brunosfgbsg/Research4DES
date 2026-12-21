/**
 * Estado de validação do modelo na barra de topo: "Modelo válido" a verde quando o modelo pode
 * ser corrido e verificado, ou "N problemas" a vermelho. Tocar nos problemas abre a lista;
 * tocar num problema de um bloco seleciona esse bloco.
 */
import type { EditorStore } from '../../app/editorStore';
import { tr } from '../../app/i18n';
import { BASE_LIBRARY, validateModel } from '../../engine';
import { esc } from '../util';
import { openModal } from './dialogs';

/** Problemas do modelo completo (incluindo os subprocessos). */
export function modelProblems(store: EditorStore): string[] {
  try {
    return validateModel(store.fullModel, BASE_LIBRARY);
  } catch (e) {
    return [(e as Error).message];
  }
}

export function createValidityBadge(store: EditorStore): HTMLButtonElement {
  const badge = document.createElement('button');
  badge.type = 'button';
  badge.className = 'valid-badge';
  let problems: string[] = [];
  let pending = 0;

  const update = () => {
    pending = 0;
    problems = modelProblems(store);
    const n = problems.length;
    badge.classList.toggle('ok', n === 0);
    badge.classList.toggle('bad', n > 0);
    badge.textContent = n === 0 ? tr('Modelo válido', 'Valid model') : n === 1 ? tr('1 problema', '1 problem') : tr(`${n} problemas`, `${n} problems`);
    badge.title = n === 0 ? tr('O modelo não tem erros: pode correr e verificar o fluxo', 'The model has no errors: you can run it and check the flow') : tr('Ver os problemas do modelo', 'See the model problems');
    badge.setAttribute('aria-disabled', String(n === 0));
  };
  // a validação corre uma vez por imagem, mesmo que haja muitas alterações seguidas (ex.: arrastar)
  store.subscribe(() => {
    if (!pending) pending = requestAnimationFrame(update);
  });
  update();

  badge.addEventListener('click', () => {
    update();
    if (!problems.length) return;
    openProblems(store, problems);
  });
  return badge;
}

function openProblems(store: EditorStore, problems: string[]): void {
  const n = problems.length;
  const { body, close } = openModal(n === 1 ? tr('1 problema no modelo', '1 problem in the model') : tr(`${n} problemas no modelo`, `${n} problems in the model`), 'problems-dlg');
  const ids = new Set(store.fullModel.objects.map((o) => o.id));
  const idOf = (p: string) => {
    const m = /^([^\s:(]+)[\s:(]/.exec(p);
    return m && ids.has(m[1]) ? m[1] : null;
  };
  body.innerHTML = `<p class="muted">${tr('Enquanto houver problemas, não é possível correr nem verificar o fluxo. Toque num problema de um bloco para o selecionar.', 'While there are problems, the model cannot be run nor the flow checked. Tap a block problem to select that block.')}</p>
    <ul class="problem-list">${problems
      .map((p, i) => `<li>${idOf(p) ? `<button type="button" class="problem-link" data-i="${i}">${esc(p)}</button>` : `<span>${esc(p)}</span>`}</li>`)
      .join('')}</ul>`;
  body.querySelectorAll<HTMLButtonElement>('[data-i]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = idOf(problems[Number(b.dataset.i)]);
      if (!id) return;
      if (store.scopePath.length) store.exitScope(store.scopePath.length);
      store.select({ kind: 'object', id });
      close();
    }),
  );
}
