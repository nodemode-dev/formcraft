import { el, setAttr, setClass, setHidden } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import { setInset } from '../chrome/insets';
import type { SceneContext } from '../context';
import { onLayout, patchLayout, sceneLayout } from '../panels/dock';

export function mountLayout(ctx: SceneContext, root: HTMLElement, bar: HTMLElement): void {
  setInset(ctx, 'shot', null);
  const fold = el<HTMLButtonElement>(
    `<button class="fc-shot-fold" type="button"><span data-k="in">${icon('chevronDown', 14)}</span><span data-k="out" hidden>${icon('chevronUp', 14)}</span></button>`,
  );
  bar.prepend(fold);
  const paint = (): void => {
    const small = sceneLayout().shotSmall;
    setClass(root, 'is-small', small);
    setHidden(fold.querySelector('[data-k="in"]') as HTMLElement, small);
    setHidden(fold.querySelector('[data-k="out"]') as HTMLElement, !small);
    const text = t(small ? 'Show all shot settings' : 'Fold the shot box to one line');
    setAttr(fold, 'aria-label', text);
    setAttr(fold, 'title', text);
    setAttr(fold, 'aria-expanded', String(!small));
  };
  fold.addEventListener('click', () => patchLayout({ shotSmall: !sceneLayout().shotSmall }));
  onLayout(paint);
  paint();
}
