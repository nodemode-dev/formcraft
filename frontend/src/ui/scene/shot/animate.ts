import { acceptsInput, models } from '../../../engine/models';
import type { GenerateRequest, ModelOption, WindowModel } from '../../../io/api';
import { q, setHidden, setText } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { PickPop } from '../../prompt/pick-pop';
import { toast } from '../../toasts';
import type { SceneContext } from '../context';
import { fitAspect } from '../generate/frame-models';
import { needKey, sendPlanned } from '../generate/run';
import type { Shot, ShotStore } from './store';

const KEY = 'formcraft.scene.shot';

const readModel = (): string => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { videoModel?: unknown } | null;
    return raw && typeof raw.videoModel === 'string' ? raw.videoModel : '';
  } catch {
    return '';
  }
};

const writeModel = (id: string): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ videoModel: id }));
  } catch {
    return;
  }
};

export const videoModels = (): WindowModel[] => models.list('video').filter((m) => acceptsInput(m, 'startFrame'));

export function durations(model: WindowModel): { option: ModelOption; values: number[] } | null {
  const option = model.options.find((o) => o.key === 'durationSec');
  if (!option) return null;
  let values: number[] = [];
  if (option.type === 'enum') values = (option.values ?? []).map((v) => Number(v)).filter((n) => Number.isFinite(n));
  else if (option.min !== undefined && option.max !== undefined) {
    const step = option.step && option.step > 0 ? option.step : 1;
    for (let n = option.min; n <= option.max + 1e-9 && values.length < 16; n += step) values.push(Number(n.toFixed(3)));
  }
  return values.length ? { option, values } : null;
}

export class AnimatePop {
  readonly pop: PickPop;

  private readonly pick: HTMLSelectElement;
  private readonly prompt: HTMLTextAreaElement;
  private readonly length: HTMLSelectElement;
  private readonly lengthRow: HTMLElement;
  private readonly note: HTMLElement;
  private readonly go: HTMLButtonElement;
  private busy = false;

