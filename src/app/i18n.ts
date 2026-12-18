/**
 * Idioma da interface (Português ou Inglês). Escolhe-se nas Definições; ao mudar, a app recarrega.
 * Uso: tr('texto em português', 'English text').
 */
export type Lang = 'pt' | 'en';

function readLang(): Lang {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('r4des.settings') : null;
    const l = raw ? (JSON.parse(raw) as { language?: string }).language : undefined;
    return l === 'en' ? 'en' : 'pt';
  } catch {
    return 'pt';
  }
}

let current: Lang = readLang();

export const getLang = (): Lang => current;
/** Só para testes. */
export const setLang = (l: Lang): void => void (current = l);
export const tr = (pt: string, en: string): string => (current === 'en' ? en : pt);
export const locale = (): string => (current === 'en' ? 'en-GB' : 'pt-PT');
