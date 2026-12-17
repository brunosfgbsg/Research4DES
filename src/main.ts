import './styles.css';
import { applyTheme, loadSettings } from './app/settings';
import { checkForUpdates } from './app/updates';
import { mountShell } from './ui/shell';

const settings = loadSettings();
applyTheme(settings.theme);

const shell = mountShell(document.getElementById('app')!, settings);

// Verificação automática ao abrir (só na versão publicada, não em desenvolvimento).
if (settings.checkUpdatesOnStart && import.meta.env.PROD) {
  checkForUpdates().then((result) => {
    if (result.status === 'available') shell.showUpdateBanner(result.latest.version);
  });
}
