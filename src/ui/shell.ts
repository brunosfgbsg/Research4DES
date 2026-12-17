import type { Settings } from '../app/settings';
import { applyUpdate } from '../app/updates';
import { APP_VERSION } from '../app/version';
import { createEnginePanel } from './enginePanel';
import { createSettingsPanel } from './settingsPanel';

export interface Shell {
  showUpdateBanner(version: string): void;
}

/** Estrutura base da app: barra de topo, área de trabalho e painel de definições. */
export function mountShell(root: HTMLElement, settings: Settings): Shell {
  root.innerHTML = `
    <header class="topbar">
      <div class="brand">
        <span class="logo" aria-hidden="true"></span>
        <strong>Research4DES</strong>
        <span class="version" title="Versão instalada">v${APP_VERSION}</span>
      </div>
      <nav class="actions">
        <button type="button" class="icon-btn" id="open-settings" aria-label="Definições" title="Definições">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.7 7.7 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.6 7.6 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.6 7.6 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.7 7.7 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1c.5.4 1.1.7 1.7 1L11 21h4l.4-2.9c.6-.3 1.2-.6 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg>
        </button>
      </nav>
    </header>
    <div class="update-banner" id="update-banner" hidden></div>
    <main class="workspace">
      <section class="card placeholder">
        <h1>Simulador de eventos discretos</h1>
        <p>O motor de simulação já corre. As próximas versões acrescentam a modelação
        em fluxo de processo e a vista 3D.</p>
        <ol class="roadmap">
          <li class="done">Base da web app, definições e atualizações</li>
          <li class="done">Motor de simulação (separado da interface)</li>
          <li>Modelação em fluxo de processo</li>
          <li>Vista 3D</li>
        </ol>
      </section>
    </main>
  `;

  root.querySelector('.workspace')!.appendChild(createEnginePanel());

  const panel = createSettingsPanel(settings);
  root.appendChild(panel.element);
  root.querySelector<HTMLButtonElement>('#open-settings')!.addEventListener('click', () => panel.open());

  const banner = root.querySelector<HTMLDivElement>('#update-banner')!;
  return {
    showUpdateBanner(version: string) {
      banner.innerHTML = `
        <span>Está disponível a versão <strong>v${version}</strong>.</span>
        <button type="button" class="btn primary" id="banner-update">Atualizar agora</button>
        <button type="button" class="btn ghost" id="banner-dismiss">Mais tarde</button>`;
      banner.hidden = false;
      banner.querySelector('#banner-update')!.addEventListener('click', () => applyUpdate(version));
      banner.querySelector('#banner-dismiss')!.addEventListener('click', () => (banner.hidden = true));
    },
  };
}
