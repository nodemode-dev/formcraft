import { setCorrectives } from '../../../io/api-bodies';
import { checkRow } from '../../controls';
import { confirmAction } from '../../dialogs';
import { setHidden } from '../../dom';
import { t } from '../../i18n';
import { toast } from '../../toasts';
import { figureStore } from './state';

export function correctivesRow(): HTMLElement {
  const paint = (): void => {
    const held = figureStore.snapshot.status?.correctives;
    setHidden(row.el, !held);
    row.set(held?.on === true);
  };
  const row = checkRow('MHR pose correctives', (on) => void turn(on));
  async function turn(on: boolean): Promise<void> {
    const warning = figureStore.snapshot.status?.correctives?.warning ?? '';
    try {
      if (on && (!warning || !(await confirmAction(t('Turn on MHR pose correctives?'), warning, t('Turn on'))))) return;
      await setCorrectives(on);
      await figureStore.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : t('The setting could not be saved.'), 'error');
    } finally {
      paint();
    }
  }
  figureStore.on(paint);
  figureStore.start();
  paint();
  return row.el;
}
