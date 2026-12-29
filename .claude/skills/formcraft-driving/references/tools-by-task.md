# Tools by task

## Contents

- Generate
- Library
- Edit
- Scene
- Canvas and board
- Projects
- Catalogue of commands
- Errors

## Generate

| Step | Tool | Notes |
| --- | --- | --- |
| Status and keys present | `app_status` | never shows a key |
| Choose a model | `models_list` | by page |
| Check a request | `plan_generation` | same body as generate; fix errors and read warnings |
| Price it | `estimate_cost` | same body |
| Run it | `generate` | needs `acceptCostUsd`; send `clientRequestId`; media inputs are library ids |
| Watch it | `jobs_list`, `job_get`, `job_wait` | `job_wait` ends on a terminal status or its own timeout |
| Stop it | `job_cancel` | world jobs may still be charged |
| Remove a background of a video | `mask_video` | costs money; same consent rules |

Strategy words in a plan (`upgrade`, `downgrade`, `strict`) say how the planner treats options a model does not support; use `strict` when an unsupported option must be an error.

## Library

| Task | Tool |
| --- | --- |
| Find items | `library_search` (kind, text, source, job, folder, tag, favorite, sort) |
| Details, probe | `library_item` |
| A frame of a video as an image | `library_frame` |
| Rename, tag, favorite, hide | `library_update` |
| Bring in files by absolute path | `library_import` (asks) |
| Copy files out to a folder | `library_save_copy` |
| Delete | `library_delete` (asks) |
| Folders | `folders_list`, `folders_create`, `folders_update`, `folders_delete`, `folders_add_items` |
| Tags | `tags_list`, `tags_apply`, `tags_rename`, `tags_delete` |
| Characters | `characters_list`, `characters_get`, `characters_create`, `characters_update`, `characters_delete` |
| Past prompts | `prompt_history` |
| Sounds and starter pack | `sounds_list`, `sounds_import`, `starter_pack_status`, `starter_pack_install` |
| Character bases, body sliders, character packs | `body_status`, `body_sliders`, `body_pack_install` (asks) |
| Garments for characters made here | `garments_list`, `garment_fit` (asks; needs FormFabric open) |
| Motions for characters made here | `motions_list` (`query`, `category`) |
| Poses for characters made here | `poses_list` (`category`) |
| Separate heads, hands, feet, skull, skeleton | `base_meshes_list` |

## Edit

Needs the window. Open or create the edit project first: `projects_list` then `studio_open`, or `projects_create` with kind edit then `studio_open`.

1. `edit_state` to read tracks, clips, playhead and settings (a summary).
2. `edit_add_media` with library ids; `edit_add_text` for titles.
3. Shape: `edit_move`, `edit_trim`, `edit_split`, `edit_remove`, `edit_set_speed`.
4. Look: `edit_set_param`, `edit_toggle_key` (keyframes), `edit_add_effect`, `edit_set_mask`, `edit_bookmark`, `edit_settings` (frame rate, canvas size, background).
5. `edit_undo` and `edit_redo` step back through the same history the person sees.
6. `edit_capability` says what the encoder can export, then `edit_export`. Export renders and can take minutes; overwriting a file asks.

Time is in ticks (120000 per second) or seconds as each tool description states; do not mix them in one call.

## Scene

Needs the window. No scene tool depends on a selection, an open panel or Build or Record mode; do not drive the scene through `command_run` shortcuts. Positions are metres, rotations degrees, times seconds.

1. `scene_schema` once for the object, keyframe and `.fcrft` formats. Never read the app's code or edit an exported file to change a scene.
2. Read: `scene_list_objects` (ids, kinds, parents, transforms), `scene_state` (setup), `scene_timeline_get` (tracks and keys).
3. Build: `scene_add_many` for a whole set in one call (give a group a `ref`, then use that ref as `parent` of later items), `scene_add` for one object, `scene_update` to change one (including `parent`), `scene_delete`, `scene_group`, `scene_ungroup`, `scene_select`.
   Materials: for bricks, boards, cloth, stone or rust, `formmaterials_info` with topic `recipes` lists the shelves of its 3,000 presets, and with words in `name` (`oak floor`) says what the matching ones are; `formmaterials_preview` shows one, and `formmaterials_add` puts it in the library and answers a `mediaId` and `sizeM`. Give the `mediaId` as `materialMediaId` to `scene_add` or `scene_update`, with `tiling` near the object's length divided by `sizeM`. When a preset is close, read its text (topic `recipe`), change a named value or a colour near its top and preview that as `text`; when none fits, read topic `guide` and write your own. `formmaterials_shape` makes one of four detailed models and can take minutes the first time. If the tools say FormMaterials is not on this computer, ask the person to open FormMaterials from the Material section of the Scene studio and press Download FormMaterials: an agent cannot install it.
