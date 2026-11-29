import { models } from '../../engine/models';
import { ApiError, checkKey, deleteKey, getKeys, putKey, type KeyStore, type KeysState, type Provider, type SystemStore } from '../../io/api';
import { passwordRow } from '../controls';
import { el, pendingClass, q, setClass, setDisabled, setHidden, setText } from '../dom';
import { onLanguage, t } from '../i18n';
import { icon } from '../icons';
import { inDesktop, invokeHost } from '../prefs';

export interface KeyDef {
  provider: Provider;
  name: string;
  url: string;
}

export const KEYS: readonly KeyDef[] = [
  { provider: 'fal', name: 'fal', url: 'https://fal.ai/dashboard/keys' },
  { provider: 'worldlabs', name: 'World Labs', url: 'https://platform.worldlabs.ai/api-keys' },
];

const STORE_NOTE: Record<KeyStore, string> = {
  system: 'Keys are kept in the system password store. formcraft only shows the last four characters.',
  file: 'Keys are kept in a private file on this computer. formcraft only shows the last four characters.',
};

const STORED_IN: Record<SystemStore, string> = {
  keychain: 'Stored in macOS Keychain',
  'credential-manager': 'Stored in Windows Credential Manager',
  'secret-service': 'Stored in your system keyring',
  kwallet: 'Stored in KWallet',
};

const GOES_TO: Record<SystemStore, string> = {
  keychain: 'A key you save goes in macOS Keychain',
  'credential-manager': 'A key you save goes in Windows Credential Manager',
  'secret-service': 'A key you save goes in your system keyring',
  kwallet: 'A key you save goes in KWallet',
};

export interface KeyPlace { store: KeyStore | null; system: SystemStore | null }

export function placeText(set: boolean, place: KeyPlace): string {
  if (set) return place.store !== 'file' && place.system ? STORED_IN[place.system] : 'Stored in a file only you can read';
  return place.system ? GOES_TO[place.system] : 'A key you save goes in a file only you can read';
}

class KeyRow {
  readonly el: HTMLElement;
  readonly input: HTMLInputElement;
  private readonly save: HTMLButtonElement;
  private readonly forget: HTMLButtonElement;
  private readonly test: HTMLButtonElement;
  private readonly state: HTMLElement;
  private readonly link: HTMLElement;
  private readonly where: HTMLElement;
  private status: { set: boolean; last4: string | null } | null = null;
  private place: KeyPlace = { store: null, system: null };
  private busy = false;