  constructor(private readonly ctx: SceneContext, private readonly store: ShotStore, private readonly anchor: HTMLElement, private readonly shot: () => Shot | undefined) {
    this.pop = new PickPop({ anchor, label: 'Animate this still', className: 'fc-shot-an-pop', prefer: 'up', onOpen: () => this.paint() });
    this.pop.el.innerHTML =
      `<div class="fc-shot-an"><label class="fc-shot-an-row"><span data-en="Video model">${t('Video model')}</span><select class="fc-select fc-shot-an-model"></select></label>` +
      `<label class="fc-shot-an-row"><span data-en="What happens">${t('What happens')}</span><textarea class="fc-shot-an-prompt" rows="3" spellcheck="true"></textarea></label>` +
      `<label class="fc-shot-an-row fc-shot-an-len"><span data-en="Length">${t('Length')}</span><select class="fc-select fc-shot-an-dur"></select></label>` +
      `<p class="fc-shot-an-note" hidden></p>` +
      `<div class="fc-shot-an-foot"><button class="cv-btn fc-shot-an-cancel" type="button" data-en="Cancel">${t('Cancel')}</button>` +
      `<button class="cv-btn fc-shot-go fc-shot-an-go" type="button" data-en="Animate">${t('Animate')}</button></div></div>`;
    this.pick = q<HTMLSelectElement>(this.pop.el, '.fc-shot-an-model');
    this.prompt = q<HTMLTextAreaElement>(this.pop.el, '.fc-shot-an-prompt');
    this.length = q<HTMLSelectElement>(this.pop.el, '.fc-shot-an-dur');
    this.lengthRow = q(this.pop.el, '.fc-shot-an-len');
    this.note = q(this.pop.el, '.fc-shot-an-note');
    this.go = q<HTMLButtonElement>(this.pop.el, '.fc-shot-an-go');
    relabel(this.pop.el);
    this.pick.addEventListener('change', () => {
      writeModel(this.pick.value);
      this.paintLength();
    });
    q(this.pop.el, '.fc-shot-an-cancel').addEventListener('click', () => this.pop.close(true));
    this.go.addEventListener('click', () => void this.send());
    this.prompt.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void this.send();
      }
    });
    models.on('change', () => {
      if (this.pop.isOpen) this.paint();
    });
    onLanguage(() => relabel(this.pop.el));
  }

  toggle(): void {
    this.pop.toggle(() => this.prompt);
  }

  dispose(): void {
    this.pop.close();
    this.pop.el.remove();
  }

  private current(): WindowModel | undefined {
    return models.get(this.pick.value);
  }

  private paint(): void {
    const list = videoModels();
    const want = readModel() || models.defaultFor('video') || '';
    const chosen = list.find((m) => m.id === this.pick.value) ?? list.find((m) => m.id === want) ?? list.find((m) => m.available) ?? list[0];
    this.pick.replaceChildren(
      ...list.map((m) => {
        const o = document.createElement('option');
        o.value = m.id;
        o.textContent = m.available ? m.label : `${m.label} (${t('needs a key')})`;
        return o;
      }),
    );
    if (chosen) this.pick.value = chosen.id;
    const shot = this.shot();
    if (shot && this.prompt.dataset.for !== shot.id) {
      this.prompt.value = shot.prompt || this.ctx.store.doc.prompt;
      this.prompt.dataset.for = shot.id;
    }
    setText(this.note, list.length ? '' : models.ready ? t('No video model takes a start frame.') : t('The models are still loading.'));
    setHidden(this.note, list.length > 0);
    this.paintLength();
  }

  private paintLength(): void {
    const model = this.current();
    const d = model ? durations(model) : null;
    setHidden(this.lengthRow, !d);
    if (!d) return;
    const keep = this.length.value;
    this.length.replaceChildren(
      ...d.values.map((v) => {
        const o = document.createElement('option');
        o.value = String(v);
        o.textContent = `${v} s`;
        return o;
      }),
    );
    const def = d.option.default !== undefined ? String(d.option.default) : '';
    const pick = [keep, def].find((v) => v && d.values.some((n) => String(n) === v));
    this.length.value = pick ?? String(d.values[0]);
  }

  private async send(): Promise<void> {
    const shot = this.shot();
    const model = this.current();
    if (this.busy || !shot || !shot.media || !model) return;
    if (!model.available) {
      needKey(model);
      return;
    }
    const prompt = this.prompt.value.trim();
    if (models.promptNeed(model, { startFrame: 1 }) === 'required' && prompt === '') {
      toast(t('Write what happens in the clip first.'), 'info', { key: 'scene-shot-animate-prompt' });
      this.prompt.focus();
      return;
    }
    const wanted: Record<string, unknown> = {};
    const d = durations(model);
    if (d && this.length.value) wanted.durationSec = Number(this.length.value);
    const fit = fitAspect(model, this.ctx.store.doc.aspect);
    if (fit) wanted.aspectRatio = fit;
    const options = models.reconcile(model, wanted);
    const missing = models.missing(model, options);
    if (missing.length) {
      toast(t('This model needs more settings than the scene bar offers: {options}.').replace('{options}', missing.join(', ')), 'warning', { key: 'scene-shot-animate-missing' });
      return;
    }
    const req: GenerateRequest = { model: model.id, page: 'video', prompt, options, media: { startFrame: shot.media.id }, strategy: null, subscriberId: 'scene' };
    this.busy = true;
    this.go.setAttribute('aria-disabled', 'true');
    try {
      const out = await sendPlanned(model, req);
      if (!out) return;
      writeModel(model.id);
      this.store.begin('video', out.jobs, { prompt, modelId: model.id, sourceId: shot.media.id, ratio: shot.ratio });
      this.pop.close(true);
    } finally {
      this.busy = false;
      this.go.removeAttribute('aria-disabled');
    }
  }
}
