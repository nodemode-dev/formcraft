import '../styles/agents.css';
import { answerApproval, type BridgeApproval } from '../io/api-agents';
import { Dialog } from '../ui/dialogs';
import { el, q, setDisabled, setHidden, setText } from '../ui/dom';
import { t } from '../ui/i18n';

const WAIT_MS = 115000;
const LINE_MAX = 160;
const LINES_MAX = 8;

interface Decision {
  allow: boolean;
  remember: boolean;
  withdrawn?: boolean;
}

interface Waiting {
  item: BridgeApproval;
  settle(d: Decision): void;
}

export function summarise(args: Record<string, unknown>): string {
  const entries = Object.entries(args);
  if (!entries.length) return t('No arguments');
  const lines = entries.slice(0, LINES_MAX).map(([key, value]) => {
    const raw = typeof value === 'string' ? value : JSON.stringify(value);
    const flat = raw.replace(/\s+/g, ' ');
    return `${key}: ${flat.length > LINE_MAX ? `${flat.slice(0, LINE_MAX - 1)}...` : flat}`;
  });
  if (entries.length > LINES_MAX) lines.push(t('{n} more').replace('{n}', String(entries.length - LINES_MAX)));
  return lines.join('\n');
}

class ApprovalDialog extends Dialog {
  private readonly lead = el('<p class="cv-dialog-note fc-ag-lead"></p>');
  private readonly client = el('<span class="fc-ag-val"></span>');
  private readonly tool = el('<span class="fc-ag-val fc-ag-mono"></span>');
  private readonly args = el('<pre class="fc-ag-args"></pre>');
  private readonly costRow = el('<div class="fc-ag-row"><span class="fc-ag-key"></span><span class="fc-ag-val"></span></div>');
  private readonly remember = el<HTMLInputElement>('<input type="checkbox">');
  private readonly rememberText = el('<span></span>');
  private readonly keep = el('<label class="fc-ag-remember"></label>');
  private readonly queue: Waiting[] = [];
  private current: Waiting | null = null;
  private timer = 0;

  constructor() {
    super('Agent request', 460);
    const row = (label: string, value: HTMLElement): HTMLElement => {
      const r = el('<div class="fc-ag-row"><span class="fc-ag-key"></span></div>');
      const k = q(r, '.fc-ag-key');
      k.dataset.en = label;
      setText(k, t(label));
      r.append(value);
      return r;
    };
    const keep = this.keep;
    keep.append(this.remember, this.rememberText);
    const costKey = q(this.costRow, '.fc-ag-key');
    costKey.dataset.en = 'Estimated cost';
    setText(costKey, t('Estimated cost'));
    this.body.append(this.lead, row('Client', this.client), row('Tool', this.tool), this.costRow, this.args, keep);
    this.button('Deny', 'ghost', () => this.finish(false));
    this.button('Allow', 'primary', () => this.finish(true));
    this.onClose = () => this.finish(false, false);
  }

  ask(item: BridgeApproval): Promise<Decision> {
    return new Promise<Decision>((resolve) => {
      this.queue.push({ item, settle: resolve });
      if (!this.current) this.next();
    });
  }

  withdraw(id: string): void {
    const at = this.queue.findIndex((w) => w.item.id === id);
    if (at >= 0) {
      const [w] = this.queue.splice(at, 1);
      w.settle({ allow: false, remember: false, withdrawn: true });
      return;
    }
    const w = this.current;
    if (!w || w.item.id !== id) return;
    this.current = null;
    window.clearTimeout(this.timer);
    if (this.isOpen) this.close();
    w.settle({ allow: false, remember: false, withdrawn: true });
    if (this.queue.length) this.next();
  }

  private next(): void {
    const w = this.queue.shift();
    if (!w) return;
    this.current = w;
    const { item } = w;
    setText(this.lead, t('An outside agent wants to run a tool in this window. It waits until you answer.'));
    setText(this.client, item.client);
    setText(this.tool, item.tool);
    setText(this.args, summarise(item.args));
    const priced = typeof item.costUsd === 'number';
    setHidden(this.costRow, !priced);
    const price = priced ? `$${(item.costUsd as number).toFixed(2)}` : '';
    if (priced) setText(q(this.costRow, '.fc-ag-val'), price);
    this.remember.checked = false;
    const offered = item.rememberable !== false && (priced || item.tool !== 'generate');
    this.keep.style.visibility = offered ? '' : 'hidden';
    setDisabled(this.remember, !offered);
    setText(this.rememberText, t(priced ? 'Remember this choice for {client} up to {cost}' : 'Remember this choice for {client}').replace('{client}', item.client).replace('{cost}', price));
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.finish(false, false), WAIT_MS);
    if (!this.isOpen) this.open(this.foot.querySelector<HTMLElement>('.cv-btn-ghost'));
  }

  private finish(allow: boolean, chosen = true): void {
    const w = this.current;
    if (!w) return;
    this.current = null;
    window.clearTimeout(this.timer);
    const remember = chosen && this.remember.checked && !this.remember.disabled;
    if (this.isOpen) this.close();
    w.settle({ allow, remember });
    if (this.queue.length) this.next();
  }
}

let dialog: ApprovalDialog | null = null;

export function withdrawApproval(id: string): void {
  dialog?.withdraw(id);
}

export async function handleApproval(item: BridgeApproval): Promise<void> {
  dialog ??= new ApprovalDialog();
  const decision = await dialog.ask(item);
  if (decision.withdrawn) return;
  try {
    await answerApproval(item.id, decision.allow, decision.remember);
  } catch (err) {
    console.error('[agents] approval answer', err);
  }
}
