import type { Media } from '../../../io/api';
import { el, setAttr, setClass, setHidden } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import type { SceneContext } from '../context';
import { Memory } from './memory';
import { GeneratePanel } from './panel';
import { PreviewBox } from './preview';
import { readSaved, writeSaved } from './saved';

const mounted = new WeakMap<SceneContext, Memory>();

export function mountGenerate(ctx: SceneContext): void {
  if (mounted.has(ctx)) return;
  const memory = new Memory(ctx);
  mounted.set(ctx, memory);
  const panel = new GeneratePanel(ctx, memory);
  const preview = new PreviewBox(ctx, memory);
  const toggle = el<HTMLButtonElement>(
    `<button class="fc-gen-toggle" type="button" aria-pressed="false" aria-expanded="false" aria-controls="${panel.el.id}" aria-haspopup="dialog">` +
      `${icon('image', 16)}<span data-en="Generate">${t('Generate')}</span></button>`,
  );
  ctx.slots['top-right'].append(toggle);
  ctx.slots.modal.prepend(panel.el);
  ctx.slots['bottom-right'].append(preview.el);

  let wanted = readSaved().open;
  const sync = (): void => {
    const build = ctx.editor.mode === 'build';
    const on = build && wanted;
    setHidden(toggle, !build);
    setAttr(toggle, 'aria-pressed', String(on));
    setAttr(toggle, 'aria-expanded', String(on));
    setClass(toggle, 'is-on', on);
    panel.show(on);
  };
  const set = (on: boolean, focus: boolean): void => {
    wanted = on;
    writeSaved({ open: on });
    sync();
    if (on && focus) panel.focus();
    else if (!on && focus) toggle.focus();
  };

  toggle.addEventListener('click', () => set(!wanted, true));
  panel.el.addEventListener('fc-gen-close', () => set(false, panel.el.contains(document.activeElement)));
  ctx.editor.on('mode', sync);
  onLanguage(() => relabel(toggle));
  sync();
}

export function showPreview(ctx: SceneContext, media: Media): void {
  mounted.get(ctx)?.show(media);
}
