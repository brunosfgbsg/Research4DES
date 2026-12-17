/**
 * Painel de propriedades: edita o objeto ou a ligação selecionada, ou os dados do modelo.
 */
import type { EditorStore } from '../../app/editorStore';
import {
  copyTypeForObject,
  deriveTypeForObject,
  formatScalar,
  getType,
  isModelType,
  parseScalar,
  removeLink,
  removeObject,
  renameObject,
  setProperty,
} from '../../app/modelOps';
import type { Model, PropertyDef, ValueExpr } from '../../engine';
import { esc } from '../util';
import { openTypeEditor } from './typeEditor';

export const DIST_LABELS: Record<string, string> = {
  uniform: 'Uniforme',
  exponential: 'Exponencial',
  triangular: 'Triangular',
  normal: 'Normal',
  lognormal: 'Lognormal',
  erlang: 'Erlang',
  gamma: 'Gama',
  weibull: 'Weibull',
  discrete: 'Discreta',
};

export const DIST_FIELDS: Record<string, string[]> = {
  uniform: ['min', 'max'],
  exponential: ['mean'],
  triangular: ['min', 'mode', 'max'],
  normal: ['mean', 'std'],
  lognormal: ['mean', 'std'],
  erlang: ['mean', 'k'],
  gamma: ['shape', 'scale'],
  weibull: ['shape', 'scale'],
  discrete: ['values', 'probs'],
};

const FIELD_LABELS: Record<string, string> = {
  min: 'Mínimo',
  max: 'Máximo',
  mean: 'Média',
  mode: 'Moda',
  std: 'Desvio-padrão',
  k: 'Fases (k)',
  shape: 'Forma',
  scale: 'Escala',
  values: 'Valores (separados por ;)',
  probs: 'Probabilidades (separadas por ;)',
};

const DIST_DEFAULTS: Record<string, Record<string, ValueExpr | ValueExpr[]>> = {
  uniform: { min: 0, max: 1 },
  exponential: { mean: 1 },
  triangular: { min: 0, mode: 1, max: 2 },
  normal: { mean: 1, std: 0.1 },
  lognormal: { mean: 1, std: 0.5 },
  erlang: { mean: 1, k: 2 },
  gamma: { shape: 2, scale: 0.5 },
  weibull: { shape: 2, scale: 1 },
  discrete: { values: [1, 2], probs: [0.5, 0.5] },
};

const PROP_LABELS: Record<string, string> = {
  InterarrivalTime: 'Tempo entre chegadas',
  FirstArrival: 'Primeira chegada',
  EntitiesPerArrival: 'Entidades por chegada',
  MaxArrivals: 'Máximo de chegadas',
  Capacity: 'Capacidade',
  ProcessingTime: 'Tempo de processamento',
};

