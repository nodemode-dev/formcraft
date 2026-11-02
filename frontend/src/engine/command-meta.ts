import type { Command } from './commands';

export interface CommandMeta {
  description: string;
  studio: string;
  params: Record<string, unknown> | null;
  mutates: boolean;
  risky: boolean;
}

const WORDS: Readonly<Record<string, string>> = {
  new: 'Start a new project. Asks first when the open studio has unsaved changes.',
  open: 'Open the project picker.',
  quit: 'Quit formcraft.',
  home: 'Show the Home screen.',
  settings: 'Open Preferences.',
  about: 'Show the About dialog.',
  'theme-toggle': 'Switch between the light and the dark theme.',
  shortcuts: 'Open the keyboard shortcuts in Preferences.',
  library: 'Open the Library studio.',
  'jobs-toggle': 'Show or hide the list of generation jobs.',
  import: 'Open the file picker to import files into the library.',
  'upload-files': 'Open the upload dialog for files and 3D models.',
  'browse-library': 'Open the library browser.',
  'edit-new': 'Start a new, empty edit. Asks first when the open edit has unsaved changes.',
  'edit-save': 'Save the open edit as a project.',
  'edit-revert': 'Discard the changes since the last save of the open edit.',
  'edit-export-project': 'Export the open edit as a .fcrft project file.',
  'edit-export-video': 'Open the video export panel of the Edit studio.',
  'canvas.new': 'Start a new canvas.',
  'canvas.open': 'Open the canvas picker.',
  'canvas.save': 'Save the open canvas.',
  'canvas.saveCopy': 'Save a copy of the open canvas.',
  'canvas.revert': 'Discard the changes since the last save of the open canvas.',
  'canvas.export': 'Export the open canvas as a .fcrft file.',
  'canvas.resetCanvas': 'Remove every shape, picture, stroke and mask on the canvas page.',
  'edit.playPause': 'Start or stop playback of the edit.',
  'edit.seekForward': 'Move the playhead forward 1 second.',
  'edit.seekBack': 'Move the playhead back 1 second.',
  'edit.stepForward': 'Move the playhead forward one frame.',
  'edit.stepBack': 'Move the playhead back one frame.',
  'edit.jumpForward': 'Move the playhead forward 5 seconds.',
  'edit.jumpBack': 'Move the playhead back 5 seconds.',
  'edit.seekStart': 'Move the playhead to the start.',
  'edit.seekEnd': 'Move the playhead to the end of the edit.',
  'edit.split': 'Split the selected clips (all clips when none are selected) at the playhead.',
  'edit.splitLeft': 'Split at the playhead and remove the part before it.',
  'edit.splitRight': 'Split at the playhead and remove the part after it.',
  'edit.delete': 'Delete the selected clips or mask points.',
  'edit.duplicate': 'Duplicate the selected clips.',
  'edit.undo': 'Undo the last edit step.',
  'edit.redo': 'Redo the last undone edit step.',
  'edit.extractAudio': 'Extract the sound of the selected video clips onto an audio track.',
  'edit.recoverAudio': 'Put extracted audio back into the selected video clips.',
  'edit.mute': 'Mute or unmute the selected clips.',
  'edit.hide': 'Hide or show the selected clips.',
  'edit.copy': 'Copy the selected clips or keyframes.',
  'edit.paste': 'Paste copied clips or keyframes at the playhead.',
  'edit.selectAll': 'Select every clip of the current scene.',
  'edit.deselect': 'Clear the selection.',
  'edit.cancel': 'Cancel the running gesture or clear the most specific selection.',
  'edit.snapping': 'Turn timeline snapping on or off.',
  'edit.ripple': 'Turn ripple editing on or off.',
  'edit.bookmark': 'Add or remove a bookmark at the playhead.',
  'edit.zoomIn': 'Zoom the timeline in.',
  'edit.zoomOut': 'Zoom the timeline out.',
  'edit.zoomFit': 'Zoom the timeline to fit the edit.',
  'edit.toggleKey': 'Add or remove a keyframe on the selected clip at the playhead.',
  'edit.graph': 'Open the keyframe curve editor for the selected keyframes.',
};

const READ_ONLY = new Set([
  'home', 'settings', 'about', 'shortcuts', 'library', 'theme-toggle', 'jobs-toggle', 'browse-library', 'edit-export-video',
  'edit.playPause', 'edit.seekForward', 'edit.seekBack', 'edit.stepForward', 'edit.stepBack', 'edit.jumpForward', 'edit.jumpBack',
  'edit.seekStart', 'edit.seekEnd', 'edit.zoomIn', 'edit.zoomOut', 'edit.zoomFit', 'edit.graph', 'edit.copy', 'edit.selectAll',
  'edit.deselect', 'edit.cancel', 'canvas.copy', 'canvas.fit', 'board.viewerPrev', 'board.viewerNext', 'board.present',
]);

const RISKY = new Set([
  'quit', 'new', 'open', 'import', 'upload-files', 'edit-new', 'edit-revert', 'edit-export-project', 'canvas.new', 'canvas.open',
  'canvas.revert', 'canvas.export', 'canvas.resetCanvas',
]);

const OPENS_PICKER = new Set(['open', 'import', 'upload-files', 'canvas.open']);

const NONE = { type: 'object', additionalProperties: false } as const;

export function studioOf(id: string, group?: string): string {
  if (id.startsWith('scene.')) return 'scene';
  if (id.startsWith('canvas.')) return 'canvas';
  if (id.startsWith('board.')) return 'board';
  if (id.startsWith('edit.') || id.startsWith('edit-')) return 'edit';
  if (group === 'Storyboard') return 'storyboard';
  return 'global';
}

function sentence(text: string): string {
  const clean = text.replace(/\.\.\.$/, '').trim();
  return /[.!?]$/.test(clean) ? clean : `${clean}.`;
}

export function metaOf(cmd: Command, label: string): CommandMeta {
  const studio = cmd.studio ?? studioOf(cmd.id, cmd.group);
  const known = WORDS[cmd.id];
  const fallback = studio === 'global' || !cmd.group ? sentence(label) : `${sentence(label)} Group: ${cmd.group}, studio: ${studio}.`;
  const description = cmd.description ?? known ?? fallback;
  const risky = cmd.risky ?? RISKY.has(cmd.id);
  const mutates = cmd.mutates ?? (risky || !(READ_ONLY.has(cmd.id) || /^(studio|page|tool)-/.test(cmd.id) || /^(canvas|scene|board)\.(tool|gizmo|view|zoom|toggle)/.test(cmd.id)));
  return {
    description: OPENS_PICKER.has(cmd.id) && !cmd.description ? `${description} Needs a person at the window to choose.` : description,
    studio,
    params: cmd.params ?? NONE,
    mutates,
    risky,
  };
}
