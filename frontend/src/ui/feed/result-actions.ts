import '../../styles/library-studio.css';
import { queueForEdit } from '../../engine/edit-handoff';
import { makeObject, makeVideo, makeWorld, recreate, toRemoveBackground } from '../../engine/handoff';
import { jobs } from '../../engine/jobs';
import { models } from '../../engine/models';
import { isCreatePage, promptStore, type CreatePageId } from '../../engine/prompt-store';
import { studios } from '../../engine/studios';
import { ApiError, generate, getJob, mediaFileUrl, planRequest, type GenerateRequest, type Job, type Media, type MediaKind } from '../../io/api';
import { applyTags } from '../../io/api-library';
import { dropMediaOnBoard } from '../board';
import { canvasApi, editInCanvas } from '../canvas/base/bridge';
import { addCentred } from '../canvas/base/place';
import { confirmSpend } from '../create/cost-confirm';
import { confirmAndDelete } from '../delete-media';
import { t, tn } from '../i18n';
import { ContextMenu, type MenuRow } from '../library/context-menu';
import { editTags } from '../library/tag-editor';
import { inDesktop } from '../prefs';
import { saveMedia } from '../save-media';
import { openInScene } from '../scene/bridge';
import { toast } from '../toasts';
import { canFetch } from './model';

export type ResultAction =
  | 'recreate' | 'variations' | 'edit-image' | 'make-video' | 'remove-background' | 'upscale' | 'make-object' | 'make-world'
  | 'open-scene' | 'add-to-canvas' | 'add-to-board' | 'add-to-edit' | 'use-reference' | 'download' | 'reveal' | 'copy' | 'copy-prompt' | 'delete';

export interface ResultActionDef { id: ResultAction; text: string; icon: string; danger?: boolean }

export const RESULT_ACTIONS: readonly ResultActionDef[] = [
  { id: 'recreate', text: 'Recreate', icon: 'refresh' },
  { id: 'variations', text: 'Variations', icon: 'layers' },
  { id: 'edit-image', text: 'Edit image', icon: 'pencil' },
  { id: 'make-video', text: 'Make video', icon: 'video' },
  { id: 'remove-background', text: 'Remove background', icon: 'removeBackground' },
  { id: 'upscale', text: 'Upscale', icon: 'capMax' },
  { id: 'make-object', text: 'Make 3D model', icon: 'cube' },
  { id: 'make-world', text: 'Make 3D world', icon: 'globe' },
  { id: 'open-scene', text: 'Add to scene', icon: 'scene' },
  { id: 'add-to-canvas', text: 'Add to canvas', icon: 'canvas' },
  { id: 'add-to-board', text: 'Add to board', icon: 'board' },
  { id: 'add-to-edit', text: 'Add to edit timeline', icon: 'edit' },
  { id: 'use-reference', text: 'Use as reference', icon: 'plus' },
  { id: 'download', text: 'Download', icon: 'download' },
  { id: 'reveal', text: 'Show in folder', icon: 'folderOpen' },
  { id: 'copy', text: 'Copy image', icon: 'copy' },
  { id: 'copy-prompt', text: 'Copy prompt', icon: 'copy' },
  { id: 'delete', text: 'Delete', icon: 'trash', danger: true },
];

const PRIMARY: Record<MediaKind, readonly ResultAction[]> = {
  image: ['recreate', 'edit-image', 'make-video'],
  video: ['recreate', 'add-to-edit', 'download'],
  audio: ['recreate', 'add-to-edit', 'download'],
  model: ['recreate', 'open-scene', 'download'],
  splat: ['recreate', 'open-scene', 'download'],
  other: ['download'],
};

const PAGE_OF: Partial<Record<MediaKind, CreatePageId>> = { image: 'image', video: 'video', audio: 'audio', model: 'object', splat: 'world' };
const UPSCALE = 'upscale';

