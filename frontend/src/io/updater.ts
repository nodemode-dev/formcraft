export type UpdaterGate = { ok: true } | { ok: false; reason: string };

export interface FoundUpdate {
  version: string;
  notes: string;
  install: (onProgress: (done: number, total: number) => void) => Promise<void>;
}

const inShell = (): boolean => '__TAURI_INTERNALS__' in window;

export async function updaterGate(): Promise<UpdaterGate> {
  if (!inShell()) return { ok: false, reason: 'Updates are checked from the desktop app. This window is not running inside it.' };
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const ready = await invoke<boolean>('updater_ready');
    if (!ready) return { ok: false, reason: 'This build has no update signing key, so it cannot install updates. Updates arrive through FormPortal.' };
    return { ok: true };
  } catch {
    return { ok: false, reason: 'The desktop app did not answer. Updates are not available right now.' };
  }
}

export async function checkForUpdate(): Promise<FoundUpdate | null> {
  const { check } = await import('@tauri-apps/plugin-updater');
  const update = await check();
  if (!update) return null;
  return {
    version: update.version,
    notes: update.body ?? '',
    install: async (onProgress) => {
      let total = 0;
      let done = 0;
      await update.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          total = event.data.contentLength ?? 0;
          onProgress(0, total);
        } else if (event.event === 'Progress') {
          done += event.data.chunkLength;
          onProgress(done, total);
        } else {
          onProgress(total || done, total || done);
        }
      });
    },
  };
}

export async function restartApp(): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('app_restart');
}
