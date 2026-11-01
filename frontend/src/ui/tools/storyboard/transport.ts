import { shortcuts } from '../../../engine/shortcuts';
import { el, q, setAttr, setDisabled, setHtml, setText } from '../../dom';
import { onLanguage, t } from '../../i18n';
import { icon } from '../../icons';
import { formatClock } from './model';
import type { Store } from './store';

export const TRANSPORT_IDS = {
  play: 'storyboard-play',
  previous: 'storyboard-previous',
  next: 'storyboard-next',
  start: 'storyboard-start',
  end: 'storyboard-end',
} as const;

type Act = keyof typeof TRANSPORT_IDS;

const LABELS: Record<Act, string> = {
  start: 'Jump to start',
  previous: 'Previous shot',
  play: 'Play',
  next: 'Next shot',
  end: 'Jump to end',
};

const ICONS: Record<Act, string> = { start: 'sbSkipStart', previous: 'sbStepBack', play: 'play', next: 'sbStepForward', end: 'sbSkipEnd' };

export class Transport {
  readonly el: HTMLElement;
  private readonly buttons = new Map<Act, HTMLButtonElement>();
  private readonly shot: HTMLElement;
  private readonly now: HTMLElement;
  private readonly total: HTMLElement;

  constructor(private readonly store: Store) {
    const keys = (Object.keys(LABELS) as Act[])
      .map((a) => `<button class="fc-sb-tp-btn${a === 'play' ? ' is-play' : ''}" type="button" data-act="${a}">${icon(ICONS[a], a === 'play' ? 20 : 18)}</button>`)
      .join('');
    this.el = el(
      `<footer class="fc-sb-tp"><div class="fc-sb-tp-l"><span class="fc-sb-tp-shot"></span></div>` +
        `<div class="fc-sb-tp-c">${keys}</div>` +
        `<div class="fc-sb-tp-r"><span class="fc-sb-tp-now"></span><span class="fc-sb-tp-sep">/</span><span class="fc-sb-tp-total"></span></div></footer>`,
    );
    for (const b of Array.from(this.el.querySelectorAll<HTMLButtonElement>('[data-act]'))) this.buttons.set(b.dataset.act as Act, b);
    this.shot = q(this.el, '.fc-sb-tp-shot');
    this.now = q(this.el, '.fc-sb-tp-now');
    this.total = q(this.el, '.fc-sb-tp-total');
    this.el.addEventListener('click', (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('[data-act]') : null;
      if (b) this.run(b.dataset.act as Act);
    });
    store.on('head', () => this.clock());
    store.on('select', () => this.paintShot());
    store.on('play', () => this.paintPlay());
    store.on('reset', () => this.paintAll());
    store.on('shots', (kind) => {
      if (kind === 'structure' || kind === 'duration') this.paintAll();
    });
    shortcuts.on('change', () => this.hints());
    onLanguage(() => this.paintAll());
    this.paintAll();
  }

  run(act: Act): void {
    const s = this.store;
    if (act === 'play') s.toggle();
    else if (act === 'previous') s.previous();
    else if (act === 'next') s.next();
    else if (act === 'start') s.toStart();
    else s.toEnd();
  }

  private paintAll(): void {
    const empty = !this.store.shots.length;
    for (const b of this.buttons.values()) setDisabled(b, empty);
    this.paintShot();
    this.paintPlay();
    this.clock();
    this.hints();
  }

  private paintShot(): void {
    const n = this.store.shots.length;
    const at = this.store.index;
    setText(this.shot, n && at >= 0 ? t('Shot {n} of {total}').replace('{n}', String(at + 1)).replace('{total}', String(n)) : t('No shots'));
  }

  private paintPlay(): void {
    const playing = this.store.playing;
    const b = this.buttons.get('play');
    if (b) setHtml(b, icon(playing ? 'pause' : 'play', 20), playing ? 'pause' : 'play');
    this.hints();
  }

  private clock(): void {
    setText(this.now, formatClock(this.store.playhead));
    setText(this.total, formatClock(this.store.total));
  }

  private hints(): void {
    for (const [act, b] of this.buttons) {
      const name = act === 'play' && this.store.playing ? 'Pause' : LABELS[act];
      const keys = shortcuts.label(TRANSPORT_IDS[act]);
      const text = keys ? `${t(name)} (${keys})` : t(name);
      setAttr(b, 'title', text);
      setAttr(b, 'aria-label', t(name));
    }
  }
}
