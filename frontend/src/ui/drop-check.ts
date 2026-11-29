import { t } from './i18n';
import { toast } from './toasts';

// File types the library can show and use. Mirrors backend/app/services/mediatypes.py MIMES.
const KNOWN = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'ico', 'avif', 'heic',
  'mp4', 'mov', 'webm', 'mkv', 'avi', 'mpg', 'mpeg', 'flv', 'wmv', '3gp', 'ogv', 'm4v',
  'mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'aif', 'aiff', 'amr',
  'glb', 'gltf', 'obj', 'stl', 'usdz', 'fbx', 'ply', 'dae', 'usd', 'usda',
  'splat', 'spz', 'ksplat', 'sog',
]);
// Program and installer files are never taken in. Mirrors UNSAFE_EXTENSIONS on the engine.
const PROGRAMS = new Set([
  'exe', 'dll', 'so', 'dylib', 'bat', 'cmd', 'com', 'scr', 'msi', 'app', 'sh', 'command', 'ps1', 'vbs', 'jar', 'apk', 'dmg', 'pkg', 'lnk', 'reg', 'pif', 'cpl',
]);
const LISTED = 3;

const extOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

const kindByType = (type: string): boolean => /^(image|video|audio|model)\//.test(type);

function names(files: File[]): string {
  const shown = files.slice(0, LISTED).map((f) => f.name).join(', ');
  return files.length > LISTED ? `${shown} ${t('and {n} more').replace('{n}', String(files.length - LISTED))}` : shown;
}

/** Splits dropped or picked files into those the library can take and those it cannot, and says plainly why the rest were left out. */
export function screenFiles(files: File[]): File[] {
  const ok: File[] = [];
  const programs: File[] = [];
  const unknown: File[] = [];
  for (const f of files) {
    const ext = extOf(f.name);
    if (PROGRAMS.has(ext)) programs.push(f);
    else if (KNOWN.has(ext) || kindByType(f.type)) ok.push(f);
    else unknown.push(f);
  }
  if (programs.length) {
    toast(`${t('Program files are never added:')} ${names(programs)}`, 'error', { key: 'drop-programs' });
  }
  if (unknown.length) {
    toast(`${t('Not an image, video, sound or 3D file, so it was left out:')} ${names(unknown)}`, 'warning', { key: 'drop-unknown' });
  }
  return ok;
}