export function createInspector(store: EditorStore, onMessage: (msg: string, isError?: boolean) => void): HTMLElement {
  const el = document.createElement('div');
  el.className = 'inspector';
  let lastKey = '';

  const commit = (fn: (m: Model) => string | null | void) => {
    const err = store.edit(fn);
    if (err) {
      onMessage(err, true);
      lastKey = '';
      render();
    }
  };

  function render(): void {
    const m = store.model;
    const s = store.selection;
    const subject = s?.kind === 'object' ? m.objects.find((o) => o.id === s.id) : s?.kind === 'link' ? m.links[s.index] : null;
    const key = JSON.stringify([s, subject, m.parameters, s ? null : [m.name, m.description, m.timeUnit, m.objects.length, m.links.length]]);
    if (key === lastKey) return;
    lastKey = key;

    if (s?.kind === 'object' && subject) renderObject(s.id);
    else if (s?.kind === 'link' && subject) renderLink(s.index);
    else renderModel();
  }

  function renderModel(): void {
    const m = store.model;
    el.innerHTML = `
      <h3>Modelo</h3>
      <label class="field"><span>Nome</span><input id="m-name" value="${esc(m.name)}"></label>
      <label class="field"><span>Descrição</span><textarea id="m-desc" rows="3">${esc(m.description ?? '')}</textarea></label>
      <label class="field"><span>Unidade de tempo</span><input id="m-unit" value="${esc(m.timeUnit ?? '')}" placeholder="ex.: min"></label>
      <label class="field"><span>Modelo 3D das entidades (endereço .glb)</span><input id="m-ent" value="${esc(m.entityVisual?.model ?? '')}" placeholder="vazio = esfera"></label>
      <p class="muted small">${m.objects.length} objetos, ${m.links.length} ligações. Selecione um bloco ou uma ligação para editar.</p>`;
    el.querySelector<HTMLInputElement>('#m-ent')!.addEventListener('change', (e) =>
      commit((mm) => {
        const url = (e.target as HTMLInputElement).value.trim();
        if (url) mm.entityVisual = { ...(mm.entityVisual ?? {}), model: url };
        else delete mm.entityVisual;
      }),
    );
    el.querySelector<HTMLInputElement>('#m-name')!.addEventListener('change', (e) =>
      commit((mm) => void (mm.name = (e.target as HTMLInputElement).value.trim() || 'Modelo sem nome')),
    );
    el.querySelector<HTMLTextAreaElement>('#m-desc')!.addEventListener('change', (e) =>
      commit((mm) => void (mm.description = (e.target as HTMLTextAreaElement).value.trim() || undefined)),
    );
    el.querySelector<HTMLInputElement>('#m-unit')!.addEventListener('change', (e) =>
      commit((mm) => void (mm.timeUnit = (e.target as HTMLInputElement).value.trim() || undefined)),
    );
  }

  function renderLink(index: number): void {
    const l = store.model.links[index];
    el.innerHTML = `
      <h3>Ligação</h3>
      <p><strong>${esc(l.from)}</strong> → <strong>${esc(l.to)}</strong></p>
      <label class="field"><span>Peso</span><input id="l-weight" type="number" min="0" step="any" value="${l.weight ?? 1}"></label>
      <p class="muted small">Quando um objeto tem várias saídas, cada entidade escolhe uma ao acaso, com probabilidade proporcional ao peso.</p>
      <div class="travel"></div>
      <button type="button" class="btn danger" id="l-del">Apagar ligação</button>`;
    el.querySelector('.travel')!.append(
      propertyLikeEditor('Tempo de deslocação', 'Tempo que a entidade leva a percorrer a ligação. Na vista 3D vê-se a entidade a deslocar-se.', l.travelTime ?? 0, (v) =>
        commit((m) => {
          if (v === undefined || v === 0 || v === null) delete m.links[index].travelTime;
          else m.links[index].travelTime = v;
        }),
      ),
    );
    el.querySelector<HTMLInputElement>('#l-weight')!.addEventListener('change', (e) => {
      const w = Number((e.target as HTMLInputElement).value);
      commit((m) => {
        if (!(w >= 0)) return 'O peso tem de ser um número positivo.';
        if (w === 1) delete m.links[index].weight;
        else m.links[index].weight = w;
      });
    });
    el.querySelector('#l-del')!.addEventListener('click', () => commit((m) => removeLink(m, index)));
  }

  function renderObject(id: string): void {
    const m = store.model;
    const obj = m.objects.find((o) => o.id === id)!;
    let typeInfo;
    try {
      typeInfo = getType(m, obj.type);
    } catch (e) {
      el.innerHTML = `<h3>${esc(obj.id)}</h3><p class="status error">${esc((e as Error).message)}</p>`;
      return;
    }
    const props = Object.entries(typeInfo.properties);
    el.innerHTML = `
      <h3>Objeto</h3>
      <label class="field"><span>Nome</span><input id="o-id" value="${esc(obj.id)}"></label>
      <p class="muted small">Tipo: <strong>${esc(typeInfo.lineage.join(' → '))}</strong></p>
      <div class="type-actions">
        ${isModelType(m, obj.type) ? `<button type="button" class="btn primary" id="o-edit-type">Editar processos do tipo ${esc(obj.type)}</button>` : ''}
        <div class="type-new">
          <input id="o-new-type" placeholder="Nome do novo tipo" value="${esc(suggestTypeName(obj.type))}">
          <button type="button" class="btn" id="o-derive" title="O novo tipo herda tudo e continua a receber as alterações do tipo atual">Derivar</button>
          <button type="button" class="btn" id="o-copy" title="Cópia independente, sem ligação ao tipo atual">Copiar</button>
        </div>
        ${isModelType(m, obj.type) ? '' : '<p class="muted small">Os tipos de base não se editam diretamente: derive um tipo novo para mudar os processos deste objeto.</p>'}
      </div>
      <div class="props"></div>
      <details class="visual-box" ${obj.visual ? 'open' : ''}>
        <summary>Aspeto 3D</summary>
        <label class="field"><span>Modelo glTF (endereço .glb ou .gltf)</span>
          <input id="v-model" value="${esc(obj.visual?.model ?? '')}" placeholder="vazio = forma de base"></label>
        <div class="param-grid two">
          <label><span>Escala</span><input id="v-scale" value="${obj.visual?.scale ?? 1}" inputmode="decimal"></label>
          <label><span>Rotação (°)</span><input id="v-rot" value="${obj.visual?.rotation ?? 0}" inputmode="decimal"></label>
        </div>
        <p class="muted small">Também pode ajustar na vista 3D com as pegas. Modelos livres:
          <a href="https://kenney.nl/assets?q=3d" target="_blank" rel="noopener">Kenney</a>,
          <a href="https://quaternius.com" target="_blank" rel="noopener">Quaternius</a>,
          <a href="https://poly.pizza" target="_blank" rel="noopener">Poly Pizza</a>.</p>
      </details>
      <button type="button" class="btn danger" id="o-del">Apagar objeto</button>`;
    const setVisual = (patch: Record<string, unknown>) =>
      commit((mm) => {
        const o = mm.objects.find((x) => x.id === id);
        if (!o) return;
        const v: Record<string, unknown> = { ...(o.visual ?? {}), ...patch };
        for (const k of Object.keys(v)) if (v[k] === undefined) delete v[k];
        o.visual = Object.keys(v).length ? (v as typeof o.visual) : undefined;
        if (!o.visual) delete o.visual;
      });
    el.querySelector<HTMLInputElement>('#v-model')!.addEventListener('change', (e) => setVisual({ model: (e.target as HTMLInputElement).value.trim() || undefined }));
    el.querySelector<HTMLInputElement>('#v-scale')!.addEventListener('change', (e) => {
      const n = Number((e.target as HTMLInputElement).value.replace(',', '.'));
      if (!(n > 0)) return onMessage('A escala tem de ser um número positivo.', true);
      setVisual({ scale: n === 1 ? undefined : n });
    });
    el.querySelector<HTMLInputElement>('#v-rot')!.addEventListener('change', (e) => {
      const n = Number((e.target as HTMLInputElement).value.replace(',', '.'));
      if (!Number.isFinite(n)) return onMessage('A rotação tem de ser um número.', true);
      setVisual({ rotation: n % 360 || undefined });
    });
    el.querySelector<HTMLInputElement>('#o-id')!.addEventListener('change', (e) => {
      const newId = (e.target as HTMLInputElement).value.trim();
      const err = store.edit((mm) => renameObject(mm, id, newId));
      if (err) {
        onMessage(err, true);
        lastKey = '';
        render();
      } else store.select({ kind: 'object', id: newId });
    });
    el.querySelector('#o-del')!.addEventListener('click', () => commit((mm) => removeObject(mm, id)));
    el.querySelector('#o-edit-type')?.addEventListener('click', () => openTypeEditor(store, obj.type, onMessage));
    const newTypeName = () => el.querySelector<HTMLInputElement>('#o-new-type')!.value.trim();
    el.querySelector('#o-derive')!.addEventListener('click', () => {
      const n = newTypeName();
      const err = store.edit((mm) => deriveTypeForObject(mm, id, n));
      if (err) onMessage(err, true);
      else {
        onMessage(`Criado o tipo ${n}, derivado de ${obj.type}.`);
        openTypeEditor(store, n, onMessage);
      }
    });
    el.querySelector('#o-copy')!.addEventListener('click', () => {
      const n = newTypeName();
      const err = store.edit((mm) => copyTypeForObject(mm, id, n));
      if (err) onMessage(err, true);
      else {
        onMessage(`Criado o tipo ${n}, cópia de ${obj.type}.`);
        openTypeEditor(store, n, onMessage);
      }
    });

    const box = el.querySelector<HTMLDivElement>('.props')!;
    if (props.length === 0) box.innerHTML = '<p class="muted small">Este tipo não tem propriedades.</p>';
    for (const [name, def] of props) box.append(propertyEditor(id, name, def, obj.properties?.[name]));
  }

  function suggestTypeName(base: string): string {
    const taken = new Set([...(store.model.objectTypes ?? []).map((t) => t.name), 'Source', 'Server', 'Sink']);
    for (let i = 1; ; i++) if (!taken.has(`Meu${base}${i}`)) return `Meu${base}${i}`;
  }

  function propertyEditor(id: string, name: string, def: PropertyDef, value: ValueExpr | undefined): HTMLElement {
    const m = store.model;
    const row = document.createElement('div');
    row.className = 'prop';
    const current = value === undefined ? def.default : value;
    const overridden = value !== undefined;
    const label = PROP_LABELS[name] ?? name;
    row.innerHTML = `
      <div class="prop-head">
        <span title="${esc(def.description ?? '')}">${esc(label)}</span>
        ${overridden ? '<button type="button" class="link-btn" data-reset title="Voltar ao valor por omissão">repor</button>' : ''}
      </div>`;
    row.querySelector('[data-reset]')?.addEventListener('click', () => commit((mm) => setProperty(mm, id, name, undefined)));

    const set = (v: ValueExpr | undefined) => commit((mm) => setProperty(mm, id, name, v));
    const isDist = !!current && typeof current === 'object' && 'dist' in current;

    if (def.kind === 'distribution' || isDist) {
      const dist = isDist ? String((current as { dist: string }).dist) : 'fixed';
      const sel = document.createElement('select');
      sel.innerHTML =
        `<option value="fixed">Valor fixo</option>` +
        Object.entries(DIST_LABELS)
          .map(([k, v]) => `<option value="${k}">${v}</option>`)
          .join('');
      sel.value = dist === 'constant' ? 'fixed' : dist;
      row.append(sel);
      sel.addEventListener('change', () => {
        if (sel.value === 'fixed') set(isDist ? (((current as Record<string, ValueExpr>).mean as ValueExpr) ?? 1) : current ?? 1);
        else set({ dist: sel.value as 'exponential', ...(DIST_DEFAULTS[sel.value] as Record<string, ValueExpr>) });
      });
      if (sel.value === 'fixed') {
        row.append(scalarInput(current, (v) => set(v)));
      } else {
        const obj = current as Record<string, ValueExpr | ValueExpr[]>;
        for (const f of DIST_FIELDS[sel.value]) {
          const lab = document.createElement('label');
          lab.className = 'subfield';
          lab.innerHTML = `<span>${FIELD_LABELS[f]}</span>`;
          const isList = f === 'values' || f === 'probs';
          if (isList) {
            const inp = document.createElement('input');
            inp.value = ((obj[f] as ValueExpr[]) ?? []).map(formatScalar).join('; ');
            inp.addEventListener('change', () => {
              const parts = inp.value.split(';').map((p) => parseScalar(p, m));
              const bad = parts.find((p) => p instanceof Error);
              if (bad) return onMessage((bad as Error).message, true);
              set({ ...(obj as object), [f]: parts as ValueExpr[] } as ValueExpr);
            });
            lab.append(inp);
          } else {
            lab.append(scalarInput(obj[f] as ValueExpr, (v) => set({ ...(obj as object), [f]: v } as ValueExpr)));
          }
          row.append(lab);
        }
      }
    } else {
      row.append(scalarInput(current, (v) => set(v), def.kind === 'integer' && def.default === null ? 'sem limite' : undefined));
    }
    return row;
  }

  /** Editor de um valor fora das propriedades do tipo (ex.: tempo de deslocação). */
  function propertyLikeEditor(title: string, description: string, value: ValueExpr, onSet: (v: ValueExpr | undefined) => void): HTMLElement {
    const row = document.createElement('div');
    row.className = 'prop';
    row.innerHTML = `<div class="prop-head"><span title="${esc(description)}">${esc(title)}</span></div>`;
    const isDist = !!value && typeof value === 'object' && 'dist' in value;
    const sel = document.createElement('select');
    sel.innerHTML = `<option value="fixed">Valor fixo</option>` + Object.entries(DIST_LABELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
    sel.value = isDist ? String((value as { dist: string }).dist) : 'fixed';
    sel.addEventListener('change', () => {
      if (sel.value === 'fixed') onSet(0);
      else onSet({ dist: sel.value as 'exponential', ...(DIST_DEFAULTS[sel.value] as Record<string, ValueExpr>) });
    });
    row.append(sel);
    if (!isDist) row.append(scalarInput(value, (v) => onSet(v)));
    else {
      const obj = value as Record<string, ValueExpr>;
      for (const f of DIST_FIELDS[sel.value].filter((x) => x !== 'values' && x !== 'probs')) {
        const lab = document.createElement('label');
        lab.className = 'subfield';
        lab.innerHTML = `<span>${FIELD_LABELS[f]}</span>`;
        lab.append(scalarInput(obj[f], (v) => onSet({ ...(obj as object), [f]: v } as ValueExpr)));
        row.append(lab);
      }
    }
    return row;
  }

  function scalarInput(value: ValueExpr | undefined, onSet: (v: ValueExpr) => void, placeholder?: string): HTMLElement {
    const m = store.model;
    const inp = document.createElement('input');
    inp.value = formatScalar(value);
    if (placeholder) inp.placeholder = placeholder;
    inp.setAttribute('list', 'r4des-params');
    inp.title = 'Um número ou o nome de um parâmetro do modelo';
    if (value && typeof value === 'object' && 'param' in value) inp.classList.add('is-param');
    inp.addEventListener('change', () => {
      const v = parseScalar(inp.value, m);
      if (v instanceof Error) {
        onMessage(v.message, true);
        inp.value = formatScalar(value);
        return;
      }
      onSet(v);
    });
    return inp;
  }

  store.subscribe(render);
  render();
  return el;
}
