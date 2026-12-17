/**
 * Parâmetros do modelo: valores que vêm de fora e que as experiências (e mais tarde a
 * geração de cenários) fazem variar entre os limites mínimo e máximo.
 */
import type { EditorStore } from '../../app/editorStore';
import { parameterUsage, removeParameter, renameParameter, setParameter, uniqueParamName } from '../../app/modelOps';
import type { ParameterDef } from '../../engine';
import { esc } from '../util';

export function createParametersPanel(store: EditorStore, onMessage: (msg: string, isError?: boolean) => void): HTMLElement {
  const el = document.createElement('div');
  el.className = 'params-panel';
  let lastKey = '';

  function render(): void {
    const params = store.model.parameters ?? {};
    const key = JSON.stringify([params, store.model.objects.map((o) => o.properties)]);
    if (key === lastKey) return;
    lastKey = key;
    const entries = Object.entries(params);
    el.innerHTML = `
      <h3>Parâmetros</h3>
      <p class="muted small">Escreva o nome de um parâmetro numa propriedade de um objeto para a ligar a ele.
        O mínimo e o máximo servem para a geração automática de cenários.</p>
      <div class="param-list">
        ${entries.length === 0 ? '<p class="muted small">Ainda não há parâmetros.</p>' : ''}
        ${entries.map(([name, p]) => card(name, p, parameterUsage(store.model, name))).join('')}
      </div>
      <button type="button" class="btn" id="p-add">Acrescentar parâmetro</button>`;

    el.querySelector('#p-add')!.addEventListener('click', () => {
      store.edit((m) => setParameter(m, uniqueParamName(m), { default: 1 }));
    });

    el.querySelectorAll<HTMLElement>('.param-card').forEach((c) => {
      const name = c.dataset.name!;
      const get = (f: string) => c.querySelector<HTMLInputElement>(`[data-f="${f}"]`)!;
      c.querySelectorAll('input').forEach((inp) =>
        inp.addEventListener('change', () => {
          const newName = get('name').value.trim();
          const num = (f: string) => (get(f).value.trim() === '' ? undefined : Number(get(f).value.replace(',', '.')));
          const def: ParameterDef = {
            default: num('default') ?? 0,
            min: num('min'),
            max: num('max'),
            integer: get('integer').checked || undefined,
            description: get('description').value.trim() || undefined,
          };
          const err = store.edit((m) => {
            if ([def.default, def.min, def.max].some((v) => v !== undefined && !Number.isFinite(v))) return 'Os valores têm de ser números.';
            if (def.min !== undefined && def.max !== undefined && def.min > def.max) return 'O mínimo não pode ser maior do que o máximo.';
            const e = renameParameter(m, name, newName);
            if (e) return e;
            setParameter(m, newName, JSON.parse(JSON.stringify(def)) as ParameterDef);
          });
          if (err) {
            onMessage(err, true);
            lastKey = '';
            render();
          }
        }),
      );
      c.querySelector('[data-del]')!.addEventListener('click', () => store.edit((m) => removeParameter(m, name)));
    });
  }

  function card(name: string, p: ParameterDef, usedBy: string[]): string {
    const v = (x: number | undefined) => (x === undefined ? '' : String(x));
    return `<div class="param-card" data-name="${esc(name)}">
      <div class="param-row">
        <input data-f="name" value="${esc(name)}" aria-label="Nome" class="param-name">
        <button type="button" class="icon-btn small" data-del title="Apagar parâmetro">✕</button>
      </div>
      <div class="param-grid">
        <label><span>Valor</span><input data-f="default" value="${v(p.default)}" inputmode="decimal"></label>
        <label><span>Mínimo</span><input data-f="min" value="${v(p.min)}" inputmode="decimal"></label>
        <label><span>Máximo</span><input data-f="max" value="${v(p.max)}" inputmode="decimal"></label>
      </div>
      <label class="check small"><input type="checkbox" data-f="integer" ${p.integer ? 'checked' : ''}> só valores inteiros</label>
      <input data-f="description" value="${esc(p.description ?? '')}" placeholder="Descrição" class="param-desc">
      <p class="muted small">${usedBy.length ? `Usado em: ${usedBy.map(esc).join(', ')}` : 'Não está a ser usado.'}</p>
    </div>`;
  }

  store.subscribe(render);
  render();
  return el;
}
