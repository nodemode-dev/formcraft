import { confirmAction } from '../dialogs';
import { t } from '../i18n';
import { loadPrefs, updatePrefs } from '../prefs';

const STEPS = [0.25, 0.5, 1, 2, 5, 10, 20, 50, 100] as const;
const DEFAULT_LINE = 1;

export const formatUsd = (usd: number): string => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(usd);

/** The next round amount above this run, offered as the new "ask from" line. */
export function nextLine(usd: number): number {
  return STEPS.find((s) => s > usd) ?? STEPS[STEPS.length - 1];
}

/** True when this estimate is at or over the line set in Preferences, Generation. */
export function spendAsks(usd: number | null): boolean {
  const p = loadPrefs();
  return p.confirmCostly && usd !== null && usd >= (p.costlyUsd ?? DEFAULT_LINE);
}

/** True when the run may go ahead. Asks, with the existing confirm, only when spendAsks(usd). */
export async function confirmSpend(usd: number | null, basis: string): Promise<boolean> {
  if (usd === null || !spendAsks(usd)) return true;
  const line = nextLine(usd);
  return confirmAction(
    'Confirm a costly run',
    `${t('This run is estimated at about {amount}.').replace('{amount}', formatUsd(usd))} ${basis ? `${basis}. ` : ''}${t('The final charge is set by the provider. You can change this check in Preferences, Generation.')}`,
    'Generate',
    false,
    'Cancel',
    { label: t("Don't ask again for runs under {amount}").replace('{amount}', formatUsd(line)), onChecked: () => void updatePrefs({ costlyUsd: line }) },
  );
}
