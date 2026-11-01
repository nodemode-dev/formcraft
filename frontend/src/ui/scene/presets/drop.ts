import type { Media } from '../../../io/api';
import { clipsOf, extOf, importModelFile, patchMediaMeta, roleOf, swapExt, type MediaMeta, type MediaRole, type MetaMedia } from '../../../io/api-media-meta';
import { delayedIndicator } from '../../dom';
import { t } from '../../i18n';
import { importMediaFiles } from '../../importer';
import { fbxToGlb, probeGltf, type ModelProbe } from '../../viewers/fbx-convert';
import { clipCardHandlers } from '../anims';
import type { SceneContext } from '../context';
import { spotInFront, spotUnder } from './place';
import { addMedia, placeable } from './sources';

const MODEL_FILES = new Set(['glb', 'gltf', 'fbx']);

interface Brought {
  place: MetaMedia[];
  clips: MetaMedia[];
}

function guessRole(p: ModelProbe): MediaRole {
  if (p.clips.length > 0 && p.meshes === 0) return 'animation';
  if (p.skinned && p.humanoid) return 'character';
  return 'object';
}

async function bringModel(file: File): Promise<MetaMedia> {
  let probe: ModelProbe | null = null;
  let glb: Blob | null = null;
  if (extOf(file.name) === 'fbx') {
    const made = await fbxToGlb(file);
    glb = made.glb;
    probe = made;
  } else {
    probe = await probeGltf(file).catch(() => null);
  }
  const meta: MediaMeta = probe ? { clips: probe.clips, rig: probe.rig } : {};
  let original: MetaMedia | null = null;
  if (glb) {
    original = await importModelFile(file, file.name, { hidden: true });
    meta.sourceId = original.id;
  }
  const item = await importModelFile(glb ?? file, glb ? swapExt(file.name, 'glb') : file.name, { hidden: false });
  if (!probe) return item;
  const role = guessRole(probe);
  const saved = await patchMediaMeta(item.id, { role, meta }).catch(() => ({ ...item, role, meta }));
  if (original) await patchMediaMeta(original.id, { role, meta: { glbId: item.id } }).catch(() => undefined);
  return saved;
}

async function bringModels(ctx: SceneContext, files: File[]): Promise<Brought> {
  const out: Brought = { place: [], clips: [] };
  if (!files.length) return out;
  let dismiss: (() => void) | null = null;
  const stop = delayedIndicator(
    () => {
      dismiss = ctx.toast(t('Adding to the library...'), 'info', { key: 'scene-drop-busy', ms: 0 });
    },
    () => {
      dismiss?.();
      dismiss = null;
    },
  );
  try {
    for (const file of files) {
      try {
        const media = await bringModel(file);
        (roleOf(media) === 'animation' ? out.clips : out.place).push(media);
      } catch (err) {
        const reason = err instanceof Error && err.message ? t(err.message) : t('This file could not be added.');
        ctx.toast(`${file.name}: ${reason}`, 'error', { key: `scene-drop-model:${file.name}` });
      }
    }
  } finally {
    stop();
  }
  return out;
}

function offerClips(ctx: SceneContext, clips: readonly MetaMedia[]): void {
  if (!clips.length) return;
  if (!ctx.store.selected) {
    ctx.toast(t('Animations are not placed as objects. Select a rigged character and drop again, or add them from the Animations library.'), 'info', { key: 'scene-drop-anim' });
    return;
  }
  for (const media of clips) {
    const base = media.name.replace(/\.[a-z0-9]{1,8}$/i, '').trim() || media.id;
    const list = clipsOf(media);
    const name = list.length > 1 ? `${base} / ${list[0].name}` : base;
    clipCardHandlers(ctx, { $media: media.id, clip: 0 }, name).click();
  }
}

export async function dropFiles(ctx: SceneContext, files: File[], clientX: number, clientY: number): Promise<string[]> {
  if (!files.length) return [];
  const over = document.elementFromPoint(clientX, clientY) === ctx.view.canvas;
  const spot = over ? spotUnder(ctx, clientX, clientY) : spotInFront(ctx);
  const rest = files.filter((f) => !MODEL_FILES.has(extOf(f.name)));
  const others = rest.length ? await importMediaFiles(rest) : [];
  const made = await bringModels(ctx, files.filter((f) => MODEL_FILES.has(extOf(f.name))));
  const items: Media[] = [...others, ...made.place];
  if (items.length && !placeable(items).length && !made.clips.length) {
    ctx.toast(t('Only 3D models, worlds, images and videos can be placed in a scene.'), 'warning', { key: 'scene-drop' });
    return [];
  }
  const ids = addMedia(ctx, items, spot);
  offerClips(ctx, made.clips);
  return ids;
}
