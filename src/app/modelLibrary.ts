/** Biblioteca de modelos guardados no dispositivo e o ficheiro para levar para o iCloud. */
import type { Model } from '../engine';
import { parseModel } from './modelOps';

export type SavedModels = Record<string, { savedAt: string; model: Model }>;
export const LIBRARY_FILE = 'Research4DES - modelos.json';

/** Ficheiro com todos os modelos guardados. */
export function libraryToFile(lib: SavedModels): string {
  return JSON.stringify({ format: 'research4des-models', exportedAt: new Date().toISOString(), models: lib }, null, 2);
}

/** Lê o ficheiro de modelos; aceita também um modelo isolado (.r4des.json). */
export function libraryFromFile(text: string): SavedModels {
  const data = JSON.parse(text) as { format?: string; models?: SavedModels };
  if (data.format === 'research4des-models' && data.models) {
    const out: SavedModels = {};
    for (const [name, e] of Object.entries(data.models)) out[name] = { savedAt: String(e.savedAt), model: parseModel(JSON.stringify(e.model)) };
    return out;
  }
  const m = parseModel(text);
  return { [m.name]: { savedAt: new Date(0).toISOString(), model: m } };
}

/** Junta duas bibliotecas sem apagar nada: de cada nome fica a versão mais recente. Devolve também quantos mudaram. */
export function mergeLibraries(mine: SavedModels, other: SavedModels): { merged: SavedModels; added: number; updated: number } {
  const merged: SavedModels = { ...mine };
  let added = 0;
  let updated = 0;
  for (const [name, e] of Object.entries(other)) {
    const cur = merged[name];
    if (!cur) {
      merged[name] = e;
      added++;
    } else if (e.savedAt > cur.savedAt) {
      merged[name] = e;
      updated++;
    }
  }
  return { merged, added, updated };
}
