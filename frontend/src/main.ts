import { startApp } from './app';
import { startLanguage } from './ui/i18n';

void startLanguage().finally(startApp);
