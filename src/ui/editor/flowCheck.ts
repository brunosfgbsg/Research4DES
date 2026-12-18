/**
 * Verificar fluxo: aponta os problemas do modelo ou reproduz, na tela, as primeiras entidades a
 * percorrer o fluxo (movimentos, filas e recursos), com controlos de reprodução e o registo.
 */
import type { EditorStore } from '../../app/editorStore';
import { applyStep, entitiesAt, runFlowTrace, type EntityView, type FlowStep, type FlowTrace } from '../../app/flowTrace';
import { tr } from '../../app/i18n';
import { loadSettings } from '../../app/settings';
import { BASE_LIBRARY, validateModel } from '../../engine';
import { esc, fmtNum } from '../util';
import type { Canvas } from './canvas';

/** Velocidades: unidades de tempo simulado por segundo real. */
const SPEEDS = [0.25, 0.5, 1, 2, 5, 10, 20, 50, 100];

const KIND: Record<FlowStep['kind'], [string, string, string]> = {
  create: ['✦', 'criada', 'created'],
  enter: ['→', 'entra', 'enters'],
  queue: ['⏳', 'fica na fila', 'waits in queue'],
  seize: ['⏸', 'ocupa o recurso', 'seizes the resource'],
  release: ['⏵', 'liberta o recurso', 'releases the resource'],
  leave: ['↦', 'sai', 'leaves'],
  destroy: ['✕', 'sai do sistema', 'leaves the system'],
  join: ['▣', 'entra num lote', 'joins a batch'],
};

let open: { close: () => void } | null = null;

