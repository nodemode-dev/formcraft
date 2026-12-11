import { startScale } from './ui/interface-size';
import { startApp } from './app';
import { loadWindowKey } from './io/window-key';
import { startLanguage } from './ui/i18n';

startScale();
void Promise.all([loadWindowKey().catch(() => undefined), startLanguage().catch(() => undefined)]).finally(startApp);
