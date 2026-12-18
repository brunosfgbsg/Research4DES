/** Escapa texto para inserir em HTML. */
export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

import { locale } from '../app/i18n';

export const fmtNum = (x: number, d = 3) =>
  Number.isFinite(x) ? x.toLocaleString(locale(), { maximumFractionDigits: d, minimumFractionDigits: d }) : '–';

/** Descarrega texto como ficheiro. */
export function download(filename: string, text: string, type = 'application/json'): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