export function openFlowCheck(store: EditorStore, canvas: Canvas, onShowCanvas: () => void): void {
  open?.close();
  onShowCanvas();
  const panel = document.createElement('section');
  panel.className = 'flow-panel';
  panel.setAttribute('aria-label', tr('Verificar fluxo', 'Check flow'));
  document.body.append(panel);
  const settings = loadSettings();

  let trace: FlowTrace | null = null;
  let cursor = 0;
  let clock = 0;
  let playing = true;
  let speedIdx = 2;
  let view: 'all' | 'ent' = 'all';
  let selected: number | null = null;
  let ents = new Map<number, EntityView>();
  let timer = 0;
  let last = 0;

  const close = () => {
    cancelAnimationFrame(timer);
    canvas.setFlowOverlay(null);
    panel.remove();
    document.removeEventListener('keydown', onKey);
    open = null;
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);
  open = { close };

  const problems = validateModel(store.model, BASE_LIBRARY);
  if (problems.length) {
    panel.innerHTML = `
      <div class="flow-head"><strong>🔍 ${tr('Verificar fluxo', 'Check flow')}</strong><button type="button" class="icon-btn small" data-close aria-label="${tr('Fechar', 'Close')}">✕</button></div>
      <p class="status error">${tr(`O modelo tem ${problems.length} problema(s). Toque num para ir ao bloco.`, `The model has ${problems.length} problem(s). Tap one to go to the block.`)}</p>
      <ul class="check-list">${problems.map((p, i) => `<li data-i="${i}">${esc(p)}</li>`).join('')}</ul>`;
    panel.querySelector('[data-close]')!.addEventListener('click', close);
    panel.querySelectorAll<HTMLElement>('[data-i]').forEach((li) =>
      li.addEventListener('click', () => {
        const p = problems[Number(li.dataset.i)];
        const obj = store.model.objects.find((o) => p.startsWith(`${o.id}:`) || p.startsWith(`${o.id} (`) || p.startsWith(`${o.id} `));
        if (obj) store.select({ kind: 'object', id: obj.id });
      }),
    );
    return;
  }

  trace = runFlowTrace(store.model, { maxEntities: 30 });
  const steps = trace.steps;
  const queueObjs = new Set<string>();
  const resObjs = new Set<string>();
  for (const s of steps) {
    for (const k of Object.keys(s.queues)) queueObjs.add(k);
    for (const k of Object.keys(s.busy)) resObjs.add(k);
  }
  // blocos que têm fila mesmo que não chegue a ser usada
  for (const o of store.model.objects) if (['Processo', 'Ocupar', 'Reter', 'Juntar', 'Sincronizar'].some((t) => o.type === t)) queueObjs.add(o.id);

  panel.innerHTML = `
    <div class="flow-head">
      <strong>🔍 ${tr('Verificar fluxo', 'Check flow')}</strong>
      <span class="flow-ctrl">
        <button type="button" class="btn" data-a="restart" title="${tr('Recomeçar', 'Restart')}">⏮</button>
        <button type="button" class="btn" data-a="back" title="${tr('Passo anterior', 'Previous step')}">◀︎</button>
        <button type="button" class="btn primary" data-a="play" title="${tr('Reproduzir / pausa', 'Play / pause')}">⏸</button>
        <button type="button" class="btn" data-a="next" title="${tr('Passo seguinte', 'Next step')}">▶︎|</button>
        <label class="flow-speed" title="${tr('Velocidade: unidades de tempo simulado por segundo', 'Speed: simulated time units per second')}">
          <select data-a="speed">${SPEEDS.map((v, i) => `<option value="${i}" ${i === speedIdx ? 'selected' : ''}>${v}×</option>`).join('')}</select></label>
      </span>
      <button type="button" class="icon-btn small" data-close aria-label="${tr('Fechar', 'Close')}">✕</button>
    </div>
    <div class="flow-status"></div>
    ${trace.error ? `<p class="status error">⚠ ${tr('A verificação encontrou um problema:', 'The check found a problem:')} ${esc(trace.error)}</p>` : ''}
    <div class="seg flow-views"><button type="button" data-v="all" class="active">${tr('Tudo', 'All')}</button><button type="button" data-v="ent">${tr('Por entidade', 'By entity')}</button></div>
    <div class="flow-log"></div>`;

  const statusEl = panel.querySelector<HTMLElement>('.flow-status')!;
  const logEl = panel.querySelector<HTMLElement>('.flow-log')!;
  const playBtn = panel.querySelector<HTMLButtonElement>('[data-a=play]')!;
  const moveMs = () => Math.round(Math.min(600, Math.max(90, 600 / Math.sqrt(SPEEDS[speedIdx]))));

  const line = (s: FlowStep, withEnt: boolean) => {
    const [icon, pt, en] = KIND[s.kind];
    const where = s.kind === 'leave' && s.to ? `<b>${esc(s.object)}</b> → <b>${esc(s.to)}</b>` : `<b>${esc(s.object)}</b>`;
    const q = s.kind === 'queue' ? ` <span class="muted">(${tr('fila', 'queue')} ${s.queues[s.object] ?? 0})</span>` : '';
    const r = (s.kind === 'seize' || s.kind === 'release') && s.busy[s.object] ? ` <span class="muted">(${s.busy[s.object][0]}/${s.busy[s.object][1]})</span>` : '';
    return `<div class="flow-line ${s.entity === selected ? 'sel' : ''}" ${s.entity !== undefined ? `data-e="${s.entity}"` : ''}><span class="flow-t">${fmtNum(s.time, 2)}</span> ${icon} ${withEnt && s.entity !== undefined ? `<b class="flow-who">${esc(s.entityType ?? '')} ${s.entity}</b> ` : ''}${tr(pt, en)} ${where}${q}${r}</div>`;
  };

  function renderLog(): void {
    const done = steps.slice(0, cursor);
    if (view === 'all') {
      const shown = done.slice(-300);
      logEl.innerHTML = shown.length ? shown.map((s) => line(s, true)).join('') : `<p class="muted small">${tr('Carregue em ▶︎ ou em ▶︎| para avançar.', 'Press ▶︎ or ▶︎| to advance.')}</p>`;
      logEl.scrollTop = logEl.scrollHeight;
    } else {
      const created = done.filter((s) => s.kind === 'create' && s.entity !== undefined);
      if (selected === null) {
        logEl.innerHTML = created.length
          ? `<p class="muted small">${tr('Toque numa entidade (aqui ou na tela) para ver o seu percurso.', 'Tap an entity (here or on the canvas) to see its path.')}</p>` +
            created.map((s) => `<div class="flow-line ent" data-e="${s.entity}"><b>${esc(s.entityType ?? '')} ${s.entity}</b> <span class="muted">t = ${fmtNum(s.time, 2)}</span> · ${esc(statusText(ents.get(s.entity!)))}</div>`).join('')
          : `<p class="muted small">${tr('Ainda nenhuma entidade foi criada.', 'No entity has been created yet.')}</p>`;
      } else {
        const path = done.filter((s) => s.entity === selected);
        logEl.innerHTML = `<button type="button" class="link-btn" data-back>← ${tr('Todas as entidades', 'All entities')}</button>` + path.map((s) => line(s, false)).join('');
        logEl.querySelector('[data-back]')!.addEventListener('click', () => pick(null));
      }
    }
    logEl.querySelectorAll<HTMLElement>('[data-e]').forEach((d) => d.addEventListener('click', () => pick(Number(d.dataset.e))));
  }

  const statusText = (e?: EntityView) =>
    !e ? '' : e.status === 'gone' ? tr('saiu', 'left') : e.status === 'queue' ? tr(`na fila em ${e.obj}`, `in queue at ${e.obj}`) : e.status === 'move' ? tr(`a caminho de ${e.obj}`, `on the way to ${e.obj}`) : tr(`em ${e.obj}`, `at ${e.obj}`);

  function pick(id: number | null): void {
    selected = id;
    if (id !== null) {
      view = 'ent';
      panel.querySelectorAll<HTMLElement>('[data-v]').forEach((b) => b.classList.toggle('active', b.dataset.v === 'ent'));
    }
    draw();
  }

  function draw(): void {
    const step = cursor > 0 ? steps[cursor - 1] : null;
    canvas.setFlowOverlay({ ents, step, queueObjs, resObjs, moveMs: moveMs(), highlight: settings.highlightCheck, selected, onPick: pick });
    const inSys = [...ents.values()].filter((e) => e.status !== 'gone').length;
    statusEl.innerHTML = `t = <b>${fmtNum(clock, 2)}</b> · ${tr('passo', 'step')} ${cursor}/${steps.length} · ${tr(`${inSys} no sistema`, `${inSys} in the system`)}${trace!.truncated && cursor >= steps.length ? ` · <span class="muted">${tr('fim da verificação (limite de entidades)', 'end of check (entity limit)')}</span>` : ''}`;
    playBtn.textContent = playing ? '⏸' : '▶︎';
    const key = `${cursor}|${view}|${selected}`;
    if (key !== logKey) {
      logKey = key;
      renderLog();
    }
  }
  let logKey = '';

  function advance(n = 1): void {
    for (let i = 0; i < n && cursor < steps.length; i++) {
      applyStep(ents, steps[cursor], cursor);
      clock = steps[cursor].time;
      cursor++;
    }
  }

  let hold = 0;
  function tick(t: number): void {
    if (!playing) return;
    const dt = last ? Math.min(0.25, (t - last) / 1000) : 0;
    last = t;
    let changed = false;
    if (t >= hold) {
      if (cursor < steps.length && steps[cursor].time <= clock + 1e-12) {
        const k = steps[cursor].kind;
        advance(1);
        changed = true;
        // dá tempo para se ver o movimento antes do acontecimento seguinte
        hold = t + (k === 'leave' || k === 'enter' ? moveMs() : 60);
      } else if (cursor < steps.length) {
        clock = Math.min(steps[cursor].time, clock + dt * SPEEDS[speedIdx]);
        changed = true;
      }
    }
    if (cursor >= steps.length) playing = false;
    if (changed || !playing) draw();
    if (playing) timer = requestAnimationFrame(tick);
  }

  const play = (on: boolean) => {
    playing = on && cursor < steps.length;
    last = 0;
    cancelAnimationFrame(timer);
    if (playing) timer = requestAnimationFrame(tick);
    draw();
  };

  panel.querySelector('[data-close]')!.addEventListener('click', close);
  playBtn.addEventListener('click', () => play(!playing));
  panel.querySelector('[data-a=next]')!.addEventListener('click', () => {
    play(false);
    advance(1);
    draw();
  });
  panel.querySelector('[data-a=back]')!.addEventListener('click', () => {
    play(false);
    cursor = Math.max(0, cursor - 1);
    ents = entitiesAt(steps, cursor);
    clock = cursor ? steps[cursor - 1].time : 0;
    draw();
  });
  panel.querySelector('[data-a=restart]')!.addEventListener('click', () => {
    cursor = 0;
    clock = 0;
    ents = new Map();
    selected = null;
    play(true);
  });
  panel.querySelector<HTMLSelectElement>('[data-a=speed]')!.addEventListener('change', (e) => {
    speedIdx = Number((e.target as HTMLSelectElement).value);
    draw();
  });
  panel.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((b) =>
    b.addEventListener('click', () => {
      view = b.dataset.v as 'all' | 'ent';
      if (view === 'all') selected = null;
      panel.querySelectorAll('[data-v]').forEach((x) => x.classList.toggle('active', x === b));
      draw();
    }),
  );
  play(true);
}
