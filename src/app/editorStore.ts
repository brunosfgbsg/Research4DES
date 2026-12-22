/**
 * Estado do editor: modelo atual, seleção, desfazer/refazer e gravação automática.
 */
import { BANK_MODEL, type Model } from '../engine';
import { moveParameterLimits, parseModel } from './modelOps';

export type Selection = { kind: 'object'; id: string } | { kind: 'objects'; ids: string[] } | { kind: 'link'; index: number } | null;

/** Blocos selecionados (um ou vários). */
export function selectedIds(sel: Selection): string[] {
  return sel?.kind === 'object' ? [sel.id] : sel?.kind === 'objects' ? sel.ids : [];
}

type Listener = () => void;

const AUTOSAVE_KEY = 'r4des.model';
const MAX_UNDO = 100;

export class EditorStore {
  private root!: Model;
  /** Subprocessos abertos (do mais alto para o mais fundo). Vazio = fluxo principal. */
  scopePath: string[] = [];
  private scopeCache: { sub: object; proxy: Model } | null = null;

  /**
   * Modelo em edição: o modelo completo ou, dentro de um subprocesso, uma vista dele cujos objetos
   * e ligações são os do subprocesso (tudo o resto é o do modelo completo).
   */
  get model(): Model {
    if (!this.scopePath.length) return this.root;
    let objs = this.root.objects;
    let sub: NonNullable<Model['objects'][number]['sub']> | undefined;
    for (const id of this.scopePath) {
      sub = objs.find((o) => o.id === id)?.sub;
      if (!sub) {
        this.scopePath = [];
        return this.root;
      }
      objs = sub.objects;
    }
    const target = sub!;
    if (this.scopeCache?.sub !== target) {
      const proxy = new Proxy(this.root, {
        get: (t, p) => (p === 'objects' ? target.objects : p === 'links' ? target.links : Reflect.get(t, p)),
        set: (t, p, v) => {
          if (p === 'objects') target.objects = v as typeof target.objects;
          else if (p === 'links') target.links = v as typeof target.links;
          else Reflect.set(t, p, v);
          return true;
        },
      });
      this.scopeCache = { sub: target, proxy };
    }
    return this.scopeCache.proxy;
  }
  set model(m: Model) {
    this.root = m;
    this.scopeCache = null;
  }

  /** Modelo completo, mesmo dentro de um subprocesso. */
  get fullModel(): Model {
    return this.root;
  }

  enterScope(id: string): void {
    this.scopePath = [...this.scopePath, id];
    this.selection = null;
    this.changed();
  }
  exitScope(levels = 1): void {
    this.scopePath = this.scopePath.slice(0, Math.max(0, this.scopePath.length - levels));
    this.selection = null;
    this.changed();
  }
  selection: Selection = null;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private listeners = new Set<Listener>();
  private storage: Pick<Storage, 'getItem' | 'setItem'> | null;

  constructor(storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null) {
    this.storage = storage;
    this.model = this.restore() ?? clone(BANK_MODEL);
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Avisa quem desenha e grava. Usar depois de alterar o modelo. */
  changed(): void {
    this.save();
    this.listeners.forEach((fn) => fn());
  }

  /** Guarda o estado atual para desfazer. Chamar antes de alterar o modelo. */
  checkpoint(): void {
    this.undoStack.push(JSON.stringify(this.root));
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
  }

  /** Alteração completa: checkpoint, alteração, aviso. Devolve a mensagem de erro, se houver. */
  edit(fn: (m: Model) => string | null | void): string | null {
    const before = JSON.stringify(this.root);
    const err = fn(this.model) ?? null;
    if (err) {
      this.model = JSON.parse(before) as Model;
      return err;
    }
    if (JSON.stringify(this.root) !== before) {
      this.undoStack.push(before);
      if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
      this.redoStack = [];
    }
    this.fixSelection();
    this.changed();
    return null;
  }

  /** Último bloco acrescentado (para a ligação automática). */
  lastAdded: string | null = null;

  private emptyTaps = new Set<() => void>();
  /** Avisa quando se toca numa zona vazia que não tinha nada selecionado. */
  onEmptyTap(fn: () => void): void {
    this.emptyTaps.add(fn);
  }

  select(sel: Selection): void {
    if (sel === null && this.selection === null) this.emptyTaps.forEach((fn) => fn());
    if (sel?.kind === 'objects' && sel.ids.length < 2) sel = sel.ids.length ? { kind: 'object', id: sel.ids[0] } : null;
    this.selection = sel;
    this.listeners.forEach((fn) => fn());
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(JSON.stringify(this.root));
    this.model = JSON.parse(prev) as Model;
    this.fixSelection();
    this.changed();
  }

  redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(JSON.stringify(this.root));
    this.model = JSON.parse(next) as Model;
    this.fixSelection();
    this.changed();
  }

  /** Substitui o modelo (novo, aberto de ficheiro, exemplo). Pode ser desfeito. */
  load(model: Model): void {
    this.checkpoint();
    this.model = moveParameterLimits(clone(model));
    this.scopePath = [];
    this.selection = null;
    this.changed();
  }

  private fixSelection(): void {
    const s = this.selection;
    if (s?.kind === 'object' && !this.model.objects.some((o) => o.id === s.id)) this.selection = null;
    if (s?.kind === 'link' && !this.model.links[s.index]) this.selection = null;
    if (s?.kind === 'objects') {
      const ids = s.ids.filter((id) => this.model.objects.some((o) => o.id === id));
      this.selection = ids.length > 1 ? { kind: 'objects', ids } : ids.length ? { kind: 'object', id: ids[0] } : null;
    }
  }

  private save(): void {
    try {
      this.storage?.setItem(AUTOSAVE_KEY, JSON.stringify(this.root));
    } catch {
      /* armazenamento cheio ou bloqueado: ignora */
    }
  }

  private restore(): Model | null {
    try {
      const raw = this.storage?.getItem(AUTOSAVE_KEY);
      return raw ? parseModel(raw) : null;
    } catch {
      return null;
    }
  }
}

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}
