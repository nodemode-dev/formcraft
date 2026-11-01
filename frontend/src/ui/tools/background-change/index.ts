import { jobs } from '../../../engine/jobs';
import { ApiError, getJob, type Job } from '../../../io/api';
import { el, q, setAttr, setClass, setHidden } from '../../dom';
import { icon } from '../../icons';
import { onLanguage, relabel, t } from '../../i18n';
import { toast } from '../../toasts';
import { trackJob, untrackJob } from '../tool-shell';
import { CardList } from './cards';
import { ExamplesView } from './examples';
import { PromptBox } from './prompt-box';
import { settings, vfx, type VfxEntry, type VfxTab } from './store';
import '../../../styles/tools-vfx.css';

class BackgroundChange {
  private readonly root: HTMLElement;
  private readonly tabs: Record<VfxTab, HTMLButtonElement>;
  private readonly panels: Record<VfxTab, HTMLElement>;
  private readonly empty: HTMLElement;
  private readonly cards: CardList;
  private readonly box = new PromptBox();
  private readonly examples = new ExamplesView();

  constructor(host: HTMLElement) {
    this.root = el(
      `<div class="fc-vfx" data-tool="background-change">` +
        `<header class="fc-vfx-head"><div class="fc-vfx-id"><span class="fc-vfx-mark">${icon('backgroundChange', 16)}</span><h2 class="fc-vfx-title" data-en="Background change">Background change</h2></div>` +
        `<div class="fc-vfx-tabs" role="tablist" data-en-title="Background change">` +
        `<button class="fc-vfx-tab" type="button" role="tab" id="fc-vfx-tab-history" aria-controls="fc-vfx-panel-history" data-tab="history" data-en="History">History</button>` +
        `<button class="fc-vfx-tab" type="button" role="tab" id="fc-vfx-tab-examples" aria-controls="fc-vfx-panel-examples" data-tab="examples" data-en="Examples">Examples</button></div>` +
        `<span class="fc-vfx-head-end"></span></header>` +
        `<div class="fc-vfx-body">` +
        `<section class="fc-vfx-panel" role="tabpanel" id="fc-vfx-panel-history" aria-labelledby="fc-vfx-tab-history" data-panel="history">` +
        `<div class="fc-vfx-empty"><span class="fc-vfx-empty-mark">${icon('backgroundChange', 28)}</span>` +
        `<h3 class="fc-vfx-empty-title" data-en="Nothing here yet">Nothing here yet</h3>` +
        `<p class="fc-vfx-empty-note" data-en="Add a source video and a reference image below, then press Generate. Your results collect here. The Examples tab has four setups to start from.">Add a source video and a reference image below, then press Generate. Your results collect here. The Examples tab has four setups to start from.</p></div>` +
        `</section>` +
        `<section class="fc-vfx-panel" role="tabpanel" id="fc-vfx-panel-examples" aria-labelledby="fc-vfx-tab-examples" data-panel="examples" hidden></section></div>` +
        `<div class="fc-vfx-dock"></div></div>`,
    );
    this.tabs = { history: q(this.root, '[data-tab="history"]'), examples: q(this.root, '[data-tab="examples"]') };
    this.panels = { history: q(this.root, '[data-panel="history"]'), examples: q(this.root, '[data-panel="examples"]') };
    this.empty = q(this.root, '.fc-vfx-empty');
    this.cards = new CardList({ retry: (e) => void this.tryThis(e), dismiss: (e) => void this.dismiss(e) });
    this.panels.history.append(this.cards.el);
    this.panels.examples.append(this.examples.el);
    q(this.root, '.fc-vfx-dock').append(this.box.el);

    this.box.onSubmitted = ({ entry, job }) => {
      vfx.add(entry);
      this.show('history');
      this.follow(entry, job);
    };
    this.examples.onUse = (ex, media) => {
      this.box.setSource(media.clip);
      this.box.setReference(media.ref);
      this.box.setPrompt(ex.prompt);
      toast(t('The example is in the prompt box.'), 'success', { key: 'vfx-example-ok' });
    };

    for (const tab of Object.keys(this.tabs) as VfxTab[]) {
      this.tabs[tab].addEventListener('click', () => this.show(tab));
    }
    q(this.root, '.fc-vfx-tabs').addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const next: VfxTab = e.key === 'ArrowRight' ? 'examples' : 'history';
      this.show(next);
      this.tabs[next].focus();
    });
    vfx.on(() => this.paintCards());

    relabel(this.root);
    onLanguage(() => {
      relabel(this.root);
      this.paintCards();
    });
    host.replaceChildren(this.root);
    this.show(settings.tab(), false);
    this.paintCards();
    this.resume();
  }

  private show(tab: VfxTab, save = true): void {
    for (const k of Object.keys(this.tabs) as VfxTab[]) {
      const on = k === tab;
      setAttr(this.tabs[k], 'aria-selected', String(on));
      setAttr(this.tabs[k], 'tabindex', on ? '0' : '-1');
      setClass(this.tabs[k], 'is-on', on);
      setHidden(this.panels[k], !on);
    }
    if (save) settings.setTab(tab);
  }

  private paintCards(): void {
    const list = vfx.entries();
    setHidden(this.empty, list.length > 0);
    setHidden(this.cards.el, list.length === 0);
    this.cards.set(list);
  }

  private follow(entry: VfxEntry, job: Job): void {
    trackJob(job, {
      done: (_j, media) => {
        const first = media.find((m) => m.kind === 'video') ?? media[0];
        if (!vfx.get(entry.id)) return;
        vfx.patch(entry.id, first ? { status: 'complete', resultId: first.id, error: null } : { status: 'failed', error: t('The provider returned no file.') });
      },
      fail: (j, message) => {
        if (vfx.get(entry.id)) vfx.patch(entry.id, { status: 'failed', error: j.status === 'cancelled' ? t('The run was cancelled.') : message });
      },
    });
  }

  private resume(): void {
    for (const entry of vfx.entries()) {
      if (entry.status !== 'pending' || !entry.jobId) {
        if (entry.status === 'pending') vfx.patch(entry.id, { status: 'failed', error: t('The run did not finish.') });
        continue;
      }
      const id = entry.jobId;
      const known = jobs.get(id);
      if (known) {
        this.follow(entry, known);
        continue;
      }
      getJob(id)
        .then((job) => this.follow(entry, job))
        .catch((err: unknown) => {
          if (!vfx.get(entry.id)) return;
          const gone = err instanceof ApiError && err.status === 404;
          if (gone) vfx.patch(entry.id, { status: 'failed', error: t('The engine no longer knows this run.') });
        });
    }
  }

  private async tryThis(entry: VfxEntry): Promise<void> {
    await this.box.load(entry.sourceId, entry.referenceId, entry.prompt, entry.model, entry.options);
    toast(t('The inputs are back in the prompt box.'), 'info', { key: 'vfx-try' });
  }

  private async dismiss(entry: VfxEntry): Promise<void> {
    vfx.remove(entry.id);
    if (entry.status === 'pending' && entry.jobId) {
      untrackJob(entry.jobId);
      try {
        await jobs.cancel(entry.jobId);
      } catch {
        return;
      }
    }
  }
}

let mounted = false;

export function mountBackgroundChange(host: HTMLElement): void {
  if (mounted) return;
  mounted = true;
  new BackgroundChange(host);
}
