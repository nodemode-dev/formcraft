import type { CreatePageId } from '../../engine/prompt-store';
import { escapeHtml, q, setText } from '../dom';
import { onLanguage, relabel, t } from '../i18n';
import { PickPop } from '../prompt/pick-pop';
import { loadPrefs, onPrefs } from '../prefs';

interface Tip {
  head: string;
  body: string;
}

const TIPS: Record<CreatePageId, Tip[]> = {
  image: [
    { head: 'What this page does', body: 'Write what you want to see, pick a model and press Generate. A run can return several images at once.' },
    { head: 'References', body: 'Add pictures with the plus card, by dropping or pasting files, or from the library. Type @ in the prompt to point at one by name.' },
    { head: 'Results', body: 'Finished images appear in the feed above and are saved to your library. Recreate on a card brings back its prompt and settings.' },
  ],
  video: [
    { head: 'What this page does', body: 'Describe the motion and press Generate. Many models can also start from a picture you add as the first frame.' },
    { head: 'References', body: 'Keyframes use a first and a last frame. References steer the subject or style. When a model offers both, a switch appears beside it.' },
    { head: 'Results', body: 'A clip can take a while, so its card shows the state and the usual time. Finished videos are saved to your library.' },
  ],
  audio: [
    { head: 'What this page does', body: 'Describe a song or a sound and press Generate. Some models also take lyrics or a style in the options row.' },
    { head: 'References', body: 'Where a model accepts it, add an audio clip or one picture with the plus card, or drop the file onto the box.' },
    { head: 'Results', body: 'Finished audio plays in the feed and is saved to your library.' },
  ],
  object: [
    { head: 'What this page does', body: 'Describe an object or add a picture of it, choose a model and press Generate. Many models work from text alone; some need a picture.' },
    { head: 'References', body: 'Add a picture with the plus card, by dropping or pasting a file, or from the library. A model that takes extra views accepts them after the first image.' },
    { head: 'Results', body: 'A model can take a minute or two. Finished objects are saved to your library and open in a viewer you can orbit. Download saves the file the provider returned.' },
  ],
  world: [
    { head: 'What this page does', body: 'Describe a place, or add pictures of it, and press Generate. World Labs builds a 3D scene you can look around in. The prompt is optional when you add pictures.' },
    { head: 'References', body: 'Add up to 4 pictures. Turn on Auto layout under More to use up to 8. A single picture works too.' },
    { head: 'Results', body: 'A world can take a few minutes. Finished worlds are saved to your library and open in a viewer you can orbit. Download saves the splat file.' },
  ],
};

const COST_NOTE = 'The figure beside Generate is an estimate; click it to see how it is made up.';

function enterBody(on: boolean): string {
  return on
    ? t('Enter starts the run and Shift+Enter adds a line. Change this in Preferences, General.')
    : t('Enter adds a line and the Generate button starts the run. Turn on Press Enter to generate in Preferences, General to use the key instead.');
}

function item(head: string, body: string | null): string {
  const attr = body === null ? ' data-k="enter"' : ` data-en="${escapeHtml(body)}"`;
  return `<li class="fc-help-i"><span class="fc-help-h" data-en="${escapeHtml(head)}"></span><span class="fc-help-b"${attr}></span></li>`;
}

export class HelpView {
  readonly pop: PickPop;
  private readonly enter: HTMLElement;

  constructor(anchor: HTMLElement, page: CreatePageId) {
    this.pop = new PickPop({ anchor, label: 'Tips for this page', className: 'fc-help-pop', prefer: 'up', align: 'end', onOpen: () => this.paint() });
    const tips = TIPS[page];
    const items = [item(tips[0].head, tips[0].body), item(tips[1].head, tips[1].body), item('Enter key', null), item(tips[2].head, `${tips[2].body} ${COST_NOTE}`)].join('');
    this.pop.el.innerHTML = `<div class="fc-help"><span class="fc-pop-title" data-en="Tips for this page"></span><ul class="fc-help-list">${items}</ul></div>`;
    relabel(this.pop.el);
    this.enter = q(this.pop.el, '[data-k="enter"]');
    anchor.addEventListener('click', () => this.pop.toggle());
    onPrefs(() => this.paint());
    onLanguage(() => {
      relabel(this.pop.el);
      this.paint();
    });
  }

  private paint(): void {
    setText(this.enter, enterBody(loadPrefs().enterToGenerate));
  }
}
