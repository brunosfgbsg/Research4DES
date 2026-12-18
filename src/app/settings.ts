export type Theme = 'system' | 'light' | 'dark';

export interface Settings {
  theme: Theme;
  /** Verificar atualizações automaticamente ao abrir a app. */
  checkUpdatesOnStart: boolean;
  /** Ligar automaticamente cada bloco novo à saída livre do bloco selecionado ou do último acrescentado. */
  autoLink: boolean;
  /** Realçar na tela os blocos por onde passam as entidades em Verificar fluxo. */
  highlightCheck: boolean;
  /** Idioma da interface. */
  language: 'pt' | 'en';
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  checkUpdatesOnStart: true,
  autoLink: true,
  highlightCheck: true,
  language: 'pt',
};

const STORAGE_KEY = 'r4des.settings';

export function loadSettings(storage: Pick<Storage, 'getItem'> = localStorage): Settings {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(
  settings: Settings,
  storage: Pick<Storage, 'setItem'> = localStorage,
): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  if (theme === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
}
