import { ApiError } from '../io/api';
import { activeProvider, isLocalProvider, listProviderModels, loadProviders, saveProviders, setProviderKey, type ProviderEntry, type ProvidersView } from '../io/providers';
import { checkRow, passwordRow, textRow } from './controls';
import { el, q, setDisabled, setHidden, setText, setValue } from './dom';
import { t } from './i18n';

const KEPT: Record<string, string> = {
  system: 'Its key is kept in the system password store; only the last four characters show: {last4}.',
  file: 'Its key is kept in an encrypted file only you can read; only the last four characters show: {last4}.',
};

const said = (err: unknown): string => (err instanceof ApiError || err instanceof Error ? err.message : String(err));

export class ProvidersPanel {
  readonly assistant: HTMLElement[];
  readonly providers: HTMLElement[];
  private view: ProvidersView | null = null;
  private readonly onRow = checkRow('Turn on the Assistant', (v) => void this.save({ assistant: { enabled: v } }));
  private readonly pick = el<HTMLSelectElement>('<select class="cv-input" aria-label="Provider"></select>');
  private readonly nameRow = textRow('Name', (v) => void this.edit({ name: v.trim() }), { maxLength: 80 });
  private readonly addressRow = textRow('Address', (v) => void this.edit({ base_url: v.trim() }), { maxLength: 400 });
  private readonly modelRow = textRow('Model', (v) => void this.edit({ model: v.trim() }), { maxLength: 200, placeholder: 'Type a model id, or List Models' });
  private readonly keyRow = passwordRow('Key', () => undefined, { placeholder: 'Paste the key here', maxLength: 4096 });
  private readonly models = el<HTMLDataListElement>('<datalist id="fc-provider-models"></datalist>');
  private readonly kept = el('<p class="cv-note" role="status">&nbsp;</p>');
  private readonly state = el('<p class="cv-note" role="status">&nbsp;</p>');
  private readonly listBtn = this.button('List Models', () => void this.list());
  private readonly saveKey = this.button('Save Key', () => void this.key(this.keyRow.input.value));
  private readonly dropKey = this.button('Remove Key', () => void this.key(''), true);
  private readonly addBtn = this.button('Add Custom', () => void this.addCustom(), true);
  private readonly removeBtn = this.button('Remove This Provider', () => void this.removeCustom(), true);

  constructor(private readonly isOpen: () => boolean) {
    const pickRow = el('<label class="cv-field"><span></span></label>');
    const pickLabel = q(pickRow, 'span');
    pickLabel.dataset.en = 'Provider';
    setText(pickLabel, t('Provider'));
    pickRow.append(this.pick);
    this.pick.addEventListener('change', () => void this.save({ providers: { ...this.current().providers, active: this.pick.value } }));
    this.modelRow.input.setAttribute('list', this.models.id);
    this.keyRow.input.autocomplete = 'new-password';
    const bar = (...nodes: HTMLElement[]): HTMLElement => {
      const b = el('<div class="cv-prefs-cols"></div>');
      b.append(...nodes);
      return b;
    };
    this.assistant = [this.onRow.el];
    this.providers = [pickRow, this.nameRow.el, this.addressRow.el, this.modelRow.el, this.models, bar(this.listBtn), this.keyRow.el, bar(this.saveKey, this.dropKey), this.kept, bar(this.addBtn, this.removeBtn), this.state];
    void this.refresh();
  }

  async refresh(): Promise<void> {
    try {
      this.paint(await loadProviders());
    } catch (err) {
      this.say(said(err));
    }
  }

  private button(english: string, run: () => void, ghost = false): HTMLButtonElement {
    const b = el<HTMLButtonElement>(`<button class="cv-btn${ghost ? ' cv-btn-ghost' : ''}" type="button"></button>`);
    b.dataset.en = english;
    setText(b, t(english));
    b.addEventListener('click', run);
    return b;
  }

  private current(): ProvidersView {
    if (!this.view) throw new Error(t('The providers are still loading.'));
    return this.view;
  }

  private say(text: string): void {
    setText(this.state, text || ' ');
  }

  private paint(view: ProvidersView): void {
    this.view = view;
    this.onRow.set(view.assistant.enabled);
    const ids = view.providers.list.map((p) => `${p.id}:${p.name}`).join('|');
    if (this.pick.dataset.ids !== ids) {
      this.pick.dataset.ids = ids;
      this.pick.replaceChildren(...view.providers.list.map((p) => {
        const o = document.createElement('option');
        o.value = p.id;
        o.textContent = p.name || p.id;
        return o;
      }));
    }
    setValue(this.pick, view.providers.active);
    const p = activeProvider(view);
    if (!p) return;
    const custom = p.kind === 'custom';
    setHidden(this.nameRow.el, !custom);
    setHidden(this.removeBtn, !custom);
    this.nameRow.set(p.name);
    this.addressRow.set(p.base_url);
    this.addressRow.input.readOnly = !isLocalProvider(view, p);
    this.modelRow.set(p.model);
    const key = view.keys.find((k) => k.id === p.id);
    setDisabled(this.dropKey, !key?.set);
    const kept = key?.set && key.kept ? t(KEPT[key.kept] ?? '').replace('{last4}', key.last4 ?? '') : t('No key is saved for this provider. Local providers such as Ollama and LM Studio usually need none.');
    setText(this.kept, kept);
  }

  private async save(body: Parameters<typeof saveProviders>[0]): Promise<void> {
    try {
      this.paint(await saveProviders(body));
      this.say('');
    } catch (err) {
      this.say(said(err));
      if (this.view) this.paint(this.view);
    }
  }

  private async edit(change: Partial<ProviderEntry>): Promise<void> {
    const view = this.current();
    const list = view.providers.list.map((p) => (p.id === view.providers.active ? { ...p, ...change } : p));
    await this.save({ providers: { active: view.providers.active, list } });
  }

  private async key(value: string): Promise<void> {
    const p = activeProvider(this.current());
    if (!p) return;
    try {
      this.paint(await setProviderKey(p.id, value.trim()));
      this.keyRow.set('');
      this.say(t(value ? 'The key is saved.' : 'The key is removed.'));
    } catch (err) {
      this.say(said(err));
    }
  }

  private async list(): Promise<void> {
    const p = activeProvider(this.current());
    if (!p) return;
    this.say(t('Asking {name} for its models.').replace('{name}', p.name));
    try {
      const found = await listProviderModels(p.id);
      if (!this.isOpen()) return;
      this.models.replaceChildren(...found.map((m) => {
        const o = document.createElement('option');
        o.value = m.id;
        return o;
      }));
      this.say(t('{n} models. Pick one in the Model field.').replace('{n}', String(found.length)));
    } catch (err) {
      this.say(said(err));
    }
  }

  private async addCustom(): Promise<void> {
    const view = this.current();
    let n = 1;
    while (view.providers.list.some((p) => p.id === `custom-${n}`)) n++;
    const id = `custom-${n}`;
    const row: ProviderEntry = { id, kind: 'custom', name: t('My provider'), base_url: '', model: '', key_ref: `provider:${id}` };
    await this.save({ providers: { active: id, list: [...view.providers.list, row] } });
  }

  private async removeCustom(): Promise<void> {
    const view = this.current();
    const p = activeProvider(view);
    if (!p || p.kind !== 'custom') return;
    try {
      await setProviderKey(p.id, '');
    } catch {
      this.say('');
    }
    await this.save({ providers: { active: 'opencode-zen', list: view.providers.list.filter((x) => x.id !== p.id) } });
  }
}