const generated = (m: Media): boolean => m.source === 'generated' && !!(m.jobId || m.prompt);

export function applies(id: ResultAction, m: Media): boolean {
  const k = m.kind;
  switch (id) {
    case 'recreate': return generated(m) && !!PAGE_OF[k];
    case 'variations': return m.source === 'generated' && !!m.jobId && !!PAGE_OF[k];
    case 'edit-image': case 'make-video': case 'remove-background': case 'make-object': case 'make-world': case 'add-to-canvas': case 'use-reference': case 'copy':
      return k === 'image';
    case 'upscale': return k === 'image' && models.list(UPSCALE).length > 0;
    case 'open-scene': return k === 'model' || k === 'splat' || k === 'image' || k === 'video';
    case 'add-to-board': return k === 'image' || k === 'video' || k === 'audio' || k === 'model';
    case 'add-to-edit': return k === 'image' || k === 'video' || k === 'audio';
    case 'reveal': return inDesktop();
    case 'copy-prompt': return !!m.prompt;
    default: return true;
  }
}

export const applicableActions = (m: Media): ResultActionDef[] => RESULT_ACTIONS.filter((a) => applies(a.id, m));

export function primaryActions(m: Media): ResultAction[] {
  const want = PRIMARY[m.kind] ?? PRIMARY.other;
  return RESULT_ACTIONS.filter((a) => want.includes(a.id) && applies(a.id, m)).map((a) => a.id);
}

const reason = (err: unknown, fallback: string): string => (err instanceof ApiError && err.message ? err.message : err instanceof Error && err.message ? err.message : t(fallback));

const newId = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

async function requestFor(m: Media, job?: Job): Promise<Partial<GenerateRequest> | null> {
  const source = job ?? (m.jobId ? (jobs.get(m.jobId) ?? (await getJob(m.jobId).catch(() => null))) : null);
  const raw = source?.payload.request;
  return raw && typeof raw === 'object' ? (raw as Partial<GenerateRequest>) : null;
}

export async function recreateFrom(m: Media | undefined, job?: Job): Promise<void> {
  const fallback = (m && PAGE_OF[m.kind]) || (job && isCreatePage(job.payload.page) ? job.payload.page : 'image');
  const request = m ? await requestFor(m, job) : job ? ((job.payload.request as Partial<GenerateRequest> | undefined) ?? null) : null;
  if (request && typeof request.prompt === 'string') {
    const done = recreate(request, fallback);
    if (!done.modelFound) toast(t('The model used for this item is no longer offered. Your other choices were restored.'), 'info', { key: 'result-model-gone' });
    return;
  }
  if (m?.prompt) {
    recreate({ page: fallback, prompt: m.prompt }, fallback);
    return;
  }
  toast(t('This item has no saved prompt to recreate it from.'), 'error', { key: 'result-no-prompt' });
}

async function affordable(request: GenerateRequest): Promise<boolean> {
  const plan = await planRequest(request);
  if (plan.errors.length) throw new Error(plan.errors[0].message);
  return confirmSpend(plan.cost.usd, plan.cost.basis);
}

export const retrying = new Set<string>();
const unanswered = new Map<string, string>();

export async function runAgain(job: Job): Promise<Job[] | null> {
  const asked = job.payload.request as GenerateRequest;
  const remote = (job.payload.remote ?? {}) as { index?: number; of?: number };
  const options: Record<string, unknown> = { ...asked.options };
  if ((remote.of ?? 1) > 1) {
    options.count = 1;
    if (typeof options.seed === 'number') options.seed += remote.index ?? 0;
  }
  const request: GenerateRequest = { ...asked, options };
  if (!(await affordable(request))) return null;
  // the same id until the engine answers: a second one would start and bill the run again
  const id = unanswered.get(job.id) ?? newId();
  unanswered.set(job.id, id);
  try {
    const made = (await generate({ ...request, clientRequestId: id })).jobs;
    unanswered.delete(job.id);
    return made;
  } catch (err) {
    if (err instanceof ApiError && err.status > 0 && err.status < 500) unanswered.delete(job.id);
    throw err;
  }
}

