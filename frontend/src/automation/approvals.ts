import '../styles/agents.css';
import { answerApproval, type AgentLevel, type ApprovalScope, type BridgeApproval } from '../io/api-agents';
import { Dialog, anyDialogOpen } from '../ui/dialogs';
import { el, q, setDisabled, setHidden, setText, setTitle } from '../ui/dom';
import { relabel, t } from '../ui/i18n';
import { activeProjectId } from '../ui/projects/file-commands';

const WAIT_MS = 115000;
const LINE_MAX = 160;
const LINES_MAX = 8;
const CARD_LINES = 2;

export const LEVEL_LABEL: Record<AgentLevel, string> = {
  ask: 'Ask every time',
  session: 'Ask once per session',
  project: 'Always allow in this project',
  allow: 'Always allow everywhere',
  deny: 'Deny',
};

interface Decision {
  allow: boolean;
  remember: boolean;
  scope?: ApprovalScope;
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
    setText(this.lead, `${t('An outside agent wants to run a tool in this window. It waits until you answer.')} ${t('Now: {level}').replace('{level}', t(LEVEL_LABEL[item.level ?? 'ask']))}`);
    setText(this.client, item.client);
    setText(this.tool, item.title && item.title !== item.tool ? `${item.title} (${item.tool})` : item.tool);
    setText(this.args, summarise(item.args));
    const priced = typeof item.costUsd === 'number';
    setHidden(this.costRow, !priced);
    const price = priced ? `$${(item.costUsd as number).toFixed(2)}` : '';
    if (priced) setText(q(this.costRow, '.fc-ag-val'), price);
    this.remember.checked = false;
    const offered = item.keepable ?? (priced || item.tool !== 'generate');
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

interface Queued extends Waiting {
  timer: number;
}

const editable = (node: Element | null): boolean =>
  !!node && (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement || (node instanceof HTMLElement && node.isContentEditable));

function cardButton(english: string, kind: string, run: () => void): HTMLButtonElement {
  const b = el<HTMLButtonElement>(`<button class="cv-btn${kind ? ` cv-btn-${kind}` : ''}" type="button"></button>`);
  b.dataset.en = english;
  setText(b, t(english));
  b.addEventListener('click', run);
  return b;
}

class RequestCard {
  private readonly root = el('<section class="fc-ag-card" role="alertdialog" aria-live="polite" tabindex="-1" hidden></section>');
  private readonly heading = el('<span class="fc-ag-card-title" data-en="Agent request"></span>');
  private readonly count = el('<span class="fc-ag-card-count"></span>');
  private readonly what = el('<p class="fc-ag-card-what"></p>');
  private readonly detail = el('<pre class="fc-ag-card-args"></pre>');
  private readonly level = el('<p class="fc-ag-card-level"></p>');
  private readonly all = cardButton('Allow all', 'ghost', () => this.allowAll());
  private readonly project = cardButton('Always allow in this project', 'ghost', () => this.finish(true, 'project'));
  private readonly session = cardButton('Stop asking for this session', 'ghost', () => this.finish(true, 'session'));
  private readonly deny = cardButton('Deny', 'ghost', () => this.finish(false));
  private readonly allow = cardButton('Allow', 'primary', () => this.finish(true));
  private readonly queue: Queued[] = [];

  constructor() {
    setText(this.heading, t('Agent request'));
    const head = el('<div class="fc-ag-card-head"></div>');
    head.append(this.heading, this.count, this.all);
    const main = el('<div class="fc-ag-card-bar"></div>');
    main.append(this.deny, this.project, this.allow);
    const more = el('<div class="fc-ag-card-bar fc-ag-card-more"></div>');
    more.append(this.session);
    this.root.append(head, this.what, this.detail, this.level, main, more);
    setTitle(this.allow, t('Enter'));
    setTitle(this.deny, t('Esc'));
    document.getElementById('overlay-root')?.appendChild(this.root);
    document.addEventListener('keydown', (e) => this.onKey(e), true);
  }

  ask(item: BridgeApproval): Promise<Decision> {
    return new Promise<Decision>((resolve) => {
      const w: Queued = { item, settle: resolve, timer: 0 };
      w.timer = window.setTimeout(() => this.settle(w, { allow: false, remember: false }), WAIT_MS);
      this.queue.push(w);
      this.paint();
    });
  }

  withdraw(id: string): boolean {
    const w = this.queue.find((x) => x.item.id === id);
    if (!w) return false;
    this.settle(w, { allow: false, remember: false, withdrawn: true });
    return true;
  }

  private settle(w: Queued, d: Decision): void {
    const at = this.queue.indexOf(w);
    if (at < 0) return;
    this.queue.splice(at, 1);
    window.clearTimeout(w.timer);
    w.settle(d);
    this.paint();
  }

  private finish(allow: boolean, scope: ApprovalScope = 'once'): void {
    const w = this.queue[0];
    if (w) this.settle(w, { allow, remember: false, scope });
  }

  private allowAll(): void {
    for (const w of this.queue.slice()) this.settle(w, { allow: true, remember: false });
  }

  private onKey(e: KeyboardEvent): void {
    if (this.root.hidden || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== 'Enter' && e.key !== 'Escape')) return;
    const inside = this.root.contains(document.activeElement);
    if (!inside && (anyDialogOpen() || editable(document.activeElement))) return;
    if (inside && e.key === 'Enter' && document.activeElement instanceof HTMLButtonElement) return;
    e.preventDefault();
    e.stopPropagation();
    this.finish(e.key === 'Enter');
  }

  private paint(): void {
    const w = this.queue[0];
    if (!w) {
      if (this.root.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      this.root.hidden = true;
      return;
    }
    const { item } = w;
    const many = this.queue.length > 1;
    setText(this.count, many ? t('{n} waiting').replace('{n}', String(this.queue.length)) : '');
    setHidden(this.all, !many);
    setText(this.what, t('{client} wants to: {action}').replace('{client}', item.client).replace('{action}', item.title || item.tool));
    setText(this.detail, [item.tool, ...summarise(item.args).split('\n')].slice(0, CARD_LINES + 1).join('\n'));
    const level = item.level ?? 'ask';
    setText(this.level, t('Now: {level}').replace('{level}', t(LEVEL_LABEL[level])));
    setDisabled(this.project, !item.project);
    setTitle(this.project, item.project ? t('Project: {name}').replace('{name}', item.project.name) : t('Open or save a project first.'));
    if (this.root.hidden) {
      relabel(this.root);
      this.root.hidden = false;
    }
  }
}

let dialog: ApprovalDialog | null = null;
let card: RequestCard | null = null;

export function withdrawApproval(id: string): void {
  if (card?.withdraw(id)) return;
  dialog?.withdraw(id);
}

const taken = new Set<string>();

export async function handleApproval(item: BridgeApproval): Promise<void> {
  if (taken.has(item.id)) return;
  taken.add(item.id);
  let decision: Decision;
  if ((item.risk ?? 'normal') === 'normal' && typeof item.costUsd !== 'number') {
    card ??= new RequestCard();
    decision = await card.ask(item);
  } else {
    dialog ??= new ApprovalDialog();
    decision = await dialog.ask(item);
  }
  if (decision.withdrawn) return;
  try {
    const scope = decision.allow ? decision.scope : 'once';
    await answerApproval(item.id, decision.allow, decision.remember, scope, scope === 'project' ? await activeProjectId() : undefined);
  } catch (err) {
    console.error('[agents] approval answer', err);
  }
}
