declare const __APP_VERSION__: string;
declare const __BUILD_TIME__: string;

/** Versão da app que está aberta (vem do package.json no momento do build). */
export const APP_VERSION: string = __APP_VERSION__;
/** Data e hora do build, em ISO 8601. */
export const BUILD_TIME: string = __BUILD_TIME__;

/**
 * Compara duas versões no formato MAJOR.MINOR.PATCH (aceita prefixo "v").
 * Devolve um número negativo se a < b, 0 se iguais, positivo se a > b.
 */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split(/[.-]/)
      .slice(0, 3)
      .map((p) => Number.parseInt(p, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}
