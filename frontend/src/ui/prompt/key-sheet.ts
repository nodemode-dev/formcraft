import { models } from '../../engine/models';
import { ApiError, checkKey, getKeys, putKey, type KeysState, type Provider } from '../../io/api';
import { passwordRow } from '../controls';
import { el, q, setDisabled, setHidden, setText } from '../dom';
import { t } from '../i18n';
import { icon } from '../icons';
import { KEYS, placeText, type KeyPlace } from '../panels/connections';
import { inDesktop, invokeHost } from '../prefs';
import { toast } from '../toasts';
import '../../styles/key-sheet.css';

/**
 * A small sheet that opens on top of a prompt box when the chosen model's provider has no key.
 * It saves through the same key route Preferences, Connections uses, then runs what was asked.
 * Esc or Cancel closes it and leaves the prompt exactly as it was.
 */

const CHARGE_KEY = 'formcraft.keySheet.chargeNoted';

function chargeNoted(): boolean {
  try {
    return localStorage.getItem(CHARGE_KEY) === '1';
  } catch {
    return true;
  }
}

function markChargeNoted(): void {
  try {
    localStorage.setItem(CHARGE_KEY, '1');
  } catch {
    /* private mode: the note simply shows again next time */
  }
}

const placeOf = (state: KeysState, provider: Provider): KeyPlace => ({ store: state.stores?.[provider] ?? state.store, system: state.system ?? null });

let current: KeySheet | null = null;

export interface KeySheetOptions {
  /** Runs the generation the person asked for, after the key is saved. */
  onSaved(): void;
}

class KeySheet {
  readonly el: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly msg: HTMLElement;
  private readonly where: HTMLElement;
  private readonly save: HTMLButtonElement;
  private readonly test: HTMLButtonElement;
  private readonly name: string;
  private readonly url: string;
  private readonly back: Element | null;
  private place: KeyPlace = { store: null, system: null };
  private saved = false;
  private busy = false;

