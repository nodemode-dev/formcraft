import { shortcuts } from '../../../engine/shortcuts';
import { el, q, setAttr, setClass, setDisabled, setHidden, setText, setTitle } from '../../dom';
import { icon } from '../../icons';
import { t } from '../../i18n';
import type { OutputKind } from './types';

const PASSES_KEY = 'formcraft.sceneStillPasses';

function readPasses(): boolean {
  try {
    return localStorage.getItem(PASSES_KEY) === '1';
  } catch {
    return false;
  }
}

function writePasses(on: boolean): void {
  try {
    localStorage.setItem(PASSES_KEY, on ? '1' : '0');
  } catch {
    return;
  }
}

export interface ControlsHooks {
  capture(): void;
  record(): void;
}

export interface ControlsState {
  readonly visible: boolean;
  readonly running: OutputKind | null;
  readonly recordNote: string | null;
}

export class Controls {
  readonly root: HTMLElement;
  private readonly capture: HTMLButtonElement;
  private readonly record: HTMLButtonElement;
  private readonly captureKey: HTMLElement;
  private readonly recordKey: HTMLElement;
  private readonly passes: HTMLButtonElement;
  private passesOn = readPasses();

  constructor(slot: HTMLElement, hooks: ControlsHooks) {
    this.root = el(
      `<div class="fc-so-bar" role="group" hidden>` +
        `<button class="fc-so-btn" type="button" data-kind="capture"><span class="fc-so-ico">${icon('outShutter', 16)}</span><span class="fc-so-label" data-en="Capture">${t('Capture')}</span><kbd class="fc-cap"></kbd></button>` +
        `<button class="fc-so-btn" type="button" data-kind="record"><span class="fc-so-ico">${icon('outRecord', 16)}</span><span class="fc-so-label" data-en="Record">${t('Record')}</span><kbd class="fc-cap"></kbd></button>` +
        `<button class="fc-so-opt" type="button" role="switch" aria-checked="false" data-opt="passes"><span class="fc-so-tick">${icon('check', 12)}</span><span data-en="Also save depth and mask">${t('Also save depth and mask')}</span></button>` +
        `</div>`,
    );
    setAttr(this.root, 'aria-label', t('Output'));
    this.capture = q(this.root, '[data-kind="capture"]');
    this.record = q(this.root, '[data-kind="record"]');
    this.captureKey = q(this.capture, 'kbd');
    this.recordKey = q(this.record, 'kbd');
    this.passes = q(this.root, '[data-opt="passes"]');
    setAttr(this.passes, 'aria-checked', this.passesOn ? 'true' : 'false');
    setTitle(this.passes, t('Also save a grey depth pass and a black and white mask to the library: images with a still, videos with a recording'));
    this.passes.addEventListener('click', () => {
      this.passesOn = !this.passesOn;
      setAttr(this.passes, 'aria-checked', this.passesOn ? 'true' : 'false');
      writePasses(this.passesOn);
    });
    this.capture.addEventListener('click', () => hooks.capture());
    this.record.addEventListener('click', () => hooks.record());
    shortcuts.on('change', () => this.keys());
    this.keys();
    slot.appendChild(this.root);
  }

  private keys(): void {
    setText(this.captureKey, shortcuts.label('scene.capture'));
    setText(this.recordKey, shortcuts.label('scene.record'));
  }

  get withPasses(): boolean {
    return this.passesOn;
  }

  paint(state: ControlsState): void {
    setHidden(this.root, !state.visible);
    const busy = state.running !== null;
    setDisabled(this.passes, busy);
    setDisabled(this.capture, busy);
    setAttr(this.capture, 'aria-busy', state.running === 'still' ? 'true' : null);
    setClass(this.capture, 'is-active', state.running === 'still');
    setTitle(this.capture, t('Take a still of the camera view'));
    const off = state.recordNote !== null;
    setDisabled(this.record, busy);
    setAttr(this.record, 'aria-busy', state.running === 'video' ? 'true' : null);
    setAttr(this.record, 'aria-disabled', off ? 'true' : null);
    setClass(this.record, 'is-off', off);
    setClass(this.record, 'is-active', state.running === 'video');
    setTitle(this.record, state.recordNote ?? t('Render the timeline to video'));
  }
}
