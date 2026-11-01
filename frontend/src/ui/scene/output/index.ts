import '../../../styles/scene-output.css';
import { t } from '../../i18n';
import { filesFor } from '../chrome';
import { DEFAULT_NAME } from '../chrome/files';
import type { SceneContext } from '../context';
import { OutputController, type OutputApi } from './controller';
import { setSceneNameSource } from './names';

export { setSceneNameSource } from './names';
export type { OutputApi } from './controller';

export function mountOutput(ctx: SceneContext): OutputApi {
  setSceneNameSource(() => {
    const name = filesFor(ctx).name.trim();
    return name === DEFAULT_NAME || name === t(DEFAULT_NAME) ? null : name;
  });
  const output = new OutputController(ctx);
  output.mount();
  return output;
}
