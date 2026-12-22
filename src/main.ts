import './styles.css';
import { applyTheme, loadSettings } from './app/settings';
import { checkForUpdates } from './app/updates';
import { mountShell } from './ui/shell';
import { startDomTranslation } from './ui/i18nDom';
import { startKeyboardSafe } from './ui/keyboardSafe';
import { startHelpPop } from './ui/helpPop';

const settings = loadSettings();
applyTheme(settings.theme);

const shell = mountShell(document.getElementById('app')!, settings);
startDomTranslation();
startKeyboardSafe();
startHelpPop();

// Verificação automática ao abrir (só na versão publicada, não em desenvolvimento).
if (settings.checkUpdatesOnStart && import.meta.env.PROD) {
  checkForUpdates().then((result) => {
    if (result.status === 'available') shell.showUpdateBanner(result.latest.version);
  });
}

// Em todos os campos de texto e números (também nas janelas e nas Definições), tocar para editar
// seleciona o conteúdo todo.
const SELECTABLE = ['text', 'number', 'search', 'tel', 'email', 'url', 'password', ''];
document.addEventListener('focusin', (e) => {
  const t = e.target;
  if (!(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement)) return;
  if (t instanceof HTMLInputElement && !SELECTABLE.includes(t.type)) return;
  // no construtor de expressões o cursor é que diz onde se insere: selecionar tudo apagava o que já lá está
  if (t.closest('.fx-pop')) return;
  const all = () => {
    try {
      t.select();
      if (t instanceof HTMLTextAreaElement || t.type !== 'number') t.setSelectionRange(0, t.value.length);
    } catch {
      /* alguns tipos não permitem selecionar */
    }
  };
  all();
  // o rato e o toque, ao largar, voltam a pôr o cursor; selecionar outra vez logo a seguir
  t.addEventListener('mouseup', (ev) => ev.preventDefault(), { once: true });
  setTimeout(all, 0);
  setTimeout(all, 60);
});