  constructor(
    private readonly anchor: HTMLElement,
    private readonly provider: Provider,
    private readonly opts: KeySheetOptions,
  ) {
    const def = KEYS.find((k) => k.provider === provider) ?? KEYS[0];
    this.name = def.name;
    this.url = def.url;
    this.back = document.activeElement;
    const title = t('Add your {provider} key').replace('{provider}', def.name);
    const host = def.url.replace(/^https?:\/\//, '');
    this.el = el(
      `<div class="fc-ks" role="dialog" aria-modal="false">` +
        `<div class="fc-ks-head"><span class="fc-ks-i">${icon('key', 16)}</span><strong class="fc-ks-t"></strong>` +
        `<button class="cv-icon-btn fc-ks-x" type="button">${icon('close', 14)}</button></div>` +
        `<p class="cv-note fc-ks-first" hidden></p>` +
        `<p class="cv-note fc-ks-get"><span></span> <a class="fc-ks-link" target="_blank" rel="noopener noreferrer"></a></p>` +
        `<div class="fc-ks-field"></div>` +
        `<p class="cv-note fc-ks-where">&nbsp;</p>` +
        `<p class="cv-note fc-ks-msg" role="status" aria-live="polite"></p>` +
        `<div class="fc-ks-bar"><button class="cv-btn cv-btn-ghost" type="button" data-cancel></button>` +
        `<button class="cv-btn cv-btn-ghost" type="button" data-test></button>` +
        `<button class="cv-btn cv-btn-primary" type="button" data-save></button></div></div>`,
    );
    this.el.setAttribute('aria-label', title);
    setText(q(this.el, '.fc-ks-t'), title);
    const close = q<HTMLButtonElement>(this.el, '.fc-ks-x');
    close.setAttribute('aria-label', t('Cancel'));
    close.title = t('Cancel');
    setText(q(this.el, '.fc-ks-get span'), t('Get one from {provider}:').replace('{provider}', def.name));
    const link = q<HTMLAnchorElement>(this.el, '.fc-ks-link');
    link.href = def.url;
    setText(link, host);
    link.addEventListener('click', (e) => {
      if (!inDesktop()) return;
      e.preventDefault();
      invokeHost<void>('open_url', { url: this.url }).catch(() => this.say(t('The link could not be opened.')));
    });
    const first = q(this.el, '.fc-ks-first');
    if (!chargeNoted()) {
      setText(first, t('Runs are charged by {provider} on your own key, at {provider} prices. formcraft adds nothing and never sees your bill.').replace(/\{provider\}/g, def.name));
      setHidden(first, false);
      markChargeNoted();
    }
    const field = passwordRow(`${def.name} key`, () => undefined, { placeholder: t('Paste your key here') });
    this.input = field.input;
    this.input.autocomplete = 'new-password';
    this.input.maxLength = 512;
    const paste = el<HTMLButtonElement>(`<button class="cv-btn cv-btn-ghost fc-ks-paste" type="button"></button>`);
    setText(paste, t('Paste'));
    const canRead = typeof navigator !== 'undefined' && !!navigator.clipboard?.readText;
    setHidden(paste, !canRead);
    paste.addEventListener('click', () => void this.paste());
    q(this.el, '.fc-ks-field').append(field.el, paste);
    this.msg = q(this.el, '.fc-ks-msg');
    this.where = q(this.el, '.fc-ks-where');
    this.save = q(this.el, '[data-save]');
    this.test = q(this.el, '[data-test]');
    const cancel = q<HTMLButtonElement>(this.el, '[data-cancel]');
    setText(cancel, t('Cancel'));
    setText(this.test, t('Test'));
    setText(this.save, t('Save and generate'));
    cancel.addEventListener('click', () => this.close());
    close.addEventListener('click', () => this.close());
    this.test.addEventListener('click', () => void this.check());
    this.save.addEventListener('click', () => void this.submit());
    this.input.addEventListener('input', () => this.sync());
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      } else if (e.key === 'Enter' && e.target === this.input) {
        e.preventDefault();
        e.stopPropagation();
        void this.submit();
      }
    });
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.anchor.append(this.el);
    this.sync();
    this.input.focus({ preventScroll: true });
    void this.loadPlace();
  }

  close(restore = true): void {
    if (current === this) current = null;
    this.el.remove();
    if (restore && this.back instanceof HTMLElement && this.back.isConnected) this.back.focus({ preventScroll: true });
  }

  private say(text: string): void {
    setText(this.msg, text);
  }

  private sync(): void {
    const empty = !this.input.value.trim();
    setDisabled(this.save, this.busy || (empty && !this.saved));
    setDisabled(this.test, this.busy || (empty && !this.saved));
  }

  private async loadPlace(): Promise<void> {
    try {
      const state = await getKeys();
      this.place = placeOf(state, this.provider);
      setText(this.where, t(placeText(false, this.place)));
    } catch {
      setText(this.where, ' ');
    }
  }

  private async paste(): Promise<void> {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) this.input.value = text;
      this.sync();
      this.input.focus({ preventScroll: true });
    } catch {
      this.say(t('The clipboard could not be read. Press {keys} in the field instead.').replace('{keys}', /Mac/.test(navigator.platform) ? 'Cmd+V' : 'Ctrl+V'));
      this.input.focus({ preventScroll: true });
    }
  }

  /** Saves what is typed, if anything. True when a key is saved for this provider. */
  private async store(): Promise<boolean> {
    const key = this.input.value.trim();
    if (!key) return this.saved;
    const state = await putKey(this.provider, key);
    this.input.value = '';
    this.saved = true;
    this.place = placeOf(state, this.provider);
    setText(this.where, t(placeText(true, this.place)));
    await models.refresh();
    return true;
  }

  private async work(job: () => Promise<void>, failure: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.sync();
    try {
      await job();
    } catch (err) {
      this.say(err instanceof ApiError && err.message ? err.message : failure);
    } finally {
      this.busy = false;
      if (this.el.isConnected) this.sync();
    }
  }

  private check(): Promise<void> {
    return this.work(async () => {
      if (!(await this.store())) return;
      this.say(t('Testing the key with {provider}').replace('{provider}', this.name));
      const res = await checkKey(this.provider);
      this.say(res.message.trim() || (res.ok ? t('{provider} accepted the key.') : t('{provider} did not accept the key.')).replace('{provider}', this.name));
    }, t('The key could not be tested.'));
  }

  private submit(): Promise<void> {
    return this.work(async () => {
      if (!(await this.store())) {
        this.say(t('Paste a {provider} key first.').replace('{provider}', this.name));
        this.input.focus({ preventScroll: true });
        return;
      }
      toast(`${t('{provider} key saved.').replace('{provider}', this.name)} ${t(placeText(true, this.place))}.`, 'success', { key: 'key-sheet-saved' });
      this.close();
      this.opts.onSaved();
    }, t('The key could not be saved.'));
  }
}

/** Opens the key sheet on a prompt box. A second call on the same box keeps the open sheet. */
export function openKeySheet(anchor: HTMLElement, provider: Provider, opts: KeySheetOptions): void {
  if (current && current.el.parentElement === anchor) {
    q<HTMLInputElement>(current.el, 'input').focus({ preventScroll: true });
    return;
  }
  current?.close(false);
  current = new KeySheet(anchor, provider, opts);
}

export function keySheetOpen(): boolean {
  return !!current;
}
