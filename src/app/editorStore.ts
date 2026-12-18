/**
 * Estado do editor: modelo atual, seleção, desfazer/refazer e gravação automática.
 */
import { BANK_MODEL, type Model } from '../engine';
import { parseModel } from './modelOps';

export type Selection = { kind: 'object'; id: string } | { kind: 'objects'; ids: string[] } | { kind: 'link'; index: number } | null;

/** Blocos selecionados (um ou vários). */
export function selectedIds(sel: Selection): string[] {
  return sel?.kind === 'object' ? [sel.id] : sel?.kind === 'objects' ? sel.ids : [];
}

type Listener = () => void;

const AUTOSAVE_KEY = 'r4des.model';
const MAX_UNDO = 100;

export class EditorStore {
  model: Model;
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
    this.undoStack.push(JSON.stringify(this.model));
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
  }

  /** Alteração completa: checkpoint, alteração, aviso. Devolve a mensagem de erro, se houver. */
  edit(fn: (m: Model) => string | null | void): string | null {
    const before = JSON.stringify(this.model);
    const err = fn(this.model) ?? null;
    if (err) {
      this.model = JSON.parse(before) as Model;
      return err;
    }
    if (JSON.stringify(this.model) !== before) {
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

  select(sel: Selection): void {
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
    this.redoStack.push(JSON.stringify(this.model));
    this.model = JSON.parse(prev) as Model;
    this.fixSelection();
    this.changed();
  }

  redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(JSON.stringify(this.model));
    this.model = JSON.parse(next) as Model;
    this.fixSelection();
    this.changed();
  }

  /** Substitui o modelo (novo, aberto de ficheiro, exemplo). Pode ser desfeito. */
  load(model: Model): void {
    this.checkpoint();
    this.model = clone(model);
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
      this.storage?.setItem(AUTOSAVE_KEY, JSON.stringify(this.model));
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
