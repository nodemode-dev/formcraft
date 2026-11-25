import { startApp } from './app';
import { loadWindowKey } from './io/window-key';
import { startLanguage } from './ui/i18n';

void Promise.all([loadWindowKey().catch(() => undefined), startLanguage().catch(() => undefined)]).finally(startApp);
