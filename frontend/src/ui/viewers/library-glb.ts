import { getMedia, mediaFileUrl, type Media } from '../../io/api';
import { importModelFile, metaOf, patchMediaMeta, swapExt, type MetaMedia } from '../../io/api-media-meta';
import { download } from './download';
import { convertToGlb, type Convertible } from './fbx-convert';

export async function libraryGlb(media: Media, format: Convertible): Promise<MetaMedia> {
  const known = metaOf(media as MetaMedia).glbId;
  if (typeof known === 'string' && known !== '') {
    const kept = await getMedia(known).catch(() => null);
    if (kept && kept.kind === 'model') return kept as MetaMedia;
  }
  const bytes = await download(mediaFileUrl(media.id), () => undefined, new AbortController().signal);
  const made = await convertToGlb(bytes, format);
  const item = await importModelFile(made.glb, swapExt(media.name, 'glb'), { hidden: false });
  const saved = await patchMediaMeta(item.id, { meta: { sourceId: media.id, clips: made.clips, rig: made.rig } }).catch(() => item);
  await patchMediaMeta(media.id, { meta: { ...metaOf(media as MetaMedia), glbId: saved.id } }).catch(() => undefined);
  return saved;
}
