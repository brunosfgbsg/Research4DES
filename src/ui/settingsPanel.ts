import { applyTheme, saveSettings, type Settings, type Theme } from '../app/settings';
import { applyUpdate, checkForUpdates } from '../app/updates';
import { APP_VERSION, BUILD_TIME } from '../app/version';

const REPO_URL = 'https://github.com/brunosfgbsg/Research4DES';

export interface SettingsPanel {
  element: HTMLElement;
  open(): void;
  close(): void;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString('pt-PT', { dateStyle: 'medium', timeStyle: 'short' });
}

/** Painel lateral de definições. Cada alteração é guardada de imediato no browser. */
export function createSettingsPanel(settings: Settings): SettingsPanel {
  const el = document.createElement('div');
  el.className = 'settings-overlay';
  el.hidden = true;
  el.innerHTML = `
    <aside class="settings" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <header>
        <h2 id="settings-title">Definições</h2>
        <button type="button" class="icon-btn" data-close aria-label="Fechar">✕</button>
      </header>

      <section>
        <h3>Aspeto</h3>
        <label class="row">
          <span>Tema</span>
          <select id="set-theme">
            <option value="system">Igual ao sistema</option>
            <option value="light">Claro</option>
            <option value="dark">Escuro</option>
          </select>
        </label>
      </section>

      <section>
        <h3>Editor</h3>
        <label class="row check">
          <input type="checkbox" id="set-autolink" />
          <span><strong>Ligação automática</strong><small>Um bloco novo liga a entrada à saída livre de um bloco existente e a saída à entrada livre do bloco mais próximo.</small></span>
        </label>
        <label class="row check">
          <input type="checkbox" id="set-highlight" />
          <span><strong>Realçar os blocos ao verificar o fluxo</strong><small>Mostra na tela por onde passam as entidades.</small></span>
        </label>
      </section>

      <section>
        <h3>Atualizações</h3>
        <dl class="info">
          <dt>Versão instalada</dt><dd>v${APP_VERSION}</dd>
          <dt>Compilada em</dt><dd>${formatDate(BUILD_TIME)}</dd>
        </dl>
        <label class="row check">
          <input type="checkbox" id="set-auto-update" />
          <span><strong>Verificar ao abrir a aplicação</strong></span>
        </label>
        <div class="update-actions">
          <button type="button" class="btn primary" id="check-updates">Verificar atualizações</button>
          <button type="button" class="btn" id="apply-update" hidden>Atualizar</button>
        </div>
        <p class="status" id="update-status" aria-live="polite"></p>
      </section>

      <section>
        <h3>Sobre</h3>
        <p class="muted">Research4DES: simulador de eventos discretos para investigação.</p>
        <p><a href="${REPO_URL}" target="_blank" rel="noopener">Código no GitHub</a> ·
           <a href="${REPO_URL}/blob/main/CHANGELOG.md" target="_blank" rel="noopener">Histórico de versões</a></p>
      </section>
    </aside>
  `;

  const themeSel = el.querySelector<HTMLSelectElement>('#set-theme')!;
  const autoChk = el.querySelector<HTMLInputElement>('#set-auto-update')!;
  const checkBtn = el.querySelector<HTMLButtonElement>('#check-updates')!;
  const applyBtn = el.querySelector<HTMLButtonElement>('#apply-update')!;
  const status = el.querySelector<HTMLParagraphElement>('#update-status')!;

  themeSel.value = settings.theme;
  autoChk.checked = settings.checkUpdatesOnStart;

  themeSel.addEventListener('change', () => {
    settings.theme = themeSel.value as Theme;
    applyTheme(settings.theme);
    saveSettings(settings);
  });
  const linkChk = el.querySelector<HTMLInputElement>('#set-autolink')!;
  const hlChk = el.querySelector<HTMLInputElement>('#set-highlight')!;
  linkChk.checked = settings.autoLink;
  hlChk.checked = settings.highlightCheck;
  linkChk.addEventListener('change', () => {
    settings.autoLink = linkChk.checked;
    saveSettings(settings);
  });
  hlChk.addEventListener('change', () => {
    settings.highlightCheck = hlChk.checked;
    saveSettings(settings);
  });
  autoChk.addEventListener('change', () => {
    settings.checkUpdatesOnStart = autoChk.checked;
    saveSettings(settings);
  });

  let pendingVersion: string | null = null;
  checkBtn.addEventListener('click', async () => {
    checkBtn.disabled = true;
    applyBtn.hidden = true;
    status.textContent = 'A verificar…';
    status.className = 'status';
    const result = await checkForUpdates();
    checkBtn.disabled = false;
    if (result.status === 'available') {
      pendingVersion = result.latest.version;
      status.textContent = `Há uma versão nova: v${pendingVersion}.`;
      status.className = 'status ok';
      applyBtn.textContent = `Atualizar para v${pendingVersion}`;
      applyBtn.hidden = false;
    } else if (result.status === 'up-to-date') {
      status.textContent = `Tem a versão mais recente (v${result.current}).`;
      status.className = 'status ok';
    } else {
      status.textContent = `Não foi possível verificar. ${result.message}`;
      status.className = 'status error';
    }
  });
  applyBtn.addEventListener('click', () => pendingVersion && applyUpdate(pendingVersion));

  const close = () => (el.hidden = true);
  el.addEventListener('click', (e) => {
    if (e.target === el || (e.target as HTMLElement).closest('[data-close]')) close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el.hidden) close();
  });

  return {
    element: el,
    open: () => {
      el.hidden = false;
      themeSel.focus();
    },
    close,
  };
}
