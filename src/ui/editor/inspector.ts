/**
 * Painel de propriedades: edita o objeto ou a ligação selecionada, ou os dados do modelo.
 */
import type { EditorStore } from '../../app/editorStore';
import { tr } from '../../app/i18n';
import { blockHelp, fieldHelp, propHelp, type FieldHelpKey } from '../../app/helpTexts';
import { nameBase } from '../../app/names';
import {
  copyTypeForObject,
  deriveTypeForObject,
  formatExpression,
  formatScalar,
  getType,
  isModelType,
  parseScalar,
  removeLink,
  addData,
  alignObjects,
  type AlignMode,
  objectPorts,
  removeObject,
  renameObject,
  setProperty,
  uniqueDataName,
} from '../../app/modelOps';
import { assignmentKind, RESERVED_ATTRIBUTES, type AssignmentKind, BASE_LIBRARY, DEFAULT_PICTURE, ENTITY_PICTURES, PICTURE_ATTRIBUTE, knownNames, instanceProps, isSubBoundary, validateModel, type Assignment, type Branch, type Model, type PropValue, type PropertyDef, type ValueExpr } from '../../engine';
import { helpTitle } from '../helpPop';
import { esc } from '../util';
import { exprInput } from './exprInput';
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
    const key = JSON.stringify([s, subject, m.parameters, m.resources, m.variables, m.attributes, s?.kind === 'object' ? m.links.filter((l) => l.from === s.id) : null, null]);
    if (key === lastKey) return;
    lastKey = key;

    if (s?.kind === 'objects') renderMulti(s.ids);
    else if (s?.kind === 'object' && subject) renderObject(s.id);
    else if (s?.kind === 'link' && subject) renderLink(s.index);
    else renderModel();
  }

  function renderMulti(ids: string[]): void {
    const b = (mode: AlignMode, icon: string, label: string) => `<button type="button" class="btn small-btn" data-al="${mode}" title="${label}">${icon} ${label}</button>`;
    el.innerHTML = `
      <h3>${ids.length} blocos selecionados</h3>
      <p class="muted small">${ids.map(esc).join(', ')}</p>
      <h4>${helpTitle('Alinhar', fieldHelp('align'))}</h4>
      <div class="align-grid">
        ${b('left', '⇤', 'À esquerda')}${b('hcenter', '↔', 'Na mesma coluna')}${b('right', '⇥', 'À direita')}
        ${b('top', '⤒', 'Em cima')}${b('vcenter', '↕', 'Na mesma linha')}${b('bottom', '⤓', 'Em baixo')}
        ${ids.length > 2 ? `${b('hdist', '⋯', 'Distribuir na horizontal')}${b('vdist', '⋮', 'Distribuir na vertical')}` : ''}
      </div>
      <div class="row-btns"><button type="button" class="btn danger" id="multi-del">Apagar os ${ids.length} blocos</button></div>
      <p class="muted small">Shift + clique junta ou tira blocos da seleção. ⌘C / ⌘V / ⌘D copiam e duplicam todos (com as ligações entre eles).</p>`;
    el.querySelectorAll<HTMLButtonElement>('[data-al]').forEach((btn) =>
      btn.addEventListener('click', () => commit((mm) => alignObjects(mm, ids, btn.dataset.al as AlignMode))),
    );
    el.querySelector('#multi-del')!.addEventListener('click', () => commit((mm) => ids.forEach((id) => removeObject(mm, id))));
  }

  function renderModel(): void {
    el.innerHTML = `
      <p class="empty-props">${tr('Selecione um bloco ou uma ligação na tela para ver e editar as suas propriedades.', 'Select a block or a connection on the canvas to see and edit its properties.')}</p>
      <p class="muted small">${tr('Para selecionar vários (e alinhar), use Shift + clique, Shift + arrastar na tela ou o botão ⬚ Selecionar. Os dados gerais do modelo estão no separador Modelo.', 'To select several (and align them), use Shift + click, Shift + drag on the canvas or the ⬚ Select button. The general model data are in the Model tab.')}</p>`;
  }

  function renderLink(index: number): void {
    const l = store.model.links[index];
    el.innerHTML = `
      <h3>Ligação</h3>
      <p><strong>${esc(l.from)}</strong> → <strong>${esc(l.to)}</strong></p>
      <label class="field">${helpTitle('Peso', fieldHelp('linkWeight'))}<input id="l-weight" type="number" min="0" step="any" value="${l.weight ?? 1}"></label>
      <p class="muted small">Quando um objeto tem várias saídas, cada entidade escolhe uma ao acaso, com probabilidade proporcional ao peso.</p>
      <div class="travel"></div>
      <button type="button" class="btn danger" id="l-del">Apagar ligação</button>`;
    el.querySelector('.travel')!.append(
      propertyLikeEditor('Tempo de deslocação', fieldHelp('linkTravel'), l.travelTime ?? 0, (v) =>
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
    const values = instanceProps(typeInfo, obj);
    const props = Object.entries(typeInfo.properties).filter(([, d]) => !d.showIf || d.showIf.in.includes(String(values[d.showIf.prop])));
    const isBlock = typeInfo.group === 'fluxo';
    const outs = objectPorts(m, id).outputs;
    const unlinked = outs.filter((p) => !m.links.some((l) => l.from === id && (l.fromPort ?? outs[0]) === p));
    let probs: string[] = [];
    try {
      probs = validateModel(m, BASE_LIBRARY).filter((p) => p.startsWith(`${id}:`) || p.startsWith(`${id} `) || (!!obj.sub && p.startsWith(`${id}_`)));
    } catch {
      /* ignora */
    }
    // tipos do utilizador: a descrição própria, se a tiverem; senão a do bloco de que derivam
    const own = m.objectTypes?.find((t) => t.name === obj.type)?.description;
    const description = own ?? blockHelp(typeInfo.lineage[0], typeInfo.description);
    el.innerHTML = `
      <h3>${typeInfo.icon ? `<span>${esc(typeInfo.icon)}</span> ` : ''}<span>${esc(typeInfo.label ?? 'Objeto')}</span></h3>
      ${description ? `<p class="muted small">${esc(description)}</p>` : ''}
      <label class="field">${helpTitle('Nome', fieldHelp('objName'))}<input id="o-id" value="${esc(obj.id)}"></label>
      ${obj.sub ? `<button type="button" class="btn primary" id="o-open">⤢ ${tr('Abrir o subprocesso', 'Open the subprocess')}</button>` : ''}
      ${probs.map((p) => `<p class="status error small">${esc(p)}</p>`).join('')}
      ${isBlock && unlinked.length ? `<p class="status warn small">Saída por ligar: ${unlinked.map((p) => esc(p === 'out' ? 'saída' : p)).join(', ')}. Puxe do círculo para outro bloco.</p>` : ''}
      <div class="props"></div>
      <details class="type-box" ${isBlock ? '' : 'open'}>
      <summary><span>Tipo:</span> ${typeInfo.lineage.map((n) => `<span>${esc(n)}</span>`).join(' → ')}</summary>
      <div class="type-actions">
        ${isModelType(m, obj.type) ? `<button type="button" class="btn primary" id="o-edit-type">Editar processos do tipo ${esc(obj.type)}</button>` : ''}
        <div class="type-new">
          <input id="o-new-type" placeholder="Nome do novo tipo" value="${esc(suggestTypeName(obj.type))}">
          <button type="button" class="btn" id="o-derive" title="O novo tipo herda tudo e continua a receber as alterações do tipo atual">Derivar</button>
          <button type="button" class="btn" id="o-copy" title="Cópia independente, sem ligação ao tipo atual">Copiar</button>
        </div>
        ${isModelType(m, obj.type) ? '' : '<p class="muted small">Os tipos de base não se editam diretamente: derive um tipo novo para mudar os processos deste objeto.</p>'}
      </div>
      </details>
      <details class="visual-box" ${obj.visual ? 'open' : ''}>
        <summary>Aspeto 3D</summary>
        <label class="field">${helpTitle('Modelo glTF (endereço .glb ou .gltf)', fieldHelp('visualModel'))}
          <input id="v-model" value="${esc(obj.visual?.model ?? '')}" placeholder="vazio = forma de base"></label>
        <div class="param-grid two">
          <label>${helpTitle('Escala', fieldHelp('visualScale'))}<input id="v-scale" value="${obj.visual?.scale ?? 1}" inputmode="decimal"></label>
          <label>${helpTitle('Rotação (°)', fieldHelp('visualRotation'))}<input id="v-rot" value="${obj.visual?.rotation ?? 0}" inputmode="decimal"></label>
        </div>
        <p class="muted small">Também pode ajustar na vista 3D com as pegas. Modelos livres:
          <a href="https://kenney.nl/assets?q=3d" target="_blank" rel="noopener">Kenney</a>,
          <a href="https://quaternius.com" target="_blank" rel="noopener">Quaternius</a>,
          <a href="https://poly.pizza" target="_blank" rel="noopener">Poly Pizza</a>.</p>
      </details>
      ${isSubBoundary(obj.type) ? '' : '<button type="button" class="btn danger" id="o-del">Apagar objeto</button>'}`;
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
    el.querySelector('#o-del')?.addEventListener('click', () => commit((mm) => removeObject(mm, id)));
    el.querySelector('#o-open')?.addEventListener('click', () => store.enterScope(id));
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
    for (const [name, def] of props) box.append(propertyEditor(id, name, def, obj.properties?.[name], values, typeInfo.lineage));
  }

  function suggestTypeName(base: string): string {
    const taken = new Set([...(store.model.objectTypes ?? []).map((t) => t.name), 'Source', 'Server', 'Sink']);
    for (let i = 1; ; i++) if (!taken.has(`Meu${base}${i}`)) return `Meu${base}${i}`;
  }

  function propertyEditor(id: string, name: string, def: PropertyDef, raw: PropValue | undefined, values: Record<string, PropValue>, lineage: string[]): HTMLElement {
    const m = store.model;
    const row = document.createElement('div');
    row.className = 'prop';
    const overridden = raw !== undefined;
    const label = def.label ?? PROP_LABELS[name] ?? name;
    row.innerHTML = `
      <div class="prop-head">
        ${helpTitle(label, propHelp(lineage, name, def))}
        ${overridden ? '<button type="button" class="link-btn" data-reset title="Voltar ao valor por omissão">repor</button>' : ''}
      </div>`;
    row.querySelector('[data-reset]')?.addEventListener('click', () => commit((mm) => setProperty(mm, id, name, undefined)));
    const setAny = (v: PropValue | undefined) => commit((mm) => setProperty(mm, id, name, v));
    const fail = (msg: string) => onMessage(`${label}: ${msg}`, true);
    const pv = raw === undefined ? def.default : raw;

    switch (def.kind) {
      case 'choice': {
        const sel = document.createElement('select');
        sel.innerHTML = (def.choices ?? []).map((c) => `<option value="${esc(c.value)}">${esc(c.label)}</option>`).join('');
        sel.value = String(pv);
        sel.addEventListener('change', () => setAny(sel.value));
        row.append(sel);
        return row;
      }
      case 'text': {
        const pick = NAME_PROPS[name];
        if (pick) {
          row.append(namePicker(m, String(pv ?? ''), pick, (v) => setAny(v), fail));
          return row;
        }
        const inp = document.createElement('input');
        inp.value = String(pv ?? '');
        inp.addEventListener('change', () => setAny(inp.value.trim()));
        row.append(inp);
        return row;
      }
      case 'resource': {
        const sel = document.createElement('select');
        const names = Object.keys(m.resources ?? {});
        sel.innerHTML =
          names.map((r) => `<option value="${esc(r)}">${esc(r)} (capacidade ${esc(formatExpression(m.resources![r].capacity))})</option>`).join('') +
          (names.includes(String(pv)) || !pv ? '' : `<option value="${esc(String(pv))}">${esc(String(pv))} (não existe)</option>`) +
          `<option value="__new">+ Novo recurso…</option>`;
        sel.value = String(pv ?? '');
        sel.addEventListener('change', () => {
          if (sel.value !== '__new') return setAny(sel.value);
          commit((mm) => {
            const n = uniqueDataName(mm, nameBase('Recurso'));
            const err = addData(mm, 'resources', n, 1);
            if (err) return err;
            setProperty(mm, id, name, n);
          });
        });
        row.append(sel);
        return row;
      }
      case 'expression': {
        row.append(exprInput(m, pv as ValueExpr, (v) => setAny(v), fail, { placeholder: def.default === null ? 'sem limite' : undefined, title: def.description }));
        return row;
      }
      case 'branches': {
        const list = (Array.isArray(pv) ? pv : []) as Branch[];
        const byCond = values.Modo === 'Condicao';
        const box = document.createElement('div');
        box.className = 'rows';
        list.forEach((b, i) => {
          const r = document.createElement('div');
          r.className = 'row-item';
          const n = document.createElement('input');
          n.className = 'row-name';
          n.value = b.name;
          n.title = 'Nome do ramo (é o nome da saída)';
          n.addEventListener('change', () => {
            const nn = n.value.trim();
            if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(nn)) return fail('nome de ramo inválido.');
            if (nn === 'Senao' || list.some((x, j) => j !== i && x.name === nn)) return fail(`já existe o ramo ${nn}.`);
            setAny(list.map((x, j) => (j === i ? { ...x, name: nn } : x)));
          });
          const del = document.createElement('button');
          del.type = 'button';
          del.className = 'icon-btn small';
          del.textContent = '✕';
          del.title = 'Apagar ramo';
          del.addEventListener('click', () => setAny(list.filter((_, j) => j !== i)));
          r.append(n, exprInput(m, b.value, (v) => setAny(list.map((x, j) => (j === i ? { ...x, value: v } : x))), fail, {
            placeholder: byCond ? 'condição' : 'probabilidade',
            title: byCond ? 'Condição, ex.: NEF(Fila_X) >= 5' : 'Probabilidade de seguir este ramo (0 a 1)',
          }), del);
          box.append(r);
        });
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'link-btn';
        add.textContent = '+ ramo';
        add.addEventListener('click', () => {
          let k = list.length + 1;
          while (list.some((x) => x.name === `${nameBase('Ramo')}${k}`)) k++;
          setAny([...list, { name: `${nameBase('Ramo')}${k}`, value: byCond ? 0 : 0.5 }]);
        });
        const note = document.createElement('p');
        note.className = 'muted small';
        note.textContent = byCond
          ? 'Segue o primeiro ramo cuja condição é verdadeira; se nenhuma for, sai por Senão.'
          : 'Cada ramo tem a sua probabilidade; o que falta para 1 sai por Senão.';
        row.append(box, add, note);
        return row;
      }
      case 'assignments': {
        const list = (Array.isArray(pv) ? pv : []) as Assignment[];
        const box = document.createElement('div');
        box.className = 'rows';
        /** Muda a atribuição i; com declareVar, cria também a variável global (valor inicial 0). */
        const update = (i: number, patch: Partial<Assignment>, declareVar?: string) =>
          commit((mm) => {
            if (declareVar && !(declareVar in (mm.variables ?? {}))) mm.variables = { ...(mm.variables ?? {}), [declareVar]: 0 };
            return setProperty(mm, id, name, list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
          });
        list.forEach((a, i) => {
          const kind = assignmentKind(a, m.variables);
          const r = document.createElement('div');
          r.className = 'row-item assign-item';
          const kindSel = document.createElement('select');
          kindSel.className = 'assign-kind';
          kindSel.title = tr('Tipo de atribuição', 'Assignment type');
          kindSel.innerHTML = `<option value="attribute">${esc(tr('Atributo', 'Attribute'))}</option><option value="variable">${esc(tr('Variável', 'Variable'))}</option>`;
          kindSel.value = kind;
          const eq = document.createElement('span');
          eq.className = 'assign-eq';
          eq.textContent = '=';
          const del = document.createElement('button');
          del.type = 'button';
          del.className = 'icon-btn small';
          del.textContent = '✕';
          del.title = tr('Apagar atribuição', 'Delete assignment');
          del.addEventListener('click', () => setAny(list.filter((_, j) => j !== i)));
          const value =
            kind === 'attribute' && a.target === PICTURE_ATTRIBUTE
              ? pictureInput(m, a.value, (v) => update(i, { value: v }), fail)
              : exprInput(m, a.value, (v) => update(i, { value: v }), fail);
          value.classList.add('assign-value');
          const target = targetSelect(m, kind, a.target, (nn, isNew) => update(i, { kind, target: nn }, kind === 'variable' && isNew ? nn : undefined), fail);
          target.classList.add('assign-target');
          kindSel.addEventListener('change', () => {
            const k = kindSel.value as AssignmentKind;
            if (k === 'attribute') return update(i, { kind: k, target: PICTURE_ATTRIBUTE, value: DEFAULT_PICTURE });
            const vars = Object.keys(m.variables ?? {}).sort();
            if (vars.length) return update(i, { kind: k, target: vars[0] });
            // ainda não há variáveis: pede logo o nome da nova
            const fresh = targetSelect(m, k, '', (nn) => update(i, { kind: k, target: nn }, nn), fail, () => {
              kindSel.value = kind;
              fresh.replaceWith(target);
            });
            fresh.classList.add('assign-target');
            target.replaceWith(fresh);
          });
          r.append(kindSel, target, del, eq, value);
          box.append(r);
        });
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'link-btn';
        add.textContent = '+ atribuição';
        add.addEventListener('click', () => setAny([...list, { kind: 'attribute', target: PICTURE_ATTRIBUTE, value: DEFAULT_PICTURE }]));
        const note = document.createElement('p');
        note.className = 'muted small';
        note.textContent = tr(
          'Escolha primeiro o tipo. Atributo: característica de cada entidade (a Figura, a cor na animação, existe sempre). Variável: valor global do modelo, igual para todas as entidades.',
          'Choose the type first. Attribute: a characteristic of each entity (Figura, the colour in the animation, always exists). Variable: a global value of the model, the same for every entity.',
        );
        row.append(box, add, note);
        return row;
      }
    }

    const current = pv as ValueExpr;
    const set = (v: ValueExpr | undefined) => setAny(v);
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
          lab.innerHTML = helpTitle(FIELD_LABELS[f], fieldHelp(f as FieldHelpKey));
          const isList = f === 'values' || f === 'probs';
          if (isList) {
            const inp = document.createElement('input');
            inp.value = ((obj[f] as ValueExpr[]) ?? []).map(formatScalar).join('; ');
            inp.addEventListener('change', () => {
              const parts = inp.value.split(';').map((p) => parseScalar(p, m));
              const bad = parts.find((p) => p instanceof Error);
              if (bad) return onMessage((bad as Error).message, true);
              set({ ...(obj as object), [f]: parts as ValueExpr[] } as unknown as ValueExpr);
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
    row.innerHTML = `<div class="prop-head">${helpTitle(title, description)}</div>`;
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
        lab.innerHTML = helpTitle(FIELD_LABELS[f], fieldHelp(f as FieldHelpKey));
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

/** Propriedades de texto que guardam o nome de um atributo (e, no Desde, também de uma variável). */
const NAME_PROPS: Record<string, { variables: boolean }> = {
  Atributo: { variables: false },
  AtributoFila: { variables: false },
  Desde: { variables: true },
};

/** Atributos que o modelo conhece: Figura, createTime, entityType, declarados e criados pelos Atribuir. */
export function modelAttributes(m: Model): string[] {
  const known = knownNames(m);
  const params = new Set(Object.keys(m.parameters ?? {}));
  const vars = m.variables ?? {};
  return [...new Set([...Object.keys(m.attributes ?? {}), ...known.values])]
    .filter((n) => n !== PICTURE_ATTRIBUTE && !RESERVED_ATTRIBUTES.includes(n) && !params.has(n) && !(n in vars))
    .sort((a, b) => a.localeCompare(b));
}

/**
 * Lista para escolher um atributo (ou variável) já existente, com "Outro nome…" para escrever um novo.
 */
export function namePicker(
  m: Model,
  current: string,
  opts: { variables: boolean },
  onSet: (name: string) => void,
  fail: (msg: string) => void,
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'name-pick';
  const attrs = [PICTURE_ATTRIBUTE, ...modelAttributes(m), ...RESERVED_ATTRIBUTES];
  const vars = opts.variables ? Object.keys(m.variables ?? {}).sort((a, b) => a.localeCompare(b)) : [];
  const OTHER = ' +other';
  const sel = document.createElement('select');
  sel.dataset.notr = '';
  const opt = (v: string, label = v) => `<option value="${esc(v)}">${esc(label)}</option>`;
  const attrLabel = (n: string) =>
    n === PICTURE_ATTRIBUTE ? tr('Figura', 'Figura (Picture)') : n === 'createTime' ? tr('createTime (instante de criação)', 'createTime (creation time)') : n === 'entityType' ? tr('entityType (tipo de entidade)', 'entityType (entity type)') : n;
  const known = [...attrs, ...vars];
  sel.innerHTML =
    (current ? '' : opt('', tr('— escolha —', '— choose —'))) +
    (current && !known.includes(current) ? opt(current, `${current} (${tr('não existe', 'does not exist')})`) : '') +
    `<optgroup label="${esc(tr('Atributos da entidade', 'Entity attributes'))}">${attrs.map((n) => opt(n, attrLabel(n))).join('')}</optgroup>` +
    (vars.length ? `<optgroup label="${esc(tr('Variáveis globais', 'Global variables'))}">${vars.map((n) => opt(n)).join('')}</optgroup>` : '') +
    opt(OTHER, tr('Outro nome…', 'Other name…'));
  sel.value = current;
  sel.title = opts.variables ? tr('Atributo ou variável', 'Attribute or variable') : tr('Atributo da entidade', 'Entity attribute');
  sel.addEventListener('change', () => {
    if (sel.value !== OTHER) return onSet(sel.value);
    const inp = document.createElement('input');
    inp.placeholder = tr('nome', 'name');
    inp.enterKeyHint = 'done';
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      const nn = inp.value.trim();
      if (ok && nn) {
        if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(nn)) return fail(tr('nome inválido.', 'invalid name.'));
        done = true;
        return onSet(nn);
      }
      done = true;
      sel.value = current;
      inp.replaceWith(sel);
    };
    inp.addEventListener('change', () => finish(true));
    inp.addEventListener('blur', () => finish(!!inp.value.trim()));
    inp.addEventListener('keydown', (e) => e.key === 'Escape' && finish(false));
    sel.replaceWith(inp);
    inp.focus();
  });
  wrap.append(sel);
  return wrap;
}

/**
 * Nome do alvo de uma atribuição. Atributo: Figura (sempre), atributos conhecidos ou um novo.
 * Variável: variáveis globais do modelo ou uma nova. Com current vazio abre logo a caixa do nome novo.
 */
function targetSelect(
  m: Model,
  kind: AssignmentKind,
  current: string,
  onSet: (name: string, isNew: boolean) => void,
  fail: (msg: string) => void,
  onCancel?: () => void,
): HTMLElement {
  const vars = Object.keys(m.variables ?? {}).sort();
  const wrap = document.createElement('div');
  wrap.className = 'target-pick';
  let names: string[];
  if (kind === 'variable') names = vars;
  else {
    names = [PICTURE_ATTRIBUTE, ...modelAttributes(m)];
  }
  if (current && !names.includes(current)) names.push(current);
  const NEW = ' +new';
  const sel = document.createElement('select');
  sel.className = 'row-name';
  sel.title = kind === 'variable' ? tr('Variável global', 'Global variable') : tr('Atributo da entidade', 'Entity attribute');
  const opt = (v: string, label = v) => `<option value="${esc(v)}">${esc(label)}</option>`;
  sel.innerHTML =
    names.map((n) => opt(n, n === PICTURE_ATTRIBUTE && kind === 'attribute' ? tr('Figura', 'Figura (Picture)') : n)).join('') +
    opt(NEW, kind === 'variable' ? tr('Nova variável…', 'New variable…') : tr('Novo atributo…', 'New attribute…'));
  sel.value = current;
  const askName = () => {
    const inp = document.createElement('input');
    inp.className = 'row-name';
    inp.placeholder = kind === 'variable' ? tr('nome da variável', 'variable name') : tr('nome do atributo', 'attribute name');
    inp.enterKeyHint = 'done';
    let done = false;
    const finish = (commit: boolean) => {
      if (done) return;
      const nn = inp.value.trim();
      if (commit && nn) {
        if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(nn)) return fail(tr('nome inválido.', 'invalid name.'));
        if (kind === 'attribute' && nn in (m.variables ?? {}))
          return fail(tr(`"${nn}" já é uma variável global; o atributo tem de ter outro nome.`, `"${nn}" is already a global variable; the attribute needs another name.`));
        if (kind === 'attribute' && RESERVED_ATTRIBUTES.includes(nn)) return fail(tr(`${nn} é do sistema.`, `${nn} is a system name.`));
        if (kind === 'variable' && (nn === PICTURE_ATTRIBUTE || nn in (m.parameters ?? {})))
          return fail(tr(`"${nn}" já é usado por um atributo ou parâmetro.`, `"${nn}" is already used by an attribute or parameter.`));
        done = true;
        onSet(nn, !names.includes(nn));
        return;
      }
      done = true;
      if (onCancel) return onCancel();
      sel.value = current;
      inp.replaceWith(sel);
    };
    inp.addEventListener('change', () => finish(true));
    inp.addEventListener('blur', () => finish(!!inp.value.trim()));
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') finish(false);
    });
    wrap.replaceChildren(inp);
    inp.focus();
  };
  sel.addEventListener('change', () => (sel.value === NEW ? askName() : onSet(sel.value, false)));
  wrap.append(sel);
  if (!current) queueMicrotask(askName);
  return wrap;
}

/** Valor da Figura: uma das cores da lista ou uma expressão (variável, atributo, contas…). */
function pictureInput(m: Model, value: ValueExpr, onSet: (v: ValueExpr) => void, fail: (msg: string) => void): HTMLElement {
  const EXPR = 'expr';
  const wrap = document.createElement('div');
  wrap.className = 'picture-pick';
  const swatch = document.createElement('span');
  swatch.className = 'pic-swatch';
  const sel = document.createElement('select');
  sel.title = tr('Figura da entidade', 'Entity picture');
  sel.innerHTML =
    ENTITY_PICTURES.map((p) => `<option value="${p.id}">${p.id} · ${esc(tr(p.name, p.nameEn))}</option>`).join('') +
    `<option value="${EXPR}">${esc(tr('Expressão…', 'Expression…'))}</option>`;
  const fixed = typeof value === 'number' && ENTITY_PICTURES.some((p) => p.id === value);
  sel.value = fixed ? String(value) : EXPR;
  const pic = fixed ? ENTITY_PICTURES.find((p) => p.id === value)! : null;
  if (pic) {
    swatch.style.background = pic.color;
    swatch.title = tr(pic.name, pic.nameEn);
  }
  wrap.append(swatch, sel);
  const showExpr = (v: ValueExpr) => {
    if (wrap.querySelector('.expr-input')) return;
    wrap.classList.add('with-expr');
    swatch.style.background = 'conic-gradient(' + ENTITY_PICTURES.map((p) => p.color).join(', ') + ')';
    swatch.title = tr('Depende da expressão', 'Depends on the expression');
    const ex = exprInput(m, v, onSet, fail, {
      placeholder: tr('ex.: Cor ou 1 + n % 8', 'e.g.: Colour or 1 + n % 8'),
      title: tr(
        'Número da figura (1 a 8). Pode ser uma variável, um atributo ou uma expressão; valores fora de 1 a 8 dão a volta (9 = 1).',
        'Picture number (1 to 8). It can be a variable, an attribute or an expression; values outside 1 to 8 wrap around (9 = 1).',
      ),
    });
    wrap.append(ex);
    return ex;
  };
  if (!fixed) showExpr(value);
  sel.addEventListener('change', () => {
    // "Expressão…" só abre a caixa; o valor muda quando se escrever a expressão
    if (sel.value === EXPR) showExpr('')?.querySelector('input')?.focus();
    else onSet(Number(sel.value));
  });
  return wrap;
}
