import { applyTheme, saveSettings, SETTINGS_CHANGED, type Settings, type Theme } from '../app/settings';
import { applyUpdate, checkForUpdates } from '../app/updates';
import { APP_VERSION, BUILD_TIME } from '../app/version';
import { locale, tr } from '../app/i18n';
import { createHelpTab } from './helpTab';


export interface SettingsPanel {
  element: HTMLElement;
  open(): void;
  close(): void;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });
}

/** Painel lateral de definições. Cada alteração é guardada de imediato no browser. */
export function createSettingsPanel(settings: Settings): SettingsPanel {
  const el = document.createElement('div');
  el.className = 'settings-overlay';
  el.hidden = true;
  el.innerHTML = `
    <aside class="settings" role="dialog" aria-modal="true" aria-labelledby="settings-title" tabindex="-1">
      <header>
        <h2 id="settings-title">${tr('Definições', 'Settings')}</h2>
        <button type="button" class="icon-btn" data-close aria-label="${tr('Fechar', 'Close')}">✕</button>
      </header>

      <div class="settings-tabs" role="tablist">
        <button type="button" role="tab" data-stab="general" aria-selected="true">${tr('Geral', 'General')}</button>
        <button type="button" role="tab" data-stab="help" aria-selected="false">${tr('Ajuda', 'Help')}</button>
      </div>

      <div role="tabpanel" data-spanel="general">
      <section>
        <h3>${tr('Aspeto', 'Appearance')}</h3>
        <label class="row">
          <span>${tr('Tema', 'Theme')}</span>
          <select id="set-theme">
            <option value="system">${tr('Igual ao sistema', 'Same as system')}</option>
            <option value="light">${tr('Claro', 'Light')}</option>
            <option value="dark">${tr('Escuro', 'Dark')}</option>
          </select>
        </label>
        <label class="row">
          <span>${tr('Idioma', 'Language')}</span>
          <select id="set-lang">
            <option value="pt">Português</option>
            <option value="en">English</option>
          </select>
        </label>
      </section>

      <section>
        <h3>${tr('Editor', 'Editor')}</h3>
        <label class="row check">
          <input type="checkbox" id="set-autolink" />
          <span><strong>${tr('Ligação automática', 'Automatic connection')}</strong><small>${tr('Um bloco novo liga a entrada à saída livre de um bloco existente e a saída à entrada livre do bloco mais próximo.', 'A new block connects its input to a free output of an existing block and its output to the free input of the nearest block.')}</small></span>
        </label>
        <label class="row check">
          <input type="checkbox" id="set-autohide" />
          <span><strong>${tr('Esconder o painel de propriedades automaticamente', 'Hide the properties panel automatically')}</strong><small>${tr('O painel só aparece com um bloco ou ligação selecionado e fecha ao tocar numa zona vazia. Desligado, fica sempre aberto (mostra o Modelo quando nada está selecionado) e fecha-se no ✕.', 'The panel only shows with a block or connection selected and closes when tapping an empty area. Off, it stays open (showing the Model when nothing is selected) and closes with ✕.')}</small></span>
        </label>
        <label class="row check">
          <input type="checkbox" id="set-highlight" />
          <span><strong>${tr('Realçar os blocos ao verificar o fluxo', 'Highlight blocks when checking the flow')}</strong><small>${tr('Mostra na tela por onde passam as entidades.', 'Shows on the canvas where the entities go.')}</small></span>
        </label>
      </section>

      <section>
        <h3>${tr('Atualizações', 'Updates')}</h3>
        <dl class="info">
          <dt>${tr('Versão instalada', 'Installed version')}</dt><dd>v${APP_VERSION}</dd>
          <dt>${tr('Compilada em', 'Built on')}</dt><dd>${formatDate(BUILD_TIME)}</dd>
        </dl>
        <label class="row check">
          <input type="checkbox" id="set-auto-update" />
          <span><strong>${tr('Verificar ao abrir a aplicação', 'Check when the app opens')}</strong></span>
        </label>
        <div class="update-actions">
          <button type="button" class="btn primary" id="check-updates">${tr('Verificar atualizações', 'Check for updates')}</button>
          <button type="button" class="btn" id="apply-update" hidden>${tr('Atualizar', 'Update')}</button>
        </div>
        <p class="status" id="update-status" aria-live="polite"></p>
      </section>

      <section>
        <h3>${tr('Sobre', 'About')}</h3>
        <p class="muted">${tr('Research4DES: simulador de eventos discretos para investigação.', 'Research4DES: discrete-event simulator for research.')}</p>
        <p class="credits">Design and Developed by Bruno S. Gonçalves</p>
      </section>
      </div>
      <div role="tabpanel" data-spanel="help" hidden></div>
    </aside>
  `;

  el.querySelector('[data-spanel=help]')!.append(createHelpTab());
  const aside = el.querySelector<HTMLElement>('.settings')!;
  el.querySelectorAll<HTMLButtonElement>('[data-stab]').forEach((b) =>
    b.addEventListener('click', () => {
      el.querySelectorAll('[data-stab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      el.querySelectorAll<HTMLElement>('[data-spanel]').forEach((p) => (p.hidden = p.dataset.spanel !== b.dataset.stab));
      aside.scrollTop = 0;
    }),
  );

  const themeSel = el.querySelector<HTMLSelectElement>('#set-theme')!;
  const autoChk = el.querySelector<HTMLInputElement>('#set-auto-update')!;
  const checkBtn = el.querySelector<HTMLButtonElement>('#check-updates')!;
  const applyBtn = el.querySelector<HTMLButtonElement>('#apply-update')!;
  const status = el.querySelector<HTMLParagraphElement>('#update-status')!;

  themeSel.value = settings.theme;
  const langSel = el.querySelector<HTMLSelectElement>('#set-lang')!;
  langSel.value = settings.language;
  langSel.addEventListener('change', () => {
    settings.language = langSel.value === 'en' ? 'en' : 'pt';
    saveSettings(settings);
    location.reload();
  });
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
  const hideChk = el.querySelector<HTMLInputElement>('#set-autohide')!;
  hideChk.checked = settings.autoHidePanel;
  hideChk.addEventListener('change', () => {
    settings.autoHidePanel = hideChk.checked;
    saveSettings(settings);
    window.dispatchEvent(new Event(SETTINGS_CHANGED));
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
    status.textContent = tr('A verificar…', 'Checking…');
    status.className = 'status';
    const result = await checkForUpdates();
    checkBtn.disabled = false;
    if (result.status === 'available') {
      pendingVersion = result.latest.version;
      status.textContent = tr(`Há uma versão nova: v${pendingVersion}.`, `A new version is available: v${pendingVersion}.`);
      status.className = 'status ok';
      applyBtn.textContent = tr(`Atualizar para v${pendingVersion}`, `Update to v${pendingVersion}`);
      applyBtn.hidden = false;
    } else if (result.status === 'up-to-date') {
      status.textContent = tr(`Tem a versão mais recente (v${result.current}).`, `You have the latest version (v${result.current}).`);
      status.className = 'status ok';
    } else {
      status.textContent = tr(`Não foi possível verificar. ${result.message}`, `Could not check. ${result.message}`);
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
      // foca o painel (não o tema): no iPad/iPhone focar uma lista abre-a logo
      el.querySelector<HTMLElement>('.settings')!.focus({ preventScroll: true });
    },
    close,
  };
}
