import { APP_VERSION, compareVersions } from './version';

export interface RemoteVersion {
  version: string;
  buildTime?: string;
}

export type UpdateResult =
  | { status: 'up-to-date'; current: string; latest: RemoteVersion }
  | { status: 'available'; current: string; latest: RemoteVersion }
  | { status: 'error'; current: string; message: string };

/** Endereço do version.json publicado ao lado da app. */
export const VERSION_URL = './version.json';

/**
 * Pergunta ao servidor qual é a versão publicada e compara com a que está aberta.
 * Usa cache: 'no-store' e um parâmetro de tempo para não ler uma cópia antiga.
 */
export async function checkForUpdates(
  fetchImpl: typeof fetch = fetch,
  current: string = APP_VERSION,
): Promise<UpdateResult> {
  try {
    const res = await fetchImpl(`${VERSION_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) {
      return { status: 'error', current, message: `O servidor respondeu ${res.status}.` };
    }
    const latest = (await res.json()) as RemoteVersion;
    if (typeof latest?.version !== 'string') {
      return { status: 'error', current, message: 'O ficheiro de versão não é válido.' };
    }
    return compareVersions(latest.version, current) > 0
      ? { status: 'available', current, latest }
      : { status: 'up-to-date', current, latest };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { status: 'error', current, message: `Sem ligação ao servidor (${message}).` };
  }
}

/**
 * Carrega a versão nova. O parâmetro na query obriga o browser a pedir de novo o
 * index.html, que por sua vez aponta para os ficheiros novos (com hash no nome).
 */
export function applyUpdate(version: string): void {
  const url = new URL(window.location.href);
  url.searchParams.set('v', version);
  window.location.replace(url.toString());
}
