/**
 * Tela do fluxo de processo (SVG): blocos, ligações, arrastar, ligar, zoom e deslocamento.
 */
import { selectedIds, type EditorStore } from '../../app/editorStore';
import { addLink, addObject, autoLink, autoLinkOut, getType, insertOnLink, moveObject, objectPorts, removeLink, removeObject } from '../../app/modelOps';
import { loadSettings } from '../../app/settings';
import { tr } from '../../app/i18n';
import { BASE_LIBRARY, DEFAULT_PICTURE, pictureFor, SUB_TYPE, validateModel } from '../../engine';
import { blockSummary } from './blockInfo';

/** Ícone e nome do tipo em partes separadas, para a tradução da interface apanhar o nome. */
function setTypeLabel(el: SVGElement, icon: string, label: string): void {
  el.textContent = '';
  if (icon) {
    const i = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
    i.textContent = `${icon} `;
    el.append(i);
  }
  const l = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
  l.textContent = label;
  el.append(l);
}
import type { EntityView, FlowStep } from '../../app/flowTrace';

const NS = 'http://www.w3.org/2000/svg';
export const NODE_W = 132;
export const NODE_H = 66;

const TYPE_COLORS: Record<string, string> = {
  Source: 'var(--c-source)',
  Server: 'var(--c-server)',
  Sink: 'var(--c-sink)',
  Criar: 'var(--c-source)',
  Eliminar: 'var(--c-sink)',
  Processo: 'var(--c-server)',
  Ocupar: 'var(--c-server)',
  Libertar: 'var(--c-server)',
  Esperar: 'var(--c-server)',
  Decidir: 'var(--c-decide)',
  Atribuir: 'var(--c-data)',
  Registar: 'var(--c-data)',
  Reter: 'var(--c-decide)',
  Sinal: 'var(--c-decide)',
  Sincronizar: 'var(--c-custom)',
  Juntar: 'var(--c-custom)',
  Separar: 'var(--c-custom)',
};

type Side = 'right' | 'top' | 'bottom';
interface Anchor {
  x: number;
  y: number;
  side: Side;
}

/** Posição das saídas em relação ao canto do bloco. No losango: 1.º ramo à direita, Senão em baixo, 2.º ramo em cima. */
function outputAnchors(shape: string | undefined, outputs: string[]): Anchor[] {
  if (shape === 'diamond') {
    const n = outputs.length;
    return outputs.map((_, i) => {
      if (i === n - 1 && n > 1) return { x: NODE_W / 2, y: NODE_H, side: 'bottom' as Side };
      if (i === 0) return { x: NODE_W, y: NODE_H / 2, side: 'right' as Side };
      if (i === 1) return { x: NODE_W / 2, y: 0, side: 'top' as Side };
      // ramos seguintes: na aresta superior direita
      const t = (i - 1) / (n - 1);
      return { x: NODE_W / 2 + (NODE_W / 2) * t, y: (NODE_H / 2) * t, side: 'right' as Side };
    });
  }
  return outputs.map((_, i) => ({ x: NODE_W, y: (NODE_H * (i + 1)) / (outputs.length + 1), side: 'right' as Side }));
}

const DIR: Record<Side, [number, number]> = { right: [1, 0], top: [0, -1], bottom: [0, 1] };

export interface Canvas {
  element: HTMLElement;
  fit(): void;
  /** Zoom pelo teclado. */
  zoomStep(k: 'in' | 'out' | 'reset'): void;
  /** Converte coordenadas do ecrã em coordenadas do modelo. */
  toWorld(clientX: number, clientY: number): { x: number; y: number };
  /** O ponto do ecrã está sobre a tela visível? */
  isOver(clientX: number, clientY: number): boolean;
  /** Acrescenta um bloco no ponto do ecrã (ou ao centro), com inserção em ligação e ligação automática. */
  place(type: string, clientX?: number, clientY?: number): void;
  /** Realça a ligação debaixo do ponto (bloco a ser arrastado por cima); sem argumentos, tira o realce. */
  hoverDrop(clientX?: number, clientY?: number): void;
  /** Verificar fluxo: entidades, filas e recursos por cima dos blocos (null para tirar). */
  setFlowOverlay(o: FlowOverlay | null): void;
}

export interface FlowOverlay {
  ents: Map<number, EntityView>;
  step: FlowStep | null;
  /** Blocos com fila e com recurso (mostram sempre o contador). */
  queueObjs: Set<string>;
  resObjs: Set<string>;
  moveMs: number;
  highlight: boolean;
  selected: number | null;
  onPick: (entity: number) => void;
}


function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

