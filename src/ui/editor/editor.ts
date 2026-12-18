/**
 * Editor do modelo: barra de ferramentas, paleta, tela e painel lateral com separadores.
 */
import { EditorStore } from '../../app/editorStore';
import { duplicateObject, newModel, parseModel, removeLink, removeObject } from '../../app/modelOps';
import { EXAMPLE_MODELS, knownNames, type ObjectInstance } from '../../engine';
import { download, esc } from '../util';
import { create3DView } from '../view3d/scene3d';
import { createCanvas } from './canvas';
import { openFlowCheck, openHelp, openModels } from './dialogs';
import { createInspector } from './inspector';
import { createPalette } from './palette';
import { createParametersPanel } from './parametersPanel';
import { createRunPanel } from './runPanel';
import { createStudyView } from './studyView';

export function mountEditor(root: HTMLElement): EditorStore {
  const store = new EditorStore();

  root.innerHTML = `
    <div class="toolbar">
      <button type="button" class="btn" data-act="new">Novo</button>
      <button type="button" class="btn" data-act="open">Abrir…</button>
      <button type="button" class="btn" data-act="save">Guardar</button>
      <button type="button" class="btn" data-act="models">Modelos…</button>
      <select class="btn" data-act="example" aria-label="Exemplos">
        <option value="">Exemplos…</option>
        ${EXAMPLE_MODELS.map((m, i) => `<option value="${i}">${esc(m.name)}</option>`).join('')}
      </select>
      <span class="sep"></span>
      <button type="button" class="btn" data-act="undo" title="Desfazer (⌘Z)">↶</button>
      <button type="button" class="btn" data-act="redo" title="Refazer (⇧⌘Z)">↷</button>
      <button type="button" class="btn" data-act="fit" title="Ajustar a vista ao modelo">Ajustar vista</button>
      <span class="sep"></span>
      <button type="button" class="btn check" data-act="check">Verificar fluxo</button>
      <button type="button" class="btn primary" data-act="run">▶ Correr</button>
      <button type="button" class="btn" data-act="help">? Ajuda</button>
      <span class="toast" aria-live="polite"></span>
      <span class="model-name"></span>
      <input type="file" accept=".json,application/json" hidden>
    </div>
    <div class="editor">
      <aside class="left"></aside>
      <div class="center">
        <div class="view-switch" role="tablist">
          <button type="button" data-view="flow" class="active">Fluxo</button>
          <button type="button" data-view="3d">3D</button>
          <button type="button" data-view="study">Cenários</button>
        </div>
      </div>
      <aside class="right">
        <div class="tabs" role="tablist">
          <button type="button" role="tab" data-tab="props" class="active">Propriedades</button>
          <button type="button" role="tab" data-tab="params">Dados</button>
          <button type="button" role="tab" data-tab="run">Correr</button>
        </div>
        <div class="tab-body" data-body="props"></div>
        <div class="tab-body" data-body="params" hidden></div>
        <div class="tab-body" data-body="run" hidden></div>
      </aside>
    </div>
    <datalist id="r4des-params"></datalist>
    <datalist id="r4des-attrs"></datalist>
    <datalist id="r4des-targets"></datalist>`;

  const toast = root.querySelector<HTMLSpanElement>('.toast')!;
  let toastTimer = 0;
  const message = (msg: string, isError = false) => {
    toast.textContent = msg;
    toast.className = `toast ${isError ? 'error' : 'ok'} show`;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('show'), 4000);
  };

  const canvas = createCanvas(store, message);
  root.querySelector('.center')!.append(canvas.element);
  const view3d = create3DView(store, message);
  view3d.element.hidden = true;
  root.querySelector('.center')!.append(view3d.element);
  const studyView = createStudyView(store, message);
  root.querySelector('.center')!.append(studyView.element);
  const showView = (v: 'flow' | '3d' | 'study') => {
    root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
    canvas.element.hidden = v !== 'flow';
    view3d.element.hidden = v !== '3d';
    view3d.setActive(v === '3d');
    studyView.setActive(v === 'study');
    if (v === 'flow') canvas.element.focus();
  };
  root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view as 'flow' | '3d' | 'study')));
  const center = () => {
    const r = canvas.element.getBoundingClientRect();
    return canvas.toWorld(r.left + r.width / 2, r.top + r.height / 2);
  };
  root.querySelector('.left')!.append(createPalette(store, center));
  root.querySelector('[data-body=props]')!.append(createInspector(store, message));
  root.querySelector('[data-body=params]')!.append(createParametersPanel(store, message));
  const runPanel = createRunPanel(store);
  root.querySelector('[data-body=run]')!.append(runPanel.element);

  const showTab = (name: string) => {
    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    root.querySelectorAll<HTMLElement>('[data-body]').forEach((b) => (b.hidden = b.dataset.body !== name));
  };
  root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab!)));

  // Barra de ferramentas
  const fileInput = root.querySelector<HTMLInputElement>('input[type=file]')!;
  const btn = (act: string) => root.querySelector<HTMLButtonElement>(`[data-act=${act}]`)!;
  btn('new').addEventListener('click', () => {
    store.load(newModel());
    canvas.fit();
    message('Modelo novo. Pode desfazer para voltar ao anterior.');
  });
  btn('open').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (!f) return;
    try {
      store.load(parseModel(await f.text()));
      canvas.fit();
      message(`Aberto: ${f.name}`);
    } catch (e) {
      message((e as Error).message, true);
    }
  });
  btn('save').addEventListener('click', () => {
    const name = store.model.name.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'modelo';
    download(`${name}.r4des.json`, JSON.stringify(store.model, null, 2));
  });
  const ex = root.querySelector<HTMLSelectElement>('[data-act=example]')!;
  ex.addEventListener('change', () => {
    const m = EXAMPLE_MODELS[Number(ex.value)];
    ex.value = '';
    if (!m) return;
    store.load(m);
    canvas.fit();
    if (!view3d.element.hidden) view3d.frame();
    message(`Exemplo carregado: ${m.name}`);
  });
  btn('models').addEventListener('click', () => openModels(store, () => canvas.fit(), message));
  btn('check').addEventListener('click', () => openFlowCheck(store));
  btn('help').addEventListener('click', () => openHelp());
  btn('undo').addEventListener('click', () => store.undo());
  btn('redo').addEventListener('click', () => store.redo());
  btn('fit').addEventListener('click', () => (view3d.element.hidden ? canvas.fit() : view3d.frame()));
  btn('run').addEventListener('click', () => {
    showTab('run');
    runPanel.run();
  });

  const datalist = root.querySelector<HTMLDataListElement>('#r4des-params')!;
  const modelName = root.querySelector<HTMLSpanElement>('.model-name')!;
  const sync = () => {
    btn('undo').disabled = !store.canUndo;
    btn('redo').disabled = !store.canRedo;
    modelName.textContent = store.model.name;
    const opts = (xs: Iterable<string>) => [...new Set(xs)].map((p) => `<option value="${esc(p)}"></option>`).join('');
    datalist.innerHTML = opts(Object.keys(store.model.parameters ?? {}));
    const known = knownNames(store.model);
    const attrs = [...known.values].filter((n) => !(n in (store.model.parameters ?? {})) && !known.variables.has(n));
    root.querySelector('#r4des-attrs')!.innerHTML = opts(attrs);
    root.querySelector('#r4des-targets')!.innerHTML = opts([...known.variables, ...attrs.filter((a) => a !== 'createTime' && a !== 'entityType')]);
  };
  store.subscribe(sync);
  sync();

  // Teclado
  let clipboard: ObjectInstance | null = null;
  document.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, select, [contenteditable]')) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) store.redo();
      else store.undo();
    } else if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      store.redo();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      const s = store.selection;
      if (!s) return;
      e.preventDefault();
      if (s.kind === 'object') store.edit((m) => removeObject(m, s.id));
      else store.edit((m) => removeLink(m, s.index));
    } else if (mod && e.key.toLowerCase() === 'c') {
      const s = store.selection;
      if (s?.kind !== 'object') return;
      clipboard = JSON.parse(JSON.stringify(store.model.objects.find((o) => o.id === s.id) ?? null));
      if (clipboard) message(`Copiado: ${clipboard.id}`);
    } else if (mod && (e.key.toLowerCase() === 'v' || e.key.toLowerCase() === 'd')) {
      const src = e.key.toLowerCase() === 'd' ? store.model.objects.find((o) => store.selection?.kind === 'object' && o.id === store.selection.id) : clipboard;
      if (!src) return;
      e.preventDefault();
      let id = '';
      store.edit((m) => void (id = duplicateObject(m, src)));
      store.select({ kind: 'object', id });
    } else if (e.key === 'Escape') {
      store.select(null);
    }
  });

  // Ao entrar num campo, o valor fica todo selecionado (exceto nas expressões)
  root.addEventListener('focusin', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.tagName === 'INPUT' && ['text', 'number', ''].includes(t.type) && !t.closest('.expr-input')) setTimeout(() => t.select(), 0);
  });

  requestAnimationFrame(() => canvas.fit());
  return store;
}
