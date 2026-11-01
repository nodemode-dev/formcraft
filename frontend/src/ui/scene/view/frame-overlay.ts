import { el, setClass, setStyleVar, setText } from '../../dom';
import type { Rect } from './framing';

export class FrameOverlay {
  readonly root: HTMLElement;

  private readonly box: HTMLElement;
  private readonly label: HTMLElement;
  private last: Rect | null = null;
  private on = false;

  constructor(parent: HTMLElement) {
    this.root = el(
      '<div class="fc-sc-frame" hidden aria-hidden="true">' +
        '<div class="fc-sc-frame-box"><i class="fc-sc-third" data-at="v1"></i><i class="fc-sc-third" data-at="v2"></i><i class="fc-sc-third" data-at="h1"></i><i class="fc-sc-third" data-at="h2"></i>' +
        '<span class="fc-sc-frame-focal"></span></div></div>',
    );
    this.box = this.root.querySelector('.fc-sc-frame-box') as HTMLElement;
    this.label = this.root.querySelector('.fc-sc-frame-focal') as HTMLElement;
    parent.append(this.root);
  }

  show(rect: Rect | null, focal: number): void {
    if (!rect) {
      if (this.on) {
        this.on = false;
        this.root.hidden = true;
      }
      return;
    }
    const last = this.last;
    if (!last || last.x !== rect.x || last.y !== rect.y || last.width !== rect.width || last.height !== rect.height) {
      this.last = { ...rect };
      setStyleVar(this.box, 'left', `${rect.x}px`);
      setStyleVar(this.box, 'top', `${rect.y}px`);
      setStyleVar(this.box, 'width', `${rect.width}px`);
      setStyleVar(this.box, 'height', `${rect.height}px`);
    }
    setText(this.label, `${Math.round(focal * 10) / 10} mm`);
    if (!this.on) {
      this.on = true;
      this.root.hidden = false;
    }
  }

  setRecord(record: boolean): void {
    setClass(this.root, 'is-record', record);
  }

  dispose(): void {
    this.root.remove();
  }
}
