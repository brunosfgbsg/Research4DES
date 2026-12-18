/**
 * Janelas do editor: Verificar fluxo, Ajuda e Modelos guardados no dispositivo.
 */
import type { EditorStore } from '../../app/editorStore';
import { BASE_LIBRARY, FLOW_BLOCKS, FUNCTION_HELP, Simulation, validateModel, type Model, type TraceEvent } from '../../engine';
import { LIBRARY_FILE, libraryFromFile, libraryToFile, mergeLibraries } from '../../app/modelLibrary';
import { loadSettings } from '../../app/settings';
import { esc, fmtNum } from '../util';

export function openModal(title: string, cls = ''): { box: HTMLElement; body: HTMLElement; close: () => void } {
  document.querySelector('.dlg')?.remove();
  const modal = document.createElement('div');
  modal.className = 'dlg';
  modal.innerHTML = `<div class="modal-box ${cls}" role="dialog" aria-label="${esc(title)}">
    <div class="modal-head"><strong>${esc(title)}</strong><button type="button" class="icon-btn small" data-close aria-label="Fechar">✕</button></div>
    <div class="modal-body"></div></div>`;
  const close = () => {
    modal.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  modal.addEventListener('click', (e) => {
    if (e.target === modal || (e.target as HTMLElement).closest('[data-close]')) close();
  });
  document.body.append(modal);
  return { box: modal.querySelector('.modal-box')!, body: modal.querySelector('.modal-body')!, close };
}

// ---------- Verificar fluxo ----------

const KIND_LABELS: Record<TraceEvent['kind'], string> = {
  create: 'criada',
  enter: 'entra',
  queue: 'fica na fila',
  seize: 'ocupa',
  release: 'liberta',
  leave: 'sai',
  destroy: 'sai do sistema',
  join: 'entra num lote',
};

export function openFlowCheck(store: EditorStore): void {
  const m = store.model;
  const { body, close: close0 } = openModal('Verificar fluxo', 'wide checkdlg');
  const hl = loadSettings().highlightCheck;
  const trace = (objs: Set<string>, current?: string) =>
    document.querySelectorAll<SVGGElement>('g.node').forEach((g) => {
      g.classList.toggle('traced', hl && objs.has(g.dataset.id!));
      g.classList.toggle('traced-now', hl && g.dataset.id === current);
    });
  const close = () => {
    trace(new Set());
    close0();
  };
  body.closest('.dlg')!.addEventListener('click', (e) => {
    if (e.target === body.closest('.dlg') || (e.target as HTMLElement).closest('[data-close]')) trace(new Set());
  });
  const problems = validateModel(m, BASE_LIBRARY);
  if (problems.length) {
    body.innerHTML = `<p class="status error">O modelo tem ${problems.length} problema${problems.length > 1 ? 's' : ''}. Toque num para ir ao bloco.</p>
      <ul class="check-list">${problems.map((p, i) => `<li data-i="${i}">${esc(p)}</li>`).join('')}</ul>`;
    body.querySelectorAll<HTMLElement>('[data-i]').forEach((li) =>
      li.addEventListener('click', () => {
        const p = problems[Number(li.dataset.i)];
        const obj = m.objects.find((o) => p.startsWith(`${o.id}:`) || p.startsWith(`${o.id} (`));
        if (obj) {
          store.select({ kind: 'object', id: obj.id });
          close();
        }
      }),
    );
    return;
  }
  body.innerHTML = `
    <p class="status ok">O modelo não tem erros. Pode seguir as primeiras entidades pelo fluxo.</p>
    <div class="check-bar">
      <label>Até ao instante <input type="number" min="0.1" step="any" value="20" data-f="t" style="width:80px"></label>
      <label>Semente <input type="number" step="1" value="1" data-f="seed" style="width:60px"></label>
      <button type="button" class="btn primary" data-f="go">Seguir</button>
      <span class="seg"><button type="button" data-v="all" class="active">Tudo</button><button type="button" data-v="ent">Por entidade</button></span>
    </div>
    <div class="check-out"></div>`;
  const out = body.querySelector<HTMLElement>('.check-out')!;
  let events: TraceEvent[] = [];
  let view: 'all' | 'ent' = 'all';
  const MAX = 2000;
  const run = () => {
    events = [];
    const tEnd = Number(body.querySelector<HTMLInputElement>('[data-f=t]')!.value) || 20;
    const seed = Math.round(Number(body.querySelector<HTMLInputElement>('[data-f=seed]')!.value) || 1);
    try {
      const sim = new Simulation(m, { seed, trace: (e) => events.length < MAX && events.push(e) });
      sim.start(0);
      sim.advanceTo(tEnd);
    } catch (e) {
      out.innerHTML = `<p class="status error">${esc((e as Error).message)}</p>`;
      return;
    }
    render();
  };
  const where = (e: TraceEvent) => (e.kind === 'leave' && e.to ? `${esc(e.object)} → ${esc(e.to)}` : esc(e.object));
  const row = (e: TraceEvent, withEnt = true) =>
    `<tr data-o="${esc(e.object)}"><td class="num">${fmtNum(e.time, 3)}</td>${withEnt ? `<td>${e.entity === undefined ? '' : `${esc(e.entityType ?? '')} ${e.entity}`}</td>` : ''}<td>${KIND_LABELS[e.kind]}</td><td>${where(e)}</td></tr>`;
  const render = () => {
    const note = events.length >= MAX ? `<p class="muted small">Mostra os primeiros ${MAX} acontecimentos.</p>` : '';
    if (view === 'all') {
      out.innerHTML = `${note}${hl ? '<p class="muted small">Toque numa linha para realçar o bloco na tela.</p>' : ''}<table class="results compact"><thead><tr><th>Tempo</th><th>Entidade</th><th>O quê</th><th>Onde</th></tr></thead><tbody>${events.map((e) => row(e)).join('')}</tbody></table>`;
      out.querySelectorAll<HTMLElement>('tr[data-o]').forEach((tr) =>
        tr.addEventListener('click', () => {
          out.querySelectorAll('tr.active').forEach((x) => x.classList.remove('active'));
          tr.classList.add('active');
          trace(new Set([tr.dataset.o!]), tr.dataset.o);
        }),
      );
      return;
    }
    const created = events.filter((e) => e.kind === 'create' && e.entity !== undefined);
    out.innerHTML = `${note}<div class="ent-split"><ul class="ent-list">${created
      .map((e) => `<li data-e="${e.entity}">${esc(e.entityType ?? '')} ${e.entity} <span class="muted small">t = ${fmtNum(e.time, 2)}</span></li>`)
      .join('')}</ul><div class="ent-path muted small">Escolha uma entidade para ver o seu percurso.</div></div>`;
    out.querySelectorAll<HTMLElement>('[data-e]').forEach((li) =>
      li.addEventListener('click', () => {
        out.querySelectorAll('[data-e]').forEach((x) => x.classList.toggle('active', x === li));
        const id = Number(li.dataset.e);
        const path = events.filter((e) => e.entity === id);
        out.querySelector('.ent-path')!.innerHTML = `<table class="results compact"><thead><tr><th>Tempo</th><th>O quê</th><th>Onde</th></tr></thead><tbody>${path.map((e) => row(e, false)).join('')}</tbody></table>`;
        const objs = new Set(path.map((e) => e.object));
        store.select(null);
        trace(objs);
      }),
    );
  };
  body.querySelector('[data-f=go]')!.addEventListener('click', run);
  body.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((b) =>
    b.addEventListener('click', () => {
      view = b.dataset.v as 'all' | 'ent';
      body.querySelectorAll('[data-v]').forEach((x) => x.classList.toggle('active', x === b));
      render();
    }),
  );
  run();
}

// ---------- Ajuda ----------

export function openHelp(): void {
  const { body } = openModal('Ajuda', 'wide');
  const blocks = FLOW_BLOCKS.map((b) => {
    const props = Object.entries(b.properties ?? {})
      .map(([k, p]) => `<li><strong>${esc(p.label ?? k)}</strong>${p.description ? `: ${esc(p.description)}` : ''}</li>`)
      .join('');
    return `<details><summary>${esc(b.icon ?? '')} ${esc(b.label ?? b.name)}</summary><p>${esc(b.description ?? '')}</p>${props ? `<ul>${props}</ul>` : ''}</details>`;
  }).join('');
  const funcs = Object.entries(FUNCTION_HELP)
    .map(([f, d]) => `<tr><td><code>${esc(f)}</code></td><td>${esc(d)}</td></tr>`)
    .join('');
  body.innerHTML = `
    <div class="help">
      <details open><summary>Primeiros passos</summary>
        <ol>
          <li>Arraste blocos da paleta "Fluxo do processo" para a tela (ou toque para acrescentar). Um fluxo começa num <strong>Criar</strong> e acaba num <strong>Eliminar</strong>.</li>
          <li>Com o dedo: arraste o bloco para fora da paleta, ou mantenha-o premido e arraste. Com a <strong>ligação automática</strong> (Definições), cada bloco novo liga-se à saída livre do bloco selecionado ou do último acrescentado.</li>
          <li><strong>Duplo clique</strong> (ou duplo toque) num bloco ou numa ligação mostra o botão Apagar. Também pode usar a tecla Delete.</li>
          <li>Para selecionar vários blocos: Shift + clique, Shift + arrastar na tela, ou o botão <strong>⬚ Selecionar</strong> (no iPad e no iPhone). Depois pode alinhá-los, movê-los juntos, apagá-los ou duplicá-los (⌘D).</li>
          <li>Ligue os blocos puxando do círculo de saída para o bloco seguinte. Cada saída tem uma só ligação; o <strong>Decidir</strong> tem uma saída por ramo e o Senão. Largar um bloco ainda sem ligações em cima de uma ligação insere-o no meio.</li>
          <li>Escolha um bloco para editar as propriedades. Os campos aceitam números e expressões; o botão <strong>ƒx</strong> ajuda a escrevê-las.</li>
          <li>No separador <strong>Dados</strong> ficam os parâmetros, recursos, variáveis globais e atributos.</li>
          <li><strong>Verificar fluxo</strong> aponta os erros e mostra o percurso das primeiras entidades. Depois, <strong>▶ Correr</strong> faz as réplicas.</li>
        </ol>
        <p>Atalhos: ⌘/Ctrl+Z desfazer, ⇧⌘Z refazer, ⌘C/⌘V copiar e colar, ⌘D duplicar, Delete apagar.</p>
      </details>
      <details><summary>Blocos do fluxo do processo</summary>${blocks}</details>
      <details><summary>Funções das expressões</summary>
        <p>Também: <code>TNOW</code> (tempo atual), <code>createTime</code>, <code>entityType</code>, parâmetros, variáveis e atributos pelo nome; operadores + − * / ^ %, comparações == &lt;&gt; &lt; &lt;= &gt; &gt;=, and, or, not. As filas chamam-se <code>Fila_&lt;bloco&gt;</code> (no Sincronizar, <code>Fila_&lt;bloco&gt;_1</code>, <code>_2</code>…).</p>
        <table class="results compact"><tbody>${funcs}</tbody></table>
      </details>
      <details><summary>Ler os resultados</summary>
        <p>Cada estatística é a média das réplicas, com o intervalo de confiança (± meia amplitude, t de Student). As estatísticas só contam a partir do fim do aquecimento.</p>
        <ul>
          <li><strong>Sistema</strong>: tempo em sistema, entidades no sistema, saídas e débito.</li>
          <li><strong>Fila_X</strong>: número médio e máximo, tempo médio e máximo na fila, entradas.</li>
          <li><strong>Recurso</strong>: utilização e número médio de ocupados.</li>
          <li><strong>Tipo_X</strong>: as mesmas medidas por tipo de entidade (quando há vários).</li>
          <li>Estatísticas do bloco Registar: média, desvio-padrão, mínimo, máximo e observações, ou contagem.</li>
        </ul>
      </details>
      <details><summary>Método de Welch (aquecimento)</summary>
        <p>No separador Gráficos, cada ponto é a média de um intervalo de tempo, calculada em cada réplica. A linha azul é a média das réplicas; a laranja é a média móvel de Welch com janela w (para os primeiros pontos usa uma janela simétrica menor). Aumente w até a linha ficar suave e escolha como aquecimento o instante a partir do qual ela estabiliza. A linha tracejada marca o aquecimento atual.</p>
      </details>
    </div>`;
}

// ---------- Modelos guardados ----------

const LIB_KEY = 'r4des.models';
type Saved = Record<string, { savedAt: string; model: Model }>;

function readSaved(): Saved {
  try {
    return JSON.parse(localStorage.getItem(LIB_KEY) ?? '{}') as Saved;
  } catch {
    return {};
  }
}

export function openModels(store: EditorStore, onLoad: () => void, onMessage: (m: string, err?: boolean) => void): void {
  const { body, close } = openModal('Modelos guardados neste dispositivo');
  const render = () => {
    const saved = readSaved();
    const names = Object.keys(saved).sort((a, b) => saved[b].savedAt.localeCompare(saved[a].savedAt));
    body.innerHTML = `
      <div class="check-bar"><input data-f="name" value="${esc(store.model.name)}" aria-label="Nome" style="flex:1">
        <button type="button" class="btn primary" data-f="save">Guardar o modelo atual</button></div>
      ${names.length ? `<ul class="model-list">${names
        .map(
          (n) => `<li><span><strong>${esc(n)}</strong><br><span class="muted small">${esc(new Date(saved[n].savedAt).toLocaleString('pt-PT'))} · ${saved[n].model.objects.length} blocos</span></span>
          <span><button type="button" class="btn" data-open="${esc(n)}">Abrir</button> <button type="button" class="btn danger" data-del="${esc(n)}">Apagar</button></span></li>`,
        )
        .join('')}</ul>` : '<p class="muted small">Ainda não há modelos guardados.</p>'}
      <p class="muted small">Ficam guardados no browser deste dispositivo. Para levar um modelo para outro sítio, use "Guardar" na barra (ficheiro .json).</p>
      <h4>iCloud</h4>
      <div class="row-btns"><button type="button" class="btn" data-f="icloud-save">Guardar todos no iCloud</button>
        <button type="button" class="btn" data-f="icloud-open">Abrir do iCloud</button>
        <input type="file" accept=".json,application/json" data-f="icloud-file" hidden></div>
      <p class="muted small">"Guardar todos" cria o ficheiro "${LIBRARY_FILE}": no iPad ou iPhone escolha Guardar em Ficheiros › iCloud Drive (e, se já existir, Substituir; apague cópias "… 2.json"). No Mac fica nas Transferências; mova-o para o iCloud Drive. "Abrir do iCloud" junta os modelos do ficheiro aos deste dispositivo e fica com a versão mais recente de cada um, sem apagar nada.</p>`;
    body.querySelector('[data-f=save]')!.addEventListener('click', () => {
      const name = body.querySelector<HTMLInputElement>('[data-f=name]')!.value.trim() || store.model.name;
      const s = readSaved();
      const model = { ...JSON.parse(JSON.stringify(store.model)), name } as Model;
      s[name] = { savedAt: new Date().toISOString(), model };
      localStorage.setItem(LIB_KEY, JSON.stringify(s));
      if (store.model.name !== name) store.edit((m) => void (m.name = name));
      onMessage(`Guardado: ${name}`);
      render();
    });
    body.querySelector('[data-f=icloud-save]')!.addEventListener('click', async () => {
      const text = libraryToFile(readSaved());
      const file = new File([text], LIBRARY_FILE, { type: 'application/json' });
      const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
      if (nav.canShare?.({ files: [file] }) && /iPad|iPhone|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document) {
        try {
          await navigator.share({ files: [file], title: LIBRARY_FILE });
          return;
        } catch (e) {
          if ((e as Error).name === 'AbortError') return;
        }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = LIBRARY_FILE;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    const fileIn = body.querySelector<HTMLInputElement>('[data-f=icloud-file]')!;
    body.querySelector('[data-f=icloud-open]')!.addEventListener('click', () => fileIn.click());
    fileIn.addEventListener('change', async () => {
      const f = fileIn.files?.[0];
      if (!f) return;
      try {
        const { merged, added, updated } = mergeLibraries(readSaved(), libraryFromFile(await f.text()));
        localStorage.setItem(LIB_KEY, JSON.stringify(merged));
        onMessage(`${added} modelo(s) novo(s) e ${updated} atualizado(s) a partir de ${f.name}.`);
        render();
      } catch (e) {
        onMessage(`Não foi possível ler o ficheiro: ${(e as Error).message}`, true);
      }
    });
    body.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((b) =>
      b.addEventListener('click', () => {
        const e = readSaved()[b.dataset.open!];
        if (!e) return;
        store.load(e.model);
        onLoad();
        onMessage(`Aberto: ${b.dataset.open}`);
        close();
      }),
    );
    body.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((b) =>
      b.addEventListener('click', () => {
        const s = readSaved();
        delete s[b.dataset.del!];
        localStorage.setItem(LIB_KEY, JSON.stringify(s));
        render();
      }),
    );
  };
  render();
}

