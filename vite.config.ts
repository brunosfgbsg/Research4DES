import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as {
  version: string;
};
const buildTime = new Date().toISOString();

/**
 * Escreve dist/version.json em cada build. A app publicada lê este ficheiro
 * para saber se existe uma versão mais recente do que a que está aberta.
 */
function versionFile(): Plugin {
  return {
    name: 'r4des-version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ version: pkg.version, buildTime }, null, 2) + '\n',
      });
    },
  };
}

export default defineConfig({
  // Caminhos relativos: funciona em https://<user>.github.io/Research4DES/ e localmente.
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_TIME__: JSON.stringify(buildTime),
  },
  plugins: [versionFile()],
  test: {
    include: ['tests/**/*.test.ts'],
    // As validações contra a teoria simulam muito; nos servidores do GitHub passam dos 5 s de origem.
    testTimeout: 30_000,
  },
});