  constructor(
    private readonly def: KeyDef,
    private readonly say: (english: string) => void,
    private readonly onState: (state: KeysState) => void,
  ) {
    const field = passwordRow(`${def.name} key`, () => undefined, { placeholder: 'Paste your key here' });
    this.input = field.input;
    this.input.autocomplete = 'new-password';
    this.input.maxLength = 512;
    this.el = el(
      `<div class="fc-key" data-provider="${def.provider}"><div class="fc-key-bar">` +
        `<button class="cv-btn" type="button" data-save></button>` +
        `<button class="cv-btn cv-btn-ghost" type="button" data-forget></button>` +
        `<button class="cv-btn cv-btn-ghost" type="button" data-test></button>` +
        `<button class="cv-btn cv-btn-ghost" type="button" data-get>${icon('external', 14)}<span class="fc-lbl"></span></button>` +
        `<span class="fc-key-state" role="status"></span></div>` +
        `<p class="cv-note fc-key-where">&nbsp;</p>` +
        `<p class="cv-note fc-key-url" hidden></p></div>`,
    );
    this.el.prepend(field.el);
    this.save = q(this.el, '[data-save]');
    this.forget = q(this.el, '[data-forget]');
    this.test = q(this.el, '[data-test]');
    this.state = q(this.el, '.fc-key-state');
    this.link = q(this.el, '.fc-key-url');
    this.where = q(this.el, '.fc-key-where');
    for (const [btn, english] of [[this.save, 'Save'], [this.forget, 'Remove'], [this.test, 'Test']] as const) {
      btn.dataset.en = english;
      setText(btn, t(english));
    }
    const get = q<HTMLButtonElement>(this.el, '[data-get]');
    const getLabel = q(get, '.fc-lbl');
    getLabel.dataset.en = 'Get a key';
    setText(getLabel, t('Get a key'));
    setText(this.link, def.url);
    this.save.addEventListener('click', () => void this.submit());
    this.forget.addEventListener('click', () => void this.remove());
    this.test.addEventListener('click', () => void this.check());
    get.addEventListener('click', () => void this.open());
    this.input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      void this.submit();
    });
    this.input.addEventListener('input', () => this.syncButtons());
    this.paint();
    onLanguage(() => this.paint());
  }

  show(status: { set: boolean; last4: string | null } | null, place: KeyPlace = { store: null, system: null }): void {
    this.status = status;
    this.place = place;
    this.paint();
  }

  clear(): void {
    if (this.input.value) this.input.value = '';
    this.syncButtons();
  }

  private paint(): void {
    const s = this.status;
    const text = !s ? '' : s.set ? (s.last4 ? t('Set, ends with {last4}').replace('{last4}', s.last4) : t('Set')) : t('Not set');
    setText(this.state, text);
    setClass(this.state, 'is-set', !!s?.set);
    setText(this.where, s ? t(placeText(s.set, this.place)) : ' ');
    const action = s?.set ? 'Replace' : 'Save';
    this.save.dataset.en = action;
    setText(this.save, t(action));
    this.syncButtons();
  }

  private syncButtons(): void {
    this.gate(this.save, !this.input.value.trim());
    this.gate(this.forget, !this.status?.set);
    this.gate(this.test, !this.status?.set);
  }

  private gate(button: HTMLButtonElement, off: boolean): void {
    if (off && document.activeElement === button) this.input.focus({ preventScroll: true });
    setDisabled(button, off);
  }

  private async open(): Promise<void> {
    if (inDesktop()) {
      try {
        await invokeHost<void>('open_url', { url: this.def.url });
      } catch (err) {
        this.say(err instanceof Error ? err.message : typeof err === 'string' ? err : 'The link could not be opened.');
        setHidden(this.link, false);
      }
      return;
    }
    setHidden(this.link, !this.link.hidden);
  }

  private async submit(): Promise<void> {
    const key = this.input.value.trim();
    if (this.busy) return;
    if (!key) {
      this.say(`Paste a ${this.def.name} key first.`);
      this.input.focus();
      return;
    }
    await this.run(async () => {
      const state = await putKey(this.def.provider, key);
      this.input.value = '';
      this.onState(state);
      this.say(`${this.def.name} key saved.`);
      void models.refresh();
    });
  }

  private async remove(): Promise<void> {
    if (this.busy) return;
    await this.run(async () => {
      const state = await deleteKey(this.def.provider);
      this.input.value = '';
      this.onState(state);
      this.say(`${this.def.name} key removed.`);
      void models.refresh();
    });
  }

  private async check(): Promise<void> {
    if (this.busy) return;
    await this.run(async () => {
      const res = await checkKey(this.def.provider);
      const fallback = res.ok ? `${this.def.name} accepted the key.` : `${this.def.name} did not accept the key.`;
      this.say(res.message.trim() || fallback);
    }, 'The key could not be tested.');
  }

  private async run(job: () => Promise<void>, failure = 'The key could not be saved.'): Promise<void> {
    this.busy = true;
    const done = pendingClass(this.el);
    try {
      await job();
    } catch (err) {
      this.say(err instanceof ApiError ? err.message : failure);
    } finally {
      this.busy = false;
      done();
    }
  }
}

export class ConnectionsPanel {
  readonly keys: HTMLElement;

  private readonly rows: KeyRow[];
  private readonly note: HTMLElement;
  private store: KeyStore | null = null;
  private message = '';
  private seq = 0;

  constructor() {
    this.note = el('<p class="cv-note fc-keys-note" role="status"></p>');
    this.rows = KEYS.map((def) => new KeyRow(def, (english) => this.report(english), (state) => this.apply(state)));
    this.keys = el('<div class="cv-panel-section fc-keys"></div>');
    const leadText = 'Generation runs on fal and World Labs with your own keys. A key is only ever sent to its own service.';
    const lead = el('<p class="cv-note"></p>');
    lead.dataset.en = leadText;
    setText(lead, t(leadText));
    this.keys.append(lead, ...this.rows.map((r) => r.el), this.note);
    this.paintNote();
    onLanguage(() => this.paintNote());
  }

  clearInputs(): void {
    for (const row of this.rows) row.clear();
  }

  async refresh(): Promise<void> {
    const mine = ++this.seq;
    try {
      const state = await getKeys();
      if (mine !== this.seq) return;
      this.message = '';
      this.apply(state);
    } catch (err) {
      if (mine !== this.seq) return;
      this.store = null;
      for (const row of this.rows) row.show(null);
      this.message = err instanceof ApiError ? `${err.message} Key status is unknown.` : 'Key status is unknown.';
      this.paintNote();
    }
  }

  private apply(state: KeysState): void {
    this.seq++;
    this.store = state.store;
    KEYS.forEach((def, i) => this.rows[i].show(state[def.provider], { store: state.stores?.[def.provider] ?? state.store, system: state.system ?? null }));
    this.paintNote();
  }

  private report(english: string): void {
    this.message = english;
    this.paintNote();
  }

  private paintNote(): void {
    const english = this.message || (this.store ? STORE_NOTE[this.store] : '');
    setText(this.note, english ? t(english) : '');
  }
}