4. Cameras: `scene_camera` makes a camera active and sets its lens, position and look-at point or object.
5. Animate: `scene_keys_set` with a list of `{ objectId, time, position, rotation, scale, ease }` (one call for every key; `extendDuration` lengthens the timeline), `scene_keys_delete`, `scene_timeline_set` for duration, fps and playhead.
6. Characters: `scene_character_create` makes a new adult body from a base in `body_status` and sliders from `body_sliders` (install the pack with `body_pack_install` when it is missing), and `scene_character_shape` changes it later; both take `wear`, a list of ids from `garments_list`, skin outwards, `look`, the skin values listed under `looks` in `body_sliders`, and `hair`, `eyes`, `head` and `face`. A garment is offered only on the bases in its `bases`. Leave the hair out and the base gets its own. Ellie comes finished: hide or show her clothes with `scene_character_set`. `scene_base_mesh_add` adds a separate head, hand, foot, skull or skeleton. `scene_kit_list` gives mannequins, starter pack characters, motions and poses; place one with `scene_add` kind model and `kitId`, or a library character with `mediaId`. `scene_character_get` reads its rig, bones, parts, face shapes and clips; `scene_character_set` changes parts and shapes; `scene_character_pose` takes a kit pose, a saved pose, `rest`, single bones in degrees, or `library` with an id from `poses_list`, an amount and `mirrored`; `scene_character_clip` puts a motion on its timeline row, for a character made here also one from `motions_list` with `motionId`; `scene_character_attach` fixes a prop, a light or a group to a bone; `scene_character_export` writes it to a GLB in the library with its clips. `characters_list` is something else: reference characters for image generation.
7. Output: `scene_capture` for a still; `scene_record_start` (switches to Record mode itself, options aspect, cameraId, durationSec), then `scene_record_status` with `waitSec` until `running` is false and `result.mediaId` is set; `scene_record_stop` to stop.
8. Keep it: `scene_save` (a name for the first save, `path` to also write a `.fcrft`), `scene_export`, `scene_open` (`saveFirst` or `discardChanges` when there are unsaved changes).
9. Photoreal render: `scene_send_formshot` sends what is visible, posed, to FormShot when it is open; the person allows it there.

To turn a shot into media, use `command_run` with the scene's generate-from-camera command found through `commands_list`.

## Canvas and board

`canvas_state`, `canvas_add_image` for the 2D canvas; `board_state`, `board_add_items` for the board. Strokes are not available to agents.

## Projects

`projects_list` and `projects_get` read; `projects_create` and `projects_update` write, and replacing a project's document asks every time (that answer is never remembered); `projects_export` writes a `.fcrft` file; `projects_import` reads one; `projects_delete` asks. `folders_delete`, `tags_delete` and `characters_delete` ask too. A project open in the window reloads when changed under it.

## Catalogue of commands

`commands_list` shows every command the window mirrored, `command_describe` gives parameters and whether it mutates or is risky, `command_run` runs it. Use these when no dedicated tool exists; closed gates are reported, not forced.

## Errors

| Code | Meaning | Do |
| --- | --- | --- |
| `plan_invalid` | the request cannot run | read the plan errors, fix options or inputs |
| `provider_not_configured` | no key for that provider | ask the person to add the key in Preferences; never ask them to paste it to you |
| `window_required` | the tool needs the open app | ask the person to open formcraft |
| `agents_off` | the master switch is off | ask the person to enable it in Preferences, Agents |
| `client_denied` | the person set this client to deny | stop; ask the person |
| `cost_not_accepted` | `acceptCostUsd` missing or below the estimate | re-estimate, tell the person, ask |
| `approval_denied`, `approval_timeout` | the person declined or did not answer in the window | do not retry unasked |
| `window_timeout` | the window did not answer in time | check `app_status`, then retry once |
| `path_outside_root` | a file path is outside the allowed folders | use a path the person named inside the allowed root |
