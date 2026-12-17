/**
 * Tela do fluxo de processo (SVG): blocos, ligações, arrastar, ligar, zoom e deslocamento.
 */
import type { EditorStore } from '../../app/editorStore';
import { addLink, addObject, getType, moveObject, ports } from '../../app/modelOps';

const NS = 'http://www.w3.org/2000/svg';
export const NODE_W = 132;
export const NODE_H = 58;

const TYPE_COLORS: Record<string, string> = { Source: 'var(--c-source)', Server: 'var(--c-server)', Sink: 'var(--c-sink)' };

export interface Canvas {
  element: HTMLElement;
  fit(): void;
  /** Converte coordenadas do ecrã em coordenadas do modelo. */
  toWorld(clientX: number, clientY: number): { x: number; y: number };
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
  world.append(gridRect, linksLayer, tempLink, nodesLayer);
  root.append(bg, world);
  const empty = document.createElement('div');
  empty.className = 'canvas-empty';
  empty.textContent = 'Arraste objetos da paleta para aqui. Ligue-os puxando do círculo da direita de um bloco para outro bloco.';
  wrap.append(root, empty);

  let pan = { x: 80, y: 120 };
  let zoom = 1;
  const applyView = () => world.setAttribute('transform', `translate(${pan.x},${pan.y}) scale(${zoom})`);
  applyView();

  const toWorld = (cx: number, cy: number) => {
    const r = root.getBoundingClientRect();
    return { x: (cx - r.left - pan.x) / zoom, y: (cy - r.top - pan.y) / zoom };
  };

  const pos = (id: string) => store.model.objects.find((o) => o.id === id)?.position ?? { x: 0, y: 0 };

  function linkPath(x1: number, y1: number, x2: number, y2: number): string {
    const dx = Math.max(40, Math.abs(x2 - x1) / 2);
    return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
  }

  function render(): void {
    const m = store.model;
    const sel = store.selection;
    empty.hidden = m.objects.length > 0;

    linksLayer.replaceChildren();
    const outCount = new Map<string, number>();
    m.links.forEach((l) => outCount.set(l.from, (outCount.get(l.from) ?? 0) + 1));
    m.links.forEach((l, i) => {
      const a = pos(l.from);
      const b = pos(l.to);
      const d = linkPath(a.x + NODE_W / 2, a.y, b.x - NODE_W / 2, b.y);
      const selected = sel?.kind === 'link' && sel.index === i;
      const g = svg('g', { class: `link-g${selected ? ' selected' : ''}` });
      const hit = svg('path', { d, class: 'link-hit' });
      const p = svg('path', { d, class: 'link', 'marker-end': selected ? 'url(#arrow-sel)' : 'url(#arrow)' });
      g.append(hit, p);
      if ((outCount.get(l.from) ?? 0) > 1) {
        const total = m.links.filter((x) => x.from === l.from).reduce((s, x) => s + (x.weight ?? 1), 0);
        const t = svg('text', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 6, class: 'link-label' });
        t.textContent = `${Math.round(((l.weight ?? 1) / total) * 100)}%`;
        g.append(t);
      }
      g.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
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
      const pr = (() => {
        try {
          return ports(m, o.type);
        } catch {
          return { input: false, output: false };
        }
      })();
      const selected = sel?.kind === 'object' && sel.id === o.id;
      const g = svg('g', { class: `node${selected ? ' selected' : ''}`, transform: `translate(${p.x - NODE_W / 2},${p.y - NODE_H / 2})` });
      g.dataset.id = o.id;
      const rect = svg('rect', { width: NODE_W, height: NODE_H, rx: 8, class: 'node-box' });
      const band = svg('rect', { width: 6, height: NODE_H, rx: 3, fill: color });
      const name = svg('text', { x: 16, y: 25, class: 'node-name' });
      name.textContent = o.id;
      const type = svg('text', { x: 16, y: 43, class: 'node-type' });
      type.textContent = o.type === base ? o.type : `${o.type} (${base})`;
      g.append(rect, band, name, type);
      if (pr.input) g.append(svg('circle', { cx: 0, cy: NODE_H / 2, r: 5, class: 'port in' }));
      if (pr.output) {
        const out = svg('circle', { cx: NODE_W, cy: NODE_H / 2, r: 6, class: 'port out' });
        out.addEventListener('pointerdown', (e) => startLink(e, o.id));
        g.append(out);
      }
      g.addEventListener('pointerdown', (e) => startDrag(e, o.id));
      nodesLayer.append(g);
    }
  }

  // --- arrastar blocos
  function startDrag(e: PointerEvent, id: string): void {
    if (e.button !== 0) return;
    e.stopPropagation();
    wrap.focus();
    store.select({ kind: 'object', id });
    const start = toWorld(e.clientX, e.clientY);
    const p0 = { ...pos(id) };
    let moved = false;
    const onMove = (ev: PointerEvent) => {
      const w = toWorld(ev.clientX, ev.clientY);
      let x = p0.x + w.x - start.x;
      let y = p0.y + w.y - start.y;
      if (!ev.altKey) {
        x = Math.round(x / 10) * 10;
        y = Math.round(y / 10) * 10;
      }
      if (!moved) {
        if (Math.hypot(w.x - start.x, w.y - start.y) < 3) return;
        store.checkpoint();
        moved = true;
      }
      moveObject(store.model, id, x, y);
      store.changed();
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  // --- criar ligações
  function startLink(e: PointerEvent, from: string): void {
    if (e.button !== 0) return;
    e.stopPropagation();
    const a = pos(from);
    const x1 = a.x + NODE_W / 2;
    const y1 = a.y;
    tempLink.style.display = '';
    const onMove = (ev: PointerEvent) => {
      const w = toWorld(ev.clientX, ev.clientY);
      tempLink.setAttribute('d', linkPath(x1, y1, w.x, w.y));
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      tempLink.style.display = 'none';
      const target = (document.elementFromPoint(ev.clientX, ev.clientY) as Element | null)?.closest<SVGGElement>('g.node');
      const to = target?.dataset.id;
      if (!to || to === from) return;
      const err = store.edit((m) => addLink(m, from, to));
      if (err) onMessage(err, true);
    };
    onMove(e);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  // --- deslocar e fazer zoom
  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    wrap.focus();
    store.select(null);
    const s = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    wrap.classList.add('panning');
    const onMove = (ev: PointerEvent) => {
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

  root.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const r = root.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      const factor = Math.exp(-e.deltaY * 0.0015);
      const nz = Math.min(3, Math.max(0.25, zoom * factor));
      pan = { x: mx - ((mx - pan.x) * nz) / zoom, y: my - ((my - pan.y) * nz) / zoom };
      zoom = nz;
      applyView();
    },
    { passive: false },
  );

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
    let id = '';
    store.edit((m) => {
      id = addObject(m, type, Math.round(w.x / 10) * 10, Math.round(w.y / 10) * 10);
    });
    store.select({ kind: 'object', id });
  });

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
  }

  store.subscribe(render);
  render();
  return { element: wrap, fit, toWorld };
}
