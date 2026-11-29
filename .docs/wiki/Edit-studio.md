# Edit studio

The Edit studio is a multi-track video editor. An edit is a project: it autosaves, reopens from Home and travels as an `.fcrft` file with its media (see [[Projects-and-files]]).

## Layout

| Area | What it does |
| --- | --- |
| Assets panel | tabs for Media, Text, Stickers, Effects, Sounds, Captions and Settings. Captions is a placeholder tab. Settings holds the frame rate, canvas size and guides |
| Preview | shows the exact frame. Move, scale and rotate on the canvas, edit text in place, edit masks, show grid and safe-zone guides, type a timecode, save a snapshot |
| Properties | values for the selected clip, with a keyframe toggle on every value that can move |
| Timeline | overlay, main and audio tracks with clips for video, images, audio, text, stickers, shapes and effects |

## Working on the timeline

Move, trim, split (at the playhead, or keeping only the left or right part), ripple, duplicate, extract and recover audio, mute, hide, and change speed with or without keeping pitch. Snapping, a marquee, bookmarks with notes and colours, and zoom are on the toolbar. Keyframe lanes and a curve editor have easing presets and saved curves. Every change undoes in one step.

- In and out points: press I and O to mark a range on the timeline. The status line shows In and Out. Alt+X clears them. Shift+L turns Loop on and off; with Loop on, playback goes back to the start of the range when it reaches the end.
- Fades: drag the grip at either end of a clip to fade in or out. The clip menu has Fade in and out, Dip to black at the cut before, and Remove fades.
- Cut: Mod+X copies the picked clips and removes them, so you can place them again with paste.
- Add media: the add button on the timeline opens a menu with From your files, From library and From starter library.

Default keys, all rebindable in Preferences, Keyboard:

| Action | Keys |
| --- | --- |
| Play or pause | Space, K |
| Seek one second back or forward | J, L |
| Next or previous frame | Right arrow, Left arrow |
| Set the in point, set the out point | I, O |
| Clear the in and out points | Alt+X |
| Loop playback on or off | Shift+L |
| Split at the playhead | S, Mod+B |
| Split and remove the left or right part | Q, W |
| Cut | Mod+X |
| Delete | Backspace, Delete |
| Duplicate, undo, redo | Mod+D, Mod+Z, Mod+Shift+Z |
| Snapping on or off | N |
| Bookmark | M |
| Zoom in, zoom out, zoom to fit | Equal, Minus, Shift+Z |
| Add or remove a keyframe | Shift+K |

## Transitions and track controls

Right-click a clip for Cross dissolve at the cut before or after (Ctrl+T) and Dip to black. A transition shows on the cut with its length, and dragging its edge changes the length. Every track has mute, solo, hide and lock buttons in its header: solo plays only the soloed tracks, and a locked track shows hatched and ignores edits until you unlock it. The Zoom menu under the preview has Full, Half and Quarter quality, which keeps playback smooth on long or heavy cuts and does not change the export.

## Effects and finishing

Blur, nine mask kinds (with feather, invert and stroke), keyframes on any movable value, text styling with a font picker, shape stickers, backgrounds in colour, gradient or blur, and an original library of 24 sounds.

## Export

Export writes MP4 or WebM to disk and to the library, in the output folder from Preferences, Files and Output, and says "Export finished." when it is done. The format and quality it starts with come from Preferences, Rendering, and the render uses the ffmpeg described there. When FormEncoder is installed, Send to FormEncoder in the export panel and on library items hands the file to it with a preset of your choice. Exports today are MP4, WebM, PNG and the `.fcrft` project file; there is no GIF, image sequence or mesh export yet. The export panel checks what this computer can encode, in the window or in the engine, and says plainly what is missing. The studio is locked while it renders, Cancel always cleans up, and an export left running when the window closes is stopped. Every export also shows in Jobs in the title bar, with Open result when it is done. Linux builds need a webview or system ffmpeg with an H.264 encoder for MP4.

## Bringing media in

Add to edit appears on Scene shots, in the lightbox and in the Library. The shared media panel also feeds Canvas, Board and Scene. Open in formcut and Send to formvfx hand files to those family apps when they are installed; only files are sent for now.

## Source map

| Path | What lives there |
| --- | --- |
| `frontend/src/engine/edit/` | the DOM-free document, store, history, tracks, keyframes, masks, speed and the action table (`actions.ts`) |
| `frontend/src/ui/edit/` | the studio: `assets/`, `preview/`, `props/`, `timeline/`, `export/`, `commands.ts` |
| `backend/app/routers/edit.py`, `services/edit_encode.py`, `encode_sessions.py` | the encoder check and engine-side export |

## Contract

- Time is stored in ticks, 120000 per second, so frame boundaries never drift.
- A timeline action calls the store, never the DOM, and is one undo step. Agents and keys use the same action.
- New actions are added to `EDIT_ACTIONS` with a label, a group and default keys, and are covered by the agent catalogue (see [[Agents-and-MCP]]).

Not yet: captions, a keyframe marquee, a track context menu, freeze frame, replace media and the volume line. The two preview preferences (WebGPU and preview quality) are not read by anything.