export async function retryJob(job: Job): Promise<Job[]> {
  const request = job.payload.request as GenerateRequest | undefined;
  if (!request || !request.model || retrying.has(job.id)) return [];
  retrying.add(job.id);
  try {
    if (canFetch(job)) {
      await jobs.resume(job.id);
      return [];
    }
    const made = await runAgain(job);
    if (!made) return [];
    await jobs.dismiss(job.id).catch(() => undefined);
    return made;
  } catch (err) {
    toast(reason(err, 'The request could not be sent.'), 'error', { key: `result-retry:${job.id}` });
    return [];
  } finally {
    retrying.delete(job.id);
  }
}

async function variations(m: Media): Promise<void> {
  const request = await requestFor(m);
  if (!request || !request.model || !request.page) {
    toast(t('This item has no saved recipe to make variations from.'), 'error', { key: 'result-variations' });
    return;
  }
  const options = { ...(request.options ?? {}) };
  delete options.seed;
  try {
    if (!(await affordable({ ...(request as GenerateRequest), options }))) return;
    await generate({ ...(request as GenerateRequest), options, clientRequestId: newId() });
    if (isCreatePage(request.page)) studios.activate(request.page);
    toast(t('Making variations.'), 'success', { key: 'result-variations' });
  } catch (err) {
    toast(reason(err, 'The request could not be sent.'), 'error', { key: 'result-variations' });
  }
}

async function upscale(m: Media): Promise<void> {
  const id = models.defaultFor(UPSCALE) ?? models.list(UPSCALE)[0]?.id;
  if (!id) return;
  try {
    const request = { model: id, page: UPSCALE, prompt: '', media: { sourceImage: m.id }, subscriberId: 'tool:upscale' };
    if (!(await affordable(request))) return;
    await generate({ ...request, clientRequestId: newId() });
    toast(t('Upscaling. The larger picture lands in your library.'), 'success', { key: 'result-upscale' });
  } catch (err) {
    toast(reason(err, 'The request could not be sent.'), 'error', { key: 'result-upscale' });
  }
}

async function addToCanvas(m: Media): Promise<void> {
  try {
    const ctx = await canvasApi();
    if (!ctx.store.base) {
      await editInCanvas(m);
      return;
    }
    studios.activate('canvas');
    await addCentred(ctx, [m]);
  } catch {
    await editInCanvas(m);
  }
}

async function addToBoard(list: readonly Media[]): Promise<void> {
  studios.activate('board');
  const ok = await dropMediaOnBoard(Array.from(list), window.innerWidth / 2, window.innerHeight / 2);
  if (!ok) toast(t('Those items could not be added to the board.'), 'error', { key: 'result-board' });
}

function useReference(m: Media): void {
  const page = promptStore.get('image');
  const now = page.media.referenceImages;
  const have = Array.isArray(now) ? now : typeof now === 'string' ? [now] : [];
  const media = { ...page.media, referenceImages: have.includes(m.id) ? have : [...have, m.id] };
  promptStore.patch('image', { media, mode: 'reference' }, 'handoff');
  studios.activate('image');
}

async function copyImage(m: Media): Promise<void> {
  try {
    const blob = await (await fetch(mediaFileUrl(m.id))).blob();
    const png = blob.type === 'image/png' ? blob : await toPng(blob);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    toast(t('Image copied.'), 'success', { key: 'result-copy' });
  } catch {
    toast(t('The image could not be copied.'), 'error', { key: 'result-copy' });
  }
}

async function toPng(blob: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext('2d')?.drawImage(bmp, 0, 0);
  bmp.close();
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));
}

