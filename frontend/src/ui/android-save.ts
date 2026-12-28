import { request, type FailedFile } from '../io/api';
import { ask, bridge } from './android';

interface Packed { path: string; name: string; mime: string }
export interface FolderSaved { files: number; of: number; name: string; failed: FailedFile[] }

let turn: Promise<unknown> = Promise.resolve();

function shown(): Promise<void> {
  if (document.visibilityState === 'visible') return Promise.resolve();
  return new Promise((done) => {
    const look = (): void => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', look);
      done();
    };
    document.addEventListener('visibilitychange', look);
  });
}

function inTurn(path: string, send: (token: string) => void): Promise<string> {
  const answer = turn.then(shown).then(() => ask(send));
  turn = answer.catch(() => undefined).then(() => void request('POST', '/android/outbox/drop', { path }).catch(() => undefined));
  return answer;
}

const hand = (file: Packed): Promise<string> => inTurn(file.path, (token) => bridge()?.save(token, file.path, file.name, file.mime));

export async function androidBlob(blob: Blob, name: string): Promise<string> {
  const { path } = await request<{ path: string }>('POST', `/android/outbox?name=${encodeURIComponent(name)}`, blob);
  return hand({ path, name, mime: blob.type.split(';')[0] || 'application/octet-stream' });
}

export async function androidMedia(id: string, opts: { name?: string; project?: string | null } = {}): Promise<string> {
  return hand(await request<Packed>('POST', '/android/outbox/media', { ids: [id], name: opts.name ?? null, project: opts.project ?? null }));
}

export async function androidProject(id: string, name: string): Promise<string> {
  return hand(await request<Packed>('POST', '/android/outbox/project', { id, name }));
}

export async function androidFolder(ids: string[], folder: string, project: string | null = null): Promise<FolderSaved | null> {
  const made = await request<Packed & { failed: FailedFile[] }>('POST', '/android/outbox/media', { ids, folder, project });
  if (!made.path) return { files: 0, of: made.failed.length, name: '', failed: made.failed };
  const said = await inTurn(made.path, (token) => bridge()?.saveFolder(token, made.path));
  if (!said) return null;
  const got = JSON.parse(said) as { files: number; of: number; name: string };
  return { files: got.files, of: got.of + made.failed.length, name: got.name, failed: made.failed };
}
