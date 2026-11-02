import '../../../styles/scene-make.css';
import { models } from '../../../engine/models';
import type { Media } from '../../../io/api';
import { t } from '../../i18n';
import { toast } from '../../toasts';
import type { SceneContext } from '../context';
import { importFrame } from '../generate/frame';
import { MakeDialog } from './dialog';
import { Tracker } from './tracker';
import type { MakeKind, MakeSpec } from './types';

export type { MakeKind, MakeSpec } from './types';

interface Maker {
  tracker: Tracker;
  dialog: MakeDialog;
}

const makers = new WeakMap<SceneContext, Maker>();

async function run(ctx: SceneContext, tracker: Tracker, spec: MakeSpec): Promise<boolean> {
  const model = models.get(spec.modelId);
  if (!model) return false;
  let ready = spec;
  if (spec.fromFrame) {
    try {
      const frame = await importFrame(ctx, true);
      ready = { ...spec, picture: frame };
    } catch (err) {
      toast(err instanceof Error && err.message ? err.message : t('The scene frame could not be captured.'), 'error', { key: 'scene-make-frame' });
      return false;
    }
  }
  return tracker.start(ready, model);
}

function maker(ctx: SceneContext): Maker {
  let m = makers.get(ctx);
  if (!m) {
    const tracker = new Tracker(ctx);
    const dialog = new MakeDialog(ctx, (spec) => run(ctx, tracker, spec));
    m = { tracker, dialog };
    makers.set(ctx, m);
  }
  return m;
}

export function openMake(ctx: SceneContext, kind: MakeKind, preset: { prompt?: string; picture?: Media } = {}): void {
  if (ctx.editor.mode !== 'build') return;
  maker(ctx).dialog.open(kind, preset);
}

export function closeMake(ctx: SceneContext): void {
  makers.get(ctx)?.dialog.close(false);
}

export function makeRunning(ctx: SceneContext): number {
  return makers.get(ctx)?.tracker.running ?? 0;
}

export function cancelMake(ctx: SceneContext): void {
  makers.get(ctx)?.tracker.cancelAll();
}