async function copyPrompt(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(t('Prompt copied.'), 'success', { key: 'result-copy' });
  } catch {
    toast(t('The prompt could not be copied.'), 'error', { key: 'result-copy' });
  }
}

async function reveal(m: Media): Promise<void> {
  const { LibraryActions } = await import('../library/library-actions');
  const view = { folderId: () => null, lookup: () => [], items: () => [], patch: () => undefined, drop: () => undefined, scrub: () => undefined, reload: () => undefined, gone: () => undefined };
  await new LibraryActions(view).reveal(m);
}

export async function tagMedia(list: readonly Media[]): Promise<void> {
  if (!list.length) return;
  const edit = await editTags(list);
  if (!edit) return;
  try {
    await applyTags(list.map((m) => m.id), edit.add, edit.remove);
    toast(tn(list.length, 'Tags saved for {n} item.', 'Tags saved for {n} items.'), 'success', { key: 'result-tags' });
  } catch (err) {
    toast(reason(err, 'The tags could not be saved.'), 'error', { key: 'result-tags' });
  }
}

export const addListToBoard = (list: readonly Media[]): Promise<void> => addToBoard(list);

export async function runResultAction(id: ResultAction, m: Media, job?: Job): Promise<string[]> {
  switch (id) {
    case 'recreate': await recreateFrom(m, job); break;
    case 'variations': await variations(m); break;
    case 'edit-image': await editInCanvas(m); break;
    case 'make-video': makeVideo(m.id); break;
    case 'remove-background':
      if (!toRemoveBackground(m)) toast(t('The Remove background tool could not be opened.'), 'error', { key: 'result-rmbg' });
      break;
    case 'upscale': await upscale(m); break;
    case 'make-object': makeObject(m.id); break;
    case 'make-world': makeWorld(m.id); break;
    case 'open-scene': await openInScene(m); break;
    case 'add-to-canvas': await addToCanvas(m); break;
    case 'add-to-board': await addToBoard([m]); break;
    case 'add-to-edit':
      queueForEdit([m.id]);
      studios.activate('edit');
      break;
    case 'use-reference': useReference(m); break;
    case 'download': await saveMedia([m.id]); break;
    case 'reveal': await reveal(m); break;
    case 'copy': await copyImage(m); break;
    case 'copy-prompt': if (m.prompt) await copyPrompt(m.prompt); break;
    case 'delete': return confirmAndDelete([m.id]);
  }
  return [];
}

export const LEAVES: ReadonlySet<ResultAction> = new Set<ResultAction>([
  'recreate', 'variations', 'edit-image', 'make-video', 'remove-background', 'make-object', 'make-world', 'open-scene', 'add-to-canvas', 'add-to-board', 'add-to-edit', 'use-reference',
]);

let menu: ContextMenu | null = null;

export function openResultMenu(m: Media, x: number, y: number, opts: { job?: Job; skip?: readonly ResultAction[]; returnTo?: HTMLElement | null; run?: (id: ResultAction) => void; lead?: readonly MenuRow[] } = {}): void {
  menu ??= new ContextMenu();
  const rows: MenuRow[] = opts.lead?.length ? [...opts.lead, '-'] : [];
  const head = rows.length;
  let tail = false;
  for (const a of applicableActions(m)) {
    if (opts.skip?.includes(a.id)) continue;
    if (!tail && (a.id === 'download' || a.id === 'reveal' || a.id === 'copy' || a.id === 'copy-prompt' || a.id === 'delete')) {
      tail = true;
      if (rows.length > head) rows.push('-');
    }
    if (a.id === 'delete' && rows.length > head && rows[rows.length - 1] !== '-') rows.push('-');
    rows.push({ id: a.id, label: a.text, icon: a.icon, danger: a.danger, run: () => (opts.run ? opts.run(a.id) : void runResultAction(a.id, m, opts.job)) });
  }
  if (rows.length > head) menu.open(x, y, rows, opts.returnTo ?? null);
}
