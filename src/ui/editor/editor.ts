/**
 * Editor do modelo: barra de ferramentas, paleta, tela e painel lateral com separadores.
 */
import { EditorStore, selectedIds } from '../../app/editorStore';
import { duplicateObject, newModel, parseModel, removeLink, removeObject } from '../../app/modelOps';
import { EXAMPLE_MODELS, knownNames, type ObjectInstance } from '../../engine';
import { download, esc } from '../util';
import { create3DView } from '../view3d/scene3d';
import { createCanvas } from './canvas';
import { openHelp, openModal, openModels } from './dialogs';
import { openFlowCheck } from './flowCheck';
import { openExperiments } from './experimentsDialog';
import { createInspector } from './inspector';
import { createPalette } from './palette';
import { createParametersPanel } from './parametersPanel';
import { createModelInfo } from './modelInfo';
import { tr } from '../../app/i18n';
import { loadSettings, SETTINGS_CHANGED } from '../../app/settings';
import { createRunPanel } from './runPanel';
import { createStudyView } from './studyView';

export function mountEditor(root: HTMLElement): EditorStore {
  const store = new EditorStore();

  root.innerHTML = `
    <div class="toolbar">
      <div class="menu-wrap">
        <button type="button" class="btn" data-act="file" aria-haspopup="menu" aria-expanded="false">${tr('Ficheiro', 'File')} ▾</button>
        <div class="menu" role="menu" hidden>
          <button type="button" role="menuitem" data-act="new">Novo</button>
          <button type="button" role="menuitem" data-act="open">Abrir…</button>
          <button type="button" role="menuitem" data-act="save">Guardar</button>
          <button type="button" role="menuitem" data-act="models">Modelos…</button>
          <div class="menu-title">${tr('Exemplos', 'Examples')}</div>
          ${EXAMPLE_MODELS.map((m, i) => `<button type="button" role="menuitem" data-example="${i}">${esc(m.name)}</button>`).join('')}
        </div>
      </div>
      <span class="sep"></span>
      <button type="button" class="btn" data-act="undo" title="Desfazer (⌘Z)">↶</button>
      <button type="button" class="btn" data-act="redo" title="Refazer (⇧⌘Z)">↷</button>
      <button type="button" class="btn" data-act="fit" title="Ajustar a vista ao modelo">Ajustar vista</button>
      <span class="sep"></span>
      <button type="button" class="btn check" data-act="check">Verificar fluxo</button>
      <button type="button" class="btn primary" data-act="run">▶ ${tr('Correr', 'Run')}</button>
      <button type="button" class="btn exp" data-act="experiments">${tr('Experiências', 'Experiments')}</button>
      <button type="button" class="btn study" data-view="study" title="${tr('Decisão autónoma: otimização por simulação, com desenho de experiências, kriging e seleção do melhor (KN / OCBA)', 'Autonomous decision: simulation optimization, with design of experiments, kriging and selection of the best (KN / OCBA)')}">${tr('Decisão autónoma', 'Autonomous decision')}</button>
      <button type="button" class="btn" data-act="help" title="${tr('Ajuda', 'Help')}">?<span class="lbl"> ${tr('Ajuda', 'Help')}</span></button>
      <span class="toast" aria-live="polite"></span>
      <span class="model-name"></span>
      <input type="file" accept=".json,application/json" hidden>
    </div>
    <div class="editor">
      <aside class="left"></aside>
      <div class="center">
        <div class="view-switch" role="tablist">
          <button type="button" data-view="flow" class="active">${tr('Fluxo', 'Flow')}</button>
          <button type="button" data-view="3d">3D</button>
          <button type="button" data-model-btn>${tr('Modelo', 'Model')}</button>
        </div>
      </div>
      <aside class="right" hidden>
        <div class="panel-head"><strong data-panel-title></strong><button type="button" class="icon-btn small" data-panel-close aria-label="${tr('Fechar', 'Close')}">✕</button></div>
        <div class="tab-body" data-body="props"></div>
        <div class="tab-body" data-body="params" hidden></div>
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
  // Decisão autónoma: janela de ecrã inteiro com ✕ para fechar
  const studyFull = document.createElement('div');
  studyFull.className = 'study-full';
  studyFull.hidden = true;
  studyFull.innerHTML = `<div class="study-head"><strong>${tr('Decisão autónoma', 'Autonomous decision')}</strong>
    <button type="button" class="icon-btn" data-study-close aria-label="${tr('Fechar', 'Close')}" title="${tr('Fechar', 'Close')}">✕</button></div>`;
  studyFull.append(studyView.element);
  root.append(studyFull);
  studyFull.querySelector('[data-study-close]')!.addEventListener('click', () => showView('flow'));
  studyFull.addEventListener('pointerdown', (e) => e.stopPropagation());
  /** Sai dos subprocessos: as ações sobre o modelo inteiro (correr, guardar…) usam o fluxo principal. */
  const toRoot = () => {
    if (store.scopePath.length) {
      store.exitScope(store.scopePath.length);
      requestAnimationFrame(() => canvas.fit());
    }
  };
  let _view: 'flow' | '3d' | 'study' = 'flow';
  const showView = (v: 'flow' | '3d' | 'study') => {
    if (v === 'study') toRoot();
    _view = v;
    void _view;
    studyFull.hidden = v !== 'study';
    root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
    canvas.element.hidden = v !== 'flow';
    view3d.element.hidden = v !== '3d';
    view3d.setActive(v === '3d');
    studyView.setActive(v === 'study');
    if (v === 'flow') canvas.element.focus();
  };
  root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view as 'flow' | '3d' | 'study')));
  root.querySelector('.left')!.append(createPalette(store, canvas));
  root.querySelector('[data-body=props]')!.append(createInspector(store, message));
  root.querySelector('[data-body=params]')!.append(createModelInfo(store, message), createParametersPanel(store, message));
  const runPanel = createRunPanel(store);

  // Painel da direita. Com "Esconder o painel automaticamente" (Definições, ligado por omissão) só
  // aparece quando há um bloco ou ligação selecionado (Propriedades) ou quando se toca em "Modelo";
  // tocar numa zona vazia fecha-o. Desligado, fica aberto (Propriedades ou Modelo) até se tocar no ✕.
  const right = root.querySelector<HTMLElement>('.right')!;
  const modelBtn = root.querySelector<HTMLButtonElement>('[data-model-btn]')!;
  const panelTitle = root.querySelector<HTMLElement>('[data-panel-title]')!;
  let autoHide = loadSettings().autoHidePanel;
  let modelOpen = !autoHide;
  const syncPanel = () => {
    const showProps = !!store.selection;
    const showModel = !showProps && modelOpen;
    right.hidden = !(showProps || showModel);
    root.querySelectorAll<HTMLElement>('[data-body]').forEach((b) => (b.hidden = b.dataset.body !== (showProps ? 'props' : 'params')));
    panelTitle.textContent = showProps ? tr('Propriedades', 'Properties') : tr('Modelo', 'Model');
    modelBtn.classList.toggle('active', showModel);
  };
  store.subscribe(() => {
    // sem esconder automático, ao largar a seleção o painel continua aberto com o Modelo
    if (store.selection) modelOpen = !autoHide;
    syncPanel();
  });
  store.onEmptyTap(() => {
    if (autoHide) modelOpen = false;
    syncPanel();
  });
  window.addEventListener(SETTINGS_CHANGED, () => {
    autoHide = loadSettings().autoHidePanel;
    modelOpen = !autoHide;
    syncPanel();
  });
  modelBtn.addEventListener('click', () => {
    const showingModel = !store.selection && modelOpen;
    modelOpen = !showingModel;
    if (store.selection) store.select(null);
    syncPanel();
  });
  root.querySelector('[data-panel-close]')!.addEventListener('click', () => {
    modelOpen = false;
    if (store.selection) store.select(null);
    syncPanel();
  });
  syncPanel();

  // Zoom só nos modelos (tela do fluxo e vista 3D): na página, nas janelas e nos painéis não há zoom
  // a pinça do trackpad chega como roda com ctrl: fora dos modelos nunca faz zoom à página; dentro, a tela e o 3D tratam dela
  document.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
  for (const n of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(n, (e) => e.preventDefault());
  // ⌘/Ctrl + − = 0 não aumentam a página: na tela do fluxo aproximam, afastam ou repõem 100%
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const k = e.key === '+' || e.key === '=' ? 'in' : e.key === '-' || e.key === '_' ? 'out' : e.key === '0' ? 'reset' : null;
    if (!k) return;
    e.preventDefault();
    if (!canvas.element.hidden && studyFull.hidden && !document.querySelector('.dlg:not(:has(.checkdlg)), .modal-overlay')) canvas.zoomStep(k);
  });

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
    const full = store.fullModel;
    const name = full.name.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'modelo';
    download(`${name}.r4des.json`, JSON.stringify(full, null, 2));
  });
  // Menu Ficheiro: Novo, Abrir, Guardar, Modelos e Exemplos (em vez de botões soltos que não cabiam na barra)
  const fileBtn = btn('file');
  const menu = root.querySelector<HTMLElement>('.menu')!;
  const setMenu = (open: boolean) => {
    menu.hidden = !open;
    fileBtn.setAttribute('aria-expanded', String(open));
  };
  fileBtn.addEventListener('click', (e) => (e.stopPropagation(), setMenu(menu.hidden)));
  menu.addEventListener('click', () => setMenu(false));
  document.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !(e.target as Element).closest?.('.menu-wrap')) setMenu(false);
  }, true);
  document.addEventListener('keydown', (e) => e.key === 'Escape' && setMenu(false));
  menu.querySelectorAll<HTMLButtonElement>('[data-example]').forEach((b) => b.addEventListener('click', () => {
    const m = EXAMPLE_MODELS[Number(b.dataset.example)];
    if (!m) return;
    store.load(m);
    canvas.fit();
    if (!view3d.element.hidden) view3d.frame();
    message(`Exemplo carregado: ${m.name}`);
  }));
  btn('models').addEventListener('click', () => (toRoot(), openModels(store, () => canvas.fit(), message)));
  btn('check').addEventListener('click', () => (toRoot(), openFlowCheck(store, canvas, () => showView('flow'))));
  btn('experiments').addEventListener('click', () => (toRoot(), openExperiments(store)));
  btn('help').addEventListener('click', () => openHelp());
  btn('undo').addEventListener('click', () => store.undo());
  btn('redo').addEventListener('click', () => store.redo());
  btn('fit').addEventListener('click', () => (view3d.element.hidden ? canvas.fit() : view3d.frame()));
  // Experiência e resultados numa janela centrada; o resto da app fica bloqueado enquanto está aberta
  btn('run').addEventListener('click', () => {
    toRoot();
    const { body, box } = openModal('Experiência e resultados', 'wide runlg');
    box.addEventListener('pointerdown', (e) => e.stopPropagation());
    body.append(runPanel.element);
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
  let clipboard: ObjectInstance[] | null = null;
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
      if (s.kind === 'link') store.edit((m) => removeLink(m, s.index));
      else store.edit((m) => selectedIds(s).forEach((id) => removeObject(m, id)));
    } else if (mod && e.key.toLowerCase() === 'c') {
      const ids = selectedIds(store.selection);
      if (!ids.length) return;
      clipboard = JSON.parse(JSON.stringify(store.model.objects.filter((o) => ids.includes(o.id))));
      message(`Copiado: ${ids.join(', ')}`);
    } else if (mod && (e.key.toLowerCase() === 'v' || e.key.toLowerCase() === 'd')) {
      const ids = selectedIds(store.selection);
      const src = e.key.toLowerCase() === 'd' ? store.model.objects.filter((o) => ids.includes(o.id)) : clipboard;
      if (!src?.length) return;
      e.preventDefault();
      const made: string[] = [];
      store.edit((m) => {
        // duplica os blocos e as ligações entre eles
        const map = new Map<string, string>();
        for (const o of src) map.set(o.id, duplicateObject(m, o));
        made.push(...map.values());
        for (const l of [...m.links]) if (map.has(l.from) && map.has(l.to)) m.links.push({ ...l, from: map.get(l.from)!, to: map.get(l.to)! });
      });
      store.select({ kind: 'objects', ids: made });
    } else if (mod && e.key.toLowerCase() === 'a' && !canvas.element.hidden) {
      e.preventDefault();
      store.select({ kind: 'objects', ids: store.model.objects.map((o) => o.id) });
    } else if (e.key === 'Escape') {
      if (!studyFull.hidden) showView('flow');
      else store.select(null);
    }
  });

  requestAnimationFrame(() => canvas.fit());
  return store;
}
