import type { Side } from '../position';

export interface TourStep {
  target: readonly string[];
  title: string;
  body: string;
  side?: Side;
}

export const TOURS: Record<string, readonly TourStep[]> = {
  create: [
    { target: ['.fc-cr-pages'], title: 'Pick what to make', body: 'Image, Video, Audio, 3D model and World each have a page of their own. Your prompt and settings stay with each page.' },
    { target: ['.fc-pb-main'], title: 'Describe it', body: 'Type what you want to see or hear in plain words. Press Enter to start, or Shift and Enter for a new line.', side: 'top' },
    { target: ['.fc-deck-add'], title: 'Add references', body: 'Give the model pictures, video or sound to follow. Drop files here or pick them from the library.', side: 'right' },
    { target: ['.fc-pb-toolbar .fc-mp-pill'], title: 'Choose a model and its settings', body: 'Each model has its own strengths and price. The pills next to it set the shape, size and number of results.', side: 'top' },
    { target: ['.fc-pb-gen'], title: 'Generate', body: 'Starts the run and shows the estimated cost first. Without a key this button opens Preferences at Connections.', side: 'top' },
    { target: ['.fc-cr-tool[data-act="help"]'], title: 'Tips for this page', body: 'Short notes on writing prompts and on what each setting does.', side: 'top' },
  ],
  canvas: [
    { target: ['.fc-cg-empty-acts'], title: 'Start with a picture', body: 'Bring in pictures from your computer or the library, or start from a blank page of the size you choose.', side: 'right' },
    { target: ['.fc-cvt'], title: 'Tools', body: 'Select, move, paint, erase and draw shapes. Hover a tool to see its shortcut.', side: 'right' },
    { target: ['.fc-cv-layers'], title: 'Layers', body: 'Every picture sits on a layer. Drag to reorder, and hide or lock what you are not working on.', side: 'left' },
    { target: ['.fc-cg-gen'], title: 'Generate on the canvas', body: 'Describe a change and generate it into the canvas, or extend the picture past its edges.', side: 'top' },
    { target: ['.fc-cv-colbar [data-act="export"]'], title: 'Export', body: 'Save the canvas as PNG, JPEG or WebP, or copy it to the clipboard.', side: 'left' },
    { target: ['.fc-cg-open'], title: 'Open a saved canvas', body: 'Canvases are saved as projects. Open one again from here or from File, Open Recent.' },
  ],
  scene: [
    { target: ['.fc-pr-plus'], title: 'Add objects', body: 'Add characters, objects, sets, cameras and lights, upload your own models, or generate new ones.' },
    { target: ['.fc-scc-tools'], title: 'Move, rotate and scale', body: 'Pick a tool, then drag the handles on the selected object. Snap keeps moves to even steps.' },
    { target: ['.fc-sc-navbar'], title: 'Look around', body: 'Change how objects are drawn, switch to a flat view, frame the selection or reset the view. Drag in the view to orbit; scroll to zoom.', side: 'left' },
    { target: ['.fc-scc-mode'], title: 'Edit or look through the camera', body: 'Edit stages the scene. Camera shows what the camera sees, which is what a capture or a recording uses.' },
    { target: ['.fc-tl-bar'], title: 'Animate on the timeline', body: 'Move the playhead, change an object and a key is set. Press Play to watch it move.', side: 'top' },
    { target: ['.fc-shot-bar'], title: 'Make a shot', body: 'Describe the look you want and generate a picture from the camera view, or save the frame as it is.', side: 'top' },
  ],
  board: [
    { target: ['.fc-bd-pick'], title: 'Your boards', body: 'Keep one board per idea. Switch between them or start a new one here.' },
    { target: ['.fc-bg-actions'], title: 'Add to the board', body: 'Upload pictures, pick from the library, or add notes, colours and sections.' },
    { target: ['.fc-bd-switch'], title: 'Grid or freeform', body: 'Grid keeps everything in tidy rows. Freeform lets you place items anywhere.' },
    { target: ['.fc-bg-search', '.fc-bg-tools'], title: 'Find things', body: 'Search the board, and filter by rating.' },
    { target: ['.fc-bd-present'], title: 'Present', body: 'Shows the board full screen, one item at a time. The arrow keys move between items.', side: 'left' },
  ],
  edit: [
    { target: ['.fc-ea-tabs'], title: 'Bring in your media', body: 'Add video, pictures and sound from the Media tab, or drop files onto the window. The other tabs add sounds, text, stickers and effects.', side: 'right' },
    { target: ['.fc-etl-empty .cv-btn', '.fc-etl-tb[data-act="addMedia"]'], title: 'Arrange it on the timeline', body: 'Drag clips onto tracks and pull their ends to trim. Every change can be undone.', side: 'top' },
    { target: ['.fc-etl-tb[data-act="split"]'], title: 'Cut', body: 'Split the selected clip at the playhead. The buttons next to it remove one side, delete or duplicate.', side: 'top' },
    { target: ['.fc-pv-mid'], title: 'Play it back', body: 'Play, pause and step one frame at a time.', side: 'top' },
    { target: ['.fc-ed-export'], title: 'Finish and export', body: 'Make an MP4 or WebM file. Save it to disk, add it to the library, or both.', side: 'left' },
  ],
};
