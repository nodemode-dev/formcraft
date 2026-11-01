import { Dialog } from '../dialogs';
import { el } from '../dom';
import '../../styles/prompt.css';

export interface FullscreenParts {
  editor: HTMLElement;
  bar: HTMLElement;
  foot: HTMLElement;
}

export class FullscreenEditor extends Dialog {
  readonly deckSpot = el('<div class="fc-pbfs-deck"></div>');

  constructor(parts: FullscreenParts) {
    super('Prompt', 1120);
    this.frame.classList.add('fc-pbfs');
    this.body.classList.add('fc-pbfs-body');
    this.body.append(this.deckSpot, parts.editor, parts.bar, parts.foot);
  }
}