export function createCanvas(store: EditorStore, onMessage: (msg: string, isError?: boolean) => void): Canvas {
  const wrap = document.createElement('div');
  wrap.className = 'canvas-wrap';
  wrap.tabIndex = 0;
  const root = svg('svg', { class: 'canvas' });
  root.innerHTML = `
    <defs>
      <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" class="grid-dot"/></pattern>
      <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0,0 L10,5 L0,10 z" class="arrow-head"/></marker>
      <marker id="arrow-sel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0,0 L10,5 L0,10 z" class="arrow-head sel"/></marker>
    </defs>`;
  const bg = svg('rect', { class: 'canvas-bg', width: '100%', height: '100%' });
  const gridRect = svg('rect', { fill: 'url(#grid)', x: -50000, y: -50000, width: 100000, height: 100000 });
  const world = svg('g');
  const linksLayer = svg('g');
  const nodesLayer = svg('g');
  const tempLink = svg('path', { class: 'link temp', 'marker-end': 'url(#arrow)' });
  tempLink.style.display = 'none';
  const flowLayer = svg('g', { class: 'flow-layer' });
  world.append(gridRect, linksLayer, tempLink, nodesLayer, flowLayer);
  root.append(bg, world);
  const empty = document.createElement('div');
  empty.className = 'canvas-empty';
  empty.textContent = 'Arraste blocos da paleta para aqui (com o rato ou o dedo) ou toque num bloco da paleta. Ligue-os puxando do círculo da direita de um bloco para outro bloco.';
  const crumb = document.createElement('div');
  crumb.className = 'scope-crumb';
  crumb.hidden = true;
  wrap.append(root, empty, crumb);
  const drawCrumb = () => {
    const path = store.scopePath;
    crumb.hidden = path.length === 0;
    if (!path.length) return;
    crumb.replaceChildren();
    const mk = (text: string, levels: number | null) => {
      const b = document.createElement(levels === null ? 'span' : 'button');
      b.textContent = text;
      if (levels !== null) {
        (b as HTMLButtonElement).type = 'button';
        b.addEventListener('click', () => {
          store.exitScope(levels);
          requestAnimationFrame(() => fit());
        });
        b.addEventListener('pointerdown', (e) => e.stopPropagation());
      }
      return b;
    };
    crumb.append(mk(`◂ ${tr('Fluxo principal', 'Main flow')}`, path.length));
    path.forEach((id, i) => {
      crumb.append(document.createTextNode(' › '));
      crumb.append(i === path.length - 1 ? mk(`▣ ${id}`, null) : mk(`▣ ${id}`, path.length - 1 - i));
    });
  };

  let pan = { x: 80, y: 120 };
  let zoom = 1;
  /** Dois dedos na tela: zoom em vez de arrastar. */
  let pinching = false;
  const applyView = () => world.setAttribute('transform', `translate(${pan.x},${pan.y}) scale(${zoom})`);
  applyView();

  const toWorld = (cx: number, cy: number) => {
    const r = root.getBoundingClientRect();
    return { x: (cx - r.left - pan.x) / zoom, y: (cy - r.top - pan.y) / zoom };
  };

  const pos = (id: string) => store.model.objects.find((o) => o.id === id)?.position ?? { x: 0, y: 0 };

  function linkPath(x1: number, y1: number, x2: number, y2: number, side: Side = 'right'): string {
    const d = Math.max(40, Math.hypot(x2 - x1, y2 - y1) / 2.5);
    const [ux, uy] = DIR[side];
    const dx = Math.max(40, Math.abs(x2 - x1) / 2);
    return `M${x1},${y1} C${x1 + ux * (side === 'right' ? dx : d)},${y1 + uy * d} ${x2 - dx},${y2} ${x2},${y2}`;
  }

  /** Geometria de um objeto: forma e saídas. */
  function geometry(id: string): { shape?: string; outputs: string[]; anchors: Anchor[]; input: boolean; inputs: string[] } {
    const m = store.model;
    const o = m.objects.find((x) => x.id === id);
    try {
      const t = getType(m, o!.type);
      const p = objectPorts(m, id);
      return { shape: t.shape, outputs: p.outputs, anchors: outputAnchors(t.shape, p.outputs), input: p.input, inputs: p.inputs };
    } catch {
      return { outputs: [], anchors: [], input: false, inputs: [] };
    }
  }

  /** Altura (em relação ao topo do bloco) de cada entrada. */
  const inputY = (inputs: string[], port: string | undefined) => {
    if (inputs.length <= 1) return NODE_H / 2;
    const k = Math.max(0, inputs.indexOf(port ?? '1'));
    return (NODE_H * (k + 1)) / (inputs.length + 1);
  };

  const portLabel = (p: string) => (p === 'Senao' ? 'Senão' : p === 'Copias' ? 'Cópias' : p);

  function render(): void {
    drawCrumb();
    const m = store.model;
    const sel = store.selection;
    const selIds = new Set(selectedIds(sel));
    empty.hidden = m.objects.length > 0;
    hideBubble();
    let problems: string[] = [];
    try {
      problems = validateModel(m, BASE_LIBRARY);
    } catch {
      /* modelo a meio de ser editado */
    }
    const subIds = new Set(m.objects.filter((o) => o.sub).map((o) => o.id));
    const problemsOf = (id: string) =>
      problems.filter((p) => p.startsWith(`${id}:`) || p.startsWith(`${id} (`) || p.startsWith(`${id} `) || (subIds.has(id) && p.startsWith(`${id}_`)));

    linksLayer.replaceChildren();
    const outCount = new Map<string, number>();
    m.links.forEach((l) => outCount.set(l.from, (outCount.get(l.from) ?? 0) + 1));
    const geos = new Map(m.objects.map((o) => [o.id, geometry(o.id)]));
    m.links.forEach((l, i) => {
      const a = pos(l.from);
      const b = pos(l.to);
      const ga = geos.get(l.from);
      const k = ga ? Math.max(0, ga.outputs.indexOf(l.fromPort ?? ga.outputs[0])) : 0;
      const an = ga?.anchors[k] ?? { x: NODE_W, y: NODE_H / 2, side: 'right' as Side };
      const x1 = a.x - NODE_W / 2 + an.x;
      const y1 = a.y - NODE_H / 2 + an.y;
      const gb = geos.get(l.to);
      const y2 = b.y - NODE_H / 2 + inputY(gb?.inputs ?? [], l.toPort);
      const d = linkPath(x1, y1, b.x - NODE_W / 2, y2, an.side);
      const selected = sel?.kind === 'link' && sel.index === i;
      const g = svg('g', { class: `link-g${selected ? ' selected' : ''}` });
      g.dataset.index = String(i);
      const hit = svg('path', { d, class: 'link-hit' });
      const p = svg('path', { d, class: 'link', 'marker-end': selected ? 'url(#arrow-sel)' : 'url(#arrow)' });
      g.append(hit, p);
      if (ga && ga.outputs.length > 1) {
        const t = svg('text', { x: x1 + DIR[an.side][0] * 14 + (an.side === 'right' ? 0 : 8), y: y1 + DIR[an.side][1] * 14 + (an.side === 'right' ? 16 : 0), class: 'link-label port-label' });
        t.textContent = portLabel(l.fromPort ?? ga.outputs[0]);
        g.append(t);
      } else if ((outCount.get(l.from) ?? 0) > 1) {
        const total = m.links.filter((x) => x.from === l.from).reduce((s, x) => s + (x.weight ?? 1), 0);
        const t = svg('text', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 6, class: 'link-label' });
        t.textContent = `${Math.round(((l.weight ?? 1) / total) * 100)}%`;
        g.append(t);
      }
      g.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        if (isDoubleTap(`link:${i}`)) {
          store.select({ kind: 'link', index: i });
          showBubble(e.clientX, e.clientY, 'Apagar a ligação', () => store.edit((mm) => removeLink(mm, i)));
          return;
        }
        store.select({ kind: 'link', index: i });
      });
      linksLayer.append(g);
    });

    nodesLayer.replaceChildren();
    for (const o of m.objects) {
      const p = o.position ?? { x: 0, y: 0 };
      let base = o.type;
      let color = 'var(--c-custom)';
      try {
        const t = getType(m, o.type);
        base = t.lineage[0];
        color = TYPE_COLORS[base] ?? color;
      } catch {
        color = 'var(--error)';
      }
      const geo = geos.get(o.id)!;
      let icon = '';
      let label = o.type;
      let info = '';
      try {
        const t = getType(m, o.type);
        icon = t.icon ?? '';
        info = blockSummary(t, o);
        label = t.label && o.type === base ? t.label : o.type === base ? o.type : `${o.type} (${base})`;
      } catch {
        /* tipo desconhecido */
      }
      const selected = selIds.has(o.id);
      const probs = problemsOf(o.id);
      const g = svg('g', { class: `node${selected ? ' selected' : ''}${probs.length ? ' invalid' : ''}`, transform: `translate(${p.x - NODE_W / 2},${p.y - NODE_H / 2})` });
      g.dataset.id = o.id;
      if (geo.shape === 'diamond') {
        const poly = svg('polygon', { points: `0,${NODE_H / 2} ${NODE_W / 2},0 ${NODE_W},${NODE_H / 2} ${NODE_W / 2},${NODE_H}`, class: 'node-box' });
        poly.style.stroke = color;
        const name = svg('text', { x: NODE_W / 2, y: NODE_H / 2 - 1, class: 'node-name', 'text-anchor': 'middle' });
        name.textContent = o.id;
        name.setAttribute('data-notr', ''); // o nome é do utilizador: não se traduz
        const type = svg('text', { x: NODE_W / 2, y: NODE_H / 2 + 13, class: 'node-type', 'text-anchor': 'middle' });
        setTypeLabel(type, icon, label);
        g.append(poly, name, type);
        if (info) {
          const inf = svg('text', { x: NODE_W / 2, y: NODE_H + 13, class: 'node-info', 'text-anchor': 'middle' });
          inf.textContent = info;
          g.append(inf);
        }
      } else {
        const rect = svg('rect', { width: NODE_W, height: NODE_H, rx: 8, class: 'node-box' });
        const band = svg('rect', { width: 6, height: NODE_H, rx: 3, fill: color });
        const name = svg('text', { x: 16, y: 23, class: 'node-name' });
        name.textContent = o.id;
        name.setAttribute('data-notr', ''); // o nome é do utilizador: não se traduz
        const type = svg('text', { x: 16, y: 39, class: 'node-type' });
        setTypeLabel(type, icon, label);
        g.append(rect, band);
        if (o.type === SUB_TYPE || o.sub) g.append(svg('rect', { x: 10, y: 4, width: NODE_W - 14, height: NODE_H - 8, rx: 5, class: 'node-sub-inner' }));
        g.append(name, type);
        if (info) {
          const inf = svg('text', { x: 16, y: 56, class: 'node-info' });
          inf.textContent = info;
          g.append(inf);
        }
      }
      if (geo.inputs.length > 1 || (geo.inputs[0] && geo.inputs[0] !== 'in')) {
        for (const ip of geo.inputs) {
          const cy = inputY(geo.inputs, ip);
          const c = svg('circle', { cx: 0, cy, r: 5, class: 'port in numbered' });
          c.dataset.port = ip;
          const lab = svg('text', { x: 9, y: cy + 3.5, class: 'port-num' });
          lab.textContent = ip;
          g.append(c, lab);
        }
      } else if (geo.input) g.append(svg('circle', { cx: 0, cy: NODE_H / 2, r: 5, class: 'port in' }));
      const linked = new Set(m.links.filter((l) => l.from === o.id).map((l) => l.fromPort ?? geo.outputs[0]));
      geo.outputs.forEach((port, k) => {
        const an = geo.anchors[k];
        const out = svg('circle', { cx: an.x, cy: an.y, r: 6, class: `port out${linked.has(port) ? '' : ' free'}` });
        const tip = svg('title');
        tip.textContent = geo.outputs.length > 1 ? `Saída ${portLabel(port)}` : 'Saída';
        out.append(tip);
        out.addEventListener('pointerdown', (e) => startLink(e, o.id, port, an));
        g.append(out);
      });
      if (probs.length) {
        const warn = svg('g', { class: 'node-warn', transform: `translate(${NODE_W - 10},-6)` });
        warn.append(svg('circle', { r: 9 }));
        const t = svg('text', { y: 4, 'text-anchor': 'middle' });
        t.textContent = '!';
        const tip = svg('title');
        tip.textContent = probs.join('\n');
        warn.append(t, tip);
        g.append(warn);
      }
      if (o.sub) {
        const open = svg('g', { class: 'node-open', transform: `translate(${NODE_W - 16},${NODE_H - 15})` });
        open.append(svg('circle', { r: 9 }));
        const ot = svg('text', { y: 4, 'text-anchor': 'middle' });
        ot.textContent = '⤢';
        const otip = svg('title');
        otip.textContent = tr('Abrir o subprocesso', 'Open the subprocess');
        open.append(ot, otip);
        open.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          e.preventDefault();
          store.enterScope(o.id);
          requestAnimationFrame(() => fit());
        });
        g.append(open);
      }
      g.addEventListener('pointerdown', (e) => {
        if (isDoubleTap(`obj:${o.id}`)) {
          e.stopPropagation();
          store.select({ kind: 'object', id: o.id });
          showBubble(e.clientX, e.clientY, `Apagar ${o.id}`, () => store.edit((mm) => removeObject(mm, o.id)));
          return;
        }
        startDrag(e, o.id);
      });
      nodesLayer.append(g);
    }
  }

  // --- arrastar blocos
  function startDrag(e: PointerEvent, id: string): void {
    if (e.button !== 0) return;
    e.stopPropagation();
    wrap.focus();
    const cur = selectedIds(store.selection);
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      // juntar ou tirar da seleção
      const ids = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      store.select({ kind: 'objects', ids });
      return;
    }
    // a seleção (que abre as Propriedades) só acontece ao largar sem arrastar: arrastar um bloco não abre o painel
    const group = cur.includes(id) && cur.length > 1 ? cur : [id];
    const start = toWorld(e.clientX, e.clientY);
    const tol = e.pointerType === 'mouse' ? 3 : 8; // pixéis no ecrã; o dedo treme mais do que o rato
    const p0 = new Map(group.map((g) => [g, { ...pos(g) }]));
    let moved = false;
    const onMove = (ev: PointerEvent) => {
      if (pinching) return;
      const w = toWorld(ev.clientX, ev.clientY);
      let dx = w.x - start.x;
      let dy = w.y - start.y;
      if (!moved) {
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < tol) return;
        store.checkpoint();
        moved = true;
      }
      const a = p0.get(id)!;
      if (!ev.altKey) {
        dx = Math.round((a.x + dx) / 10) * 10 - a.x;
        dy = Math.round((a.y + dy) / 10) * 10 - a.y;
      }
      for (const [g, p] of p0) moveObject(store.model, g, p.x + dx, p.y + dy);
      store.changed();
      if (group.length === 1) hoverDrop(ev.clientX, ev.clientY, id);
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      hoverDrop();
      if (!moved) {
        if (group.length === 1) store.select({ kind: 'object', id });
      } else if (group.length === 1) tryInsert(id, ev.clientX, ev.clientY);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  /** Ligação debaixo do ponto (para inserir um bloco largado em cima dela), ignorando as do próprio bloco. */
  function linkAt(cx: number, cy: number, id?: string): number | null {
    for (const el of document.elementsFromPoint(cx, cy)) {
      const g = (el as Element).closest?.<SVGGElement>('g.link-g');
      if (!g?.dataset.index) continue;
      const i = Number(g.dataset.index);
      const l = store.model.links[i];
      if (l && (l.from === id || l.to === id)) continue;
      return i;
    }
    return null;
  }

  function hoverDrop(cx?: number, cy?: number, id?: string): void {
    linksLayer.querySelectorAll('.drop-target').forEach((g) => g.classList.remove('drop-target'));
    if (cx === undefined || cy === undefined) return;
    const idx = linkAt(cx, cy, id);
    if (idx === null) return;
    const g = linksLayer.querySelector(`g.link-g[data-index="${idx}"]`);
    g?.classList.add('drop-target');
    g?.querySelector('.link')?.setAttribute('marker-end', 'url(#arrow-sel)');
  }

  function tryInsert(id: string, cx: number, cy: number): boolean {
    const idx = linkAt(cx, cy, id);
    if (idx === null) return false;
    const err = store.edit((m) => insertOnLink(m, idx, id));
    if (err) onMessage(err, true);
    else onMessage(`${id} inserido na ligação.`);
    return !err;
  }

  // --- duplo clique / duplo toque: botão Apagar
  let lastTap = { key: '', t: 0 };
  function isDoubleTap(key: string): boolean {
    const now = performance.now();
    const dbl = lastTap.key === key && now - lastTap.t < 400;
    lastTap = dbl ? { key: '', t: 0 } : { key, t: now };
    return dbl;
  }
  const bubble = document.createElement('div');
  bubble.className = 'del-bubble';
  bubble.hidden = true;
  wrap.append(bubble);
  function hideBubble(): void {
    bubble.hidden = true;
  }
  function showBubble(cx: number, cy: number, label: string, action: () => void): void {
    const r = wrap.getBoundingClientRect();
    bubble.innerHTML = `<button type="button" class="btn danger">🗑 ${label.replace(/[<>&]/g, '')}</button>`;
    bubble.style.left = `${Math.min(cx - r.left, r.width - 160)}px`;
    bubble.style.top = `${Math.max(4, cy - r.top - 52)}px`;
    bubble.hidden = false;
    bubble.querySelector('button')!.addEventListener('click', () => {
      hideBubble();
      action();
    });
  }
  bubble.addEventListener('pointerdown', (e) => e.stopPropagation());

  // --- acrescentar blocos (paleta)
  function isOver(cx: number, cy: number): boolean {
    if (wrap.hidden || !wrap.isConnected) return false;
    const r = wrap.getBoundingClientRect();
    return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom;
  }
  function place(type: string, cx?: number, cy?: number): void {
    const r = wrap.getBoundingClientRect();
    const at = cx === undefined || cy === undefined;
    const w = at ? toWorld(r.left + r.width / 2, r.top + r.height / 2) : toWorld(cx, cy);
    const prev = selectedIds(store.selection);
    const prevSel = prev.length === 1 ? prev[0] : null;
    let id = '';
    store.edit((m) => {
      id = addObject(m, type, Math.round(w.x / 10) * 10 + (at ? Math.round(Math.random() * 4) * 10 : 0), Math.round(w.y / 10) * 10);
    });
    if (!id) return;
    const inserted = !at && tryInsert(id, cx!, cy!);
    if (!inserted && loadSettings().autoLink) {
      let from: string | null = null;
      let to: string | null = null;
      store.edit((m) => {
        from = autoLink(m, id, [prevSel, store.lastAdded]);
        // ao tocar na paleta, põe o bloco novo à direita do de origem
        if (from && at) {
          const pf = pos(from);
          moveObject(m, id, pf.x + 200, pf.y);
        }
        // a saída do bloco novo liga-se à entrada livre do bloco mais próximo
        to = autoLinkOut(m, id, [from]);
      });
      const msg = [from ? `entrada ligada a ${from}` : '', to ? `saída ligada a ${to}` : ''].filter(Boolean).join(', ');
      if (msg) onMessage(`${id}: ${msg}.`);
    }
    store.lastAdded = id;
    store.select({ kind: 'object', id });
  }

  // --- criar ligações
  function startLink(e: PointerEvent, from: string, port: string, an: Anchor): void {
    if (e.button !== 0) return;
    e.stopPropagation();
    const a = pos(from);
    const x1 = a.x - NODE_W / 2 + an.x;
    const y1 = a.y - NODE_H / 2 + an.y;
    tempLink.style.display = '';
    const onMove = (ev: PointerEvent) => {
      const w = toWorld(ev.clientX, ev.clientY);
      tempLink.setAttribute('d', linkPath(x1, y1, w.x, w.y, an.side));
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      tempLink.style.display = 'none';
      const hitEl = document.elementFromPoint(ev.clientX, ev.clientY) as Element | null;
      const target = hitEl?.closest<SVGGElement>('g.node');
      const to = target?.dataset.id;
      if (!to || to === from) return;
      // entrada numerada: a do círculo largado, ou a mais próxima da altura do rato
      let toPort = (hitEl as SVGElement | null)?.dataset?.port;
      const gt = geometry(to);
      if (!toPort && gt.inputs.length > 1) {
        const w = toWorld(ev.clientX, ev.clientY);
        const top = pos(to).y - NODE_H / 2;
        toPort = gt.inputs.reduce((best, p) => (Math.abs(top + inputY(gt.inputs, p) - w.y) < Math.abs(top + inputY(gt.inputs, best) - w.y) ? p : best), gt.inputs[0]);
      }
      const err = store.edit((m) => addLink(m, from, to, port, toPort));
      if (err) onMessage(err, true);
    };
    onMove(e);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  // --- deslocar e fazer zoom
  const band = svg('rect', { class: 'sel-band' });
  band.style.display = 'none';
  world.append(band);
  const modeBtn = document.createElement('button');
  modeBtn.type = 'button';
  modeBtn.className = 'btn canvas-mode';
  modeBtn.title = 'Selecionar vários blocos arrastando um retângulo (ou Shift + arrastar)';
  const syncMode = () => {
    modeBtn.textContent = selectMode ? '⬚ Selecionar: ligado' : '⬚ Selecionar';
    modeBtn.classList.toggle('active', selectMode);
  };
  let selectMode = false;
  syncMode();
  modeBtn.addEventListener('click', () => {
    selectMode = !selectMode;
    syncMode();
  });
  modeBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  wrap.append(modeBtn);
  function startBand(e: PointerEvent): void {
    const a = toWorld(e.clientX, e.clientY);
    const base = e.shiftKey ? selectedIds(store.selection) : [];
    band.style.display = '';
    const onMove = (ev: PointerEvent) => {
      const b = toWorld(ev.clientX, ev.clientY);
      const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
      for (const [k, v] of Object.entries({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 })) band.setAttribute(k, String(v));
      const inside = store.model.objects.filter((o) => {
        const p = o.position ?? { x: 0, y: 0 };
        return p.x + NODE_W / 2 > x0 && p.x - NODE_W / 2 < x1 && p.y + NODE_H / 2 > y0 && p.y - NODE_H / 2 < y1;
      }).map((o) => o.id);
      store.select({ kind: 'objects', ids: [...new Set([...base, ...inside])] });
    };
    const onUp = () => {
      band.style.display = 'none';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    wrap.focus();
    if (e.button === 0 && (e.shiftKey || selectMode)) {
      startBand(e);
      return;
    }
    store.select(null);
    const s = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    wrap.classList.add('panning');
    const onMove = (ev: PointerEvent) => {
      if (pinching) return;
      pan = { x: s.px + ev.clientX - s.x, y: s.py + ev.clientY - s.y };
      applyView();
    };
    const onUp = () => {
      wrap.classList.remove('panning');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });

  /** Zoom à volta de um ponto do ecrã (coordenadas relativas à tela). */
  function zoomAt(mx: number, my: number, nz: number): void {
    nz = Math.min(3, Math.max(0.2, nz));
    pan = { x: mx - ((mx - pan.x) * nz) / zoom, y: my - ((my - pan.y) * nz) / zoom };
    zoom = nz;
    applyView();
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
  }

  root.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const r = root.getBoundingClientRect();
      // pinça no trackpad do Mac chega como roda com ctrl
      const k = e.ctrlKey ? 0.01 : 0.0015;
      zoomAt(e.clientX - r.left, e.clientY - r.top, zoom * Math.exp(-e.deltaY * k));
    },
    { passive: false },
  );

  // pinça com dois dedos (iPad/iPhone)
  const pts = new Map<number, { x: number; y: number }>();
  let pinch: { d: number; z: number } | null = null;
  const pinchInfo = () => {
    const [a, b] = [...pts.values()];
    const r = root.getBoundingClientRect();
    return { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top };
  };
  wrap.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'mouse') return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        pinch = { d: pinchInfo().d, z: zoom };
        pinching = true;
        tempLink.style.display = 'none';
      }
    },
    true,
  );
  window.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size === 2) {
      const i = pinchInfo();
      if (pinch.d > 10) zoomAt(i.mx, i.my, (pinch.z * i.d) / pinch.d);
    }
  });
  const endPt = (e: PointerEvent) => {
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (pts.size === 0) pinching = false;
  };
  window.addEventListener('pointerup', endPt);
  window.addEventListener('pointercancel', endPt);

  // botões de zoom
  const zoomBar = document.createElement('div');
  zoomBar.className = 'zoom-bar';
  zoomBar.innerHTML = `<button type="button" class="btn" data-z="out" title="Afastar">−</button><span class="zoom-label">100%</span><button type="button" class="btn" data-z="in" title="Aproximar">+</button><button type="button" class="btn" data-z="fit" title="Ajustar a vista ao modelo">⤢</button>`;
  const zoomLabel = zoomBar.querySelector<HTMLElement>('.zoom-label')!;
  zoomBar.addEventListener('pointerdown', (e) => e.stopPropagation());
  zoomBar.querySelectorAll<HTMLButtonElement>('[data-z]').forEach((b) =>
    b.addEventListener('click', () => {
      const r = root.getBoundingClientRect();
      if (b.dataset.z === 'fit') fit();
      else zoomAt(r.width / 2, r.height / 2, zoom * (b.dataset.z === 'in' ? 1.25 : 0.8));
    }),
  );
  zoomLabel.addEventListener('click', () => {
    const r = root.getBoundingClientRect();
    zoomAt(r.width / 2, r.height / 2, 1);
  });
  wrap.append(zoomBar);

  // --- largar objetos vindos da paleta
  wrap.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types.includes('application/x-r4des-type')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  });
  wrap.addEventListener('drop', (e) => {
    const type = e.dataTransfer?.getData('application/x-r4des-type');
    if (!type) return;
    e.preventDefault();
    const w = toWorld(e.clientX, e.clientY);
    void w;
    place(type, e.clientX, e.clientY);
  });

  // --- Verificar fluxo: sobreposição
  let flow: FlowOverlay | null = null;
  const animStart = new Map<string, number>();
  let raf = 0;
  function linkPathEl(from: string, to: string): SVGPathElement | null {
    const i = store.model.links.findIndex((l) => l.from === from && l.to === to);
    return i < 0 ? null : linksLayer.querySelector<SVGPathElement>(`g.link-g[data-index="${i}"] .link`);
  }
  function badge(x: number, y: number, text: string, cls: string, anchorBottom: boolean, title: string): SVGGElement {
    const g = svg('g', { class: `flow-badge ${cls}` });
    const t = svg('text', { x: x - 7, y: anchorBottom ? y - 5 : y + 12, 'text-anchor': 'end' });
    t.textContent = text;
    const w = text.length * 6.6 + 10;
    g.append(svg('rect', { x: x - w - 1, y: anchorBottom ? y - 17 : y, width: w, height: 16, rx: 8 }), t);
    const tip = svg('title');
    tip.textContent = title;
    g.append(tip);
    flowLayer.append(g);
    // mede o texto já na página para o fundo ficar à medida
    try {
      const tw = t.getComputedTextLength() + 14;
      const r = g.querySelector('rect')!;
      r.setAttribute('width', String(tw));
      r.setAttribute('x', String(x - tw));
    } catch {
      /* sem medição (testes) */
    }
    return g;
  }
  function drawFlow(): void {
    cancelAnimationFrame(raf);
    flowLayer.replaceChildren();
    if (!flow) return;
    const f = flow;
    const now = performance.now();
    let animating = false;
    // bloco ativo
    if (f.step && f.highlight) {
      const p = pos(f.step.kind === 'leave' && f.step.to ? f.step.to : f.step.object);
      flowLayer.append(svg('rect', { x: p.x - NODE_W / 2 - 6, y: p.y - NODE_H / 2 - 6, width: NODE_W + 12, height: NODE_H + 12, rx: 12, class: 'flow-active' }));
    }
    // contadores
    for (const o of store.model.objects) {
      const p = pos(o.id);
      const right = p.x + NODE_W / 2;
      if (f.queueObjs.has(o.id)) {
        const n = f.step?.queues[o.id] ?? 0;
        badge(right, p.y - NODE_H / 2 - 3, `${tr('fila', 'queue')} ${n}`, n ? 'queue busy' : 'queue', true, tr(`Fila_${o.id}: ${n} entidade(s)`, `Fila_${o.id}: ${n} entity(ies)`));
      }
      if (f.resObjs.has(o.id) && f.step) {
        const b = f.step.busy[o.id];
        if (b) badge(right, p.y + NODE_H / 2 + 3, `${b[0]}/${b[1]}`, b[0] >= b[1] ? 'res full' : b[0] ? 'res busy' : 'res', false, tr(`Recurso: ${b[0]} ocupado(s) de ${b[1]}`, `Resource: ${b[0]} busy of ${b[1]}`));
      }
    }
    // entidades
    const inIdx = new Map<string, number>();
    const qIdx = new Map<string, number>();
    for (const e of f.ents.values()) {
      if (e.status === 'gone') continue;
      const key = `${e.id}:${e.changedAt}`;
      if (!animStart.has(key)) animStart.set(key, now);
      const t = (now - animStart.get(key)!) / f.moveMs;
      let x: number;
      let y: number;
      const path = (e.status === 'move' || e.from) && t < 1 ? linkPathEl(e.status === 'move' ? e.from! : e.from!, e.obj) : null;
      if (path) {
        const pt = path.getPointAtLength(Math.max(0, Math.min(1, t)) * path.getTotalLength());
        x = pt.x;
        y = pt.y;
        animating = true;
      } else {
        const p = pos(e.obj);
        if (e.status === 'queue') {
          const k = qIdx.get(e.obj) ?? 0;
          qIdx.set(e.obj, k + 1);
          x = p.x - NODE_W / 2 - 12 - (k % 6) * 15;
          y = p.y - 8 + Math.floor(k / 6) * 15;
        } else {
          const k = inIdx.get(e.obj) ?? 0;
          inIdx.set(e.obj, k + 1);
          x = p.x - NODE_W / 2 + 18 + (k % 7) * 15;
          y = p.y + NODE_H / 2 - 9 - Math.floor(k / 7) * 15;
        }
      }
      const g = svg('g', { class: `flow-dot${f.selected === e.id ? ' selected' : ''}`, transform: `translate(${x},${y})` });
      const c = svg('circle', { r: 7 });
      const color = pictureFor(e.picture ?? DEFAULT_PICTURE).color;
      c.style.fill = color;
      const tx = svg('text', { y: 3, 'text-anchor': 'middle' });
      if (isLight(color)) tx.style.fill = '#1f2937';
      tx.textContent = String(e.id);
      const tip = svg('title');
      tip.textContent = `${e.type} ${e.id}`;
      g.append(c, tx, tip);
      g.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation();
        f.onPick(e.id);
      });
      flowLayer.append(g);
    }
    if (animating) raf = requestAnimationFrame(drawFlow);
  }
  function setFlowOverlay(o: FlowOverlay | null): void {
    flow = o;
    if (!o) animStart.clear();
    wrap.classList.toggle('flow-on', !!o);
    drawFlow();
  }
  store.subscribe(() => flow && drawFlow());

  function fit(): void {
    const objs = store.model.objects;
    const r = root.getBoundingClientRect();
    if (objs.length === 0 || r.width === 0) {
      pan = { x: r.width / 2 || 80, y: r.height / 2 || 120 };
      zoom = 1;
      applyView();
      return;
    }
    const xs = objs.map((o) => o.position?.x ?? 0);
    const ys = objs.map((o) => o.position?.y ?? 0);
    const minX = Math.min(...xs) - NODE_W;
    const maxX = Math.max(...xs) + NODE_W;
    const minY = Math.min(...ys) - NODE_H * 1.5;
    const maxY = Math.max(...ys) + NODE_H * 1.5;
    zoom = Math.min(1.5, Math.max(0.25, Math.min(r.width / (maxX - minX), r.height / (maxY - minY))));
    pan = { x: r.width / 2 - ((minX + maxX) / 2) * zoom, y: r.height / 2 - ((minY + maxY) / 2) * zoom };
    applyView();
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
  }

  store.subscribe(render);
  render();
  // impedir o zoom da página inteira no iPad/iPhone durante a pinça na tela
  wrap.addEventListener('gesturestart', (e) => e.preventDefault());

  /** Zoom pelo teclado (⌘/Ctrl + − 0), à volta do centro da tela. */
  function zoomStep(k: 'in' | 'out' | 'reset'): void {
    const r = root.getBoundingClientRect();
    zoomAt(r.width / 2, r.height / 2, k === 'reset' ? 1 : zoom * (k === 'in' ? 1.25 : 0.8));
  }
  return { element: wrap, fit, zoomStep, toWorld, isOver, place, hoverDrop: (x?: number, y?: number) => hoverDrop(x, y), setFlowOverlay };
}

/** Cor clara (como o amarelo): o número da entidade escreve-se a escuro. */
function isLight(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 170;
}
