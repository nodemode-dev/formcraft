# Tool map

## Contents

- Rules
- Engine-direct tools
- Window tools
- Never exposed
- Bridge routes
- Adding a tool

## Rules

There are 56 engine-direct tools (always available) and 60 window tools (available while the window is open), 116 in all, listed in `agents/manifest.json`. The tool names below are frozen from v0.8.0: never renamed, never reused for another meaning. A new capability gets a new name. Every tool carries `title`, a description and the four annotation hints (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`). Names are snake_case.

Hint letters in the tables: R reads only, W writes, D destructive (asks), $ spends money, N reaches a provider over the network.

`agentsAllowed` (engine setting, off by default) is checked before any tool runs. The server is stateless JSON at `POST /mcp`, dual era: `2026-07-28` (`server/discover`, version in `_meta`) and `2025-11-25` (`initialize`, `notifications/initialized`, `ping`). Tools only, plus a few resources (`formcraft://models/{page}`, `library/{id}`, `project/{id}`, `jobs`) and prompts (`shot_workflow`, `edit_workflow`, `generate_safely`).

Tool failures answer `isError` with the engine `error.code`. A window tool with no window answers `window_required` within a few seconds after the window closes (bridge timeout 90 s; 900 s for `edit_export` and `scene_export`; 180 s for `scene_capture`, `scene_save` and `scene_open`; 120 s for `scene_record_start`). Every failure says what was wrong and which tool to call instead. Secrets never appear in results, resources, logs or errors.

## Engine-direct tools

These run in the engine and work with the window closed. Code: `backend/app/services/mcp_tools.py`.

| Tool | Hints | Engine route or service | Note |
| --- | --- | --- | --- |
| `app_status` | R | `GET /api/health`, `GET /api/capabilities` | key presence only, never `last4` |
| `models_list` | R | `GET /api/models?page=` | 118 models in 6 data files |
| `plan_generation` | R | `POST /api/plan` | same body as generate |
| `estimate_cost` | R | `POST /api/costs/estimate` | same body as generate |
| `generate` | W $ N | `POST /api/generate` | needs `acceptCostUsd` at or above the estimate; idempotent by `clientRequestId` (replay 600 s); 400 `plan_invalid`, 409 `provider_not_configured`; asks in the window |
| `jobs_list` | R | `GET /api/jobs` | |
| `job_get` | R | `GET /api/jobs/{id}` | |
| `job_wait` | R | polls `job_get` or the SSE stream | ends on a terminal status or its own timeout; progress notifications |
| `job_cancel` | W | `POST /api/jobs/{id}/cancel` | world jobs may still be charged after cancel |
| `library_search` | R | `GET /api/media` | filters kind, q, source, jobId, folder, tag, favorite, hidden, sort, role |
| `library_item` | R | `GET /api/media/{id}`, `/probe` | |
| `library_frame` | R | `GET /api/media/{id}/frame?t=` | PNG image block, size capped |
| `library_update` | W | `PATCH /api/media/{id}`, `PUT .../tags` | |
| `library_import` | W | `POST /api/media/import` | absolute paths, confined by `--root`; asks |
| `library_save_copy` | W | `POST /api/media/{id}/download`, `/api/media/download-batch` | confined by `--root` |
| `library_delete` | D | `DELETE /api/media/{id}` | asks |
| `folders_list` | R | `GET /api/folders` | |
| `folders_create` | W | `POST /api/folders` | |
| `folders_update` | W | `PATCH /api/folders/{id}` | |
| `folders_delete` | D | `DELETE /api/folders/{id}` | asks |
| `folders_add_items` | W | `POST /api/folders/{id}/items` | |
| `tags_list` | R | `GET /api/tags` | |
| `tags_apply` | W | `POST /api/tags/apply` | |
| `tags_rename` | W | `PATCH /api/tags/{name}` | |
| `tags_delete` | D | `DELETE /api/tags/{name}` | asks |
| `characters_list`, `characters_get` | R | `GET /api/characters`, `/{id}` | |
| `characters_create`, `characters_update` | W | `POST`, `PATCH /api/characters` | |
| `characters_delete` | D | `DELETE /api/characters/{id}` | asks |
| `prompt_history` | R | `GET /api/prompts` | |
| `projects_list`, `projects_get` | R | `GET /api/projects`, `/{id}` | kinds storyboard, scene, canvas, board, edit |
| `projects_create`, `projects_update` | W | `POST`, `PUT`, `PATCH /api/projects` | a project open in the window reloads through its changed-under-it path; replacing the document asks |
| `projects_export` | W | `POST /api/projects/{id}/export` | overwriting a file asks |
| `projects_import` | W | `POST /api/projects/import` | |
| `projects_delete` | D | `DELETE /api/projects/{id}` | asks |
| `mask_video` | W $ N | `POST /api/media/mask-video` | |
| `sounds_list` | R | `GET /api/sounds` | |
| `sounds_import` | W | `POST /api/sounds/{id}/import` | |
| `starter_pack_status` | R | `GET /api/pack` | |
| `starter_pack_install` | W N | `POST /api/pack/install` | asks |
| `body_status` | R | `GET /api/bodies` | whether characters can be made, the bases, the packs |
| `body_sliders` | R | `GET /api/bodies/sliders` | needs the bodies pack; shown units |
| `body_pack_install` | W N | `POST /api/bodies/packs/{id}/install` | a job; asks |
| `garments_list` | R | `GET /api/garments` | garments with the bases they fit; whether FormFabric is open |
| `garment_fit` | W | `POST /api/garments/fit` | a job that FormFabric does over its loopback MCP; asks here and there |
| `motions_list` | R | `services/bodies.motions` | the motion library, filtered; ids for `motionId` |
| `poses_list` | R | `GET /api/bodies/poses` | the pose library by category; ids for `library` in `scene_character_pose` |
| `base_meshes_list` | R | `GET /api/bodies/meshes` | heads, hands, feet, eyes, jaws, skull and skeleton; the child heads stand alone |
| `formmaterials_info` | R | `services/form_patina.told` | presets by shelf or by words, guide, nodes, shapes and whether FormMaterials is here; never installs it |
| `formmaterials_preview` | R | `services/form_patina.preview` | a picture of a recipe, by id or as text; a mistake comes back with its line |
| `formmaterials_add` | W | `POST /api/patina/library` (`services/patina.add_material`) | colour, normal, roughness and metalness as one library material; its `mediaId` is `materialMediaId` in the scene tools |
| `formmaterials_shape` | W | `POST /api/patina/model` (`services/patina.add_shape`) | a model into the library, in metres |
| `edit_capability` | R | `GET /api/edit/capability` | encoder and export capability |

## Window tools

These go through the bridge to the open window and are listed only when the window has mirrored them (`POST /api/agents/catalogue`). Code: `frontend/src/automation/`.

| Tool | Hints | Runs | Note |
| --- | --- | --- | --- |
| `commands_list`, `command_describe` | R | the mirrored catalogue | work once mirrored, even with the window closed |
| `command_run` | W | `commands.run(id, params)` | closed gates are reported; `risky` commands ask |
| `studio_state` | R | active studio, documents, selection, playhead | |
| `studio_open` | W | `studios.activate`, open a project | |
| `edit_state` | R | `EditStore` summary | a summary, not the document |
| `edit_add_media` | W | `EditStore.addMediaClip` | |
| `edit_add_text` | W | text element through `addElement` | |
| `edit_move` | W | `moveElements` | |
| `edit_trim` | W | `trim` | |
| `edit_split` | W | `split` | |
| `edit_remove` | D | `remove` | |
| `edit_set_param` | W | `setParam` | |
| `edit_toggle_key` | W | `toggleKey` | |
| `edit_set_speed` | W | `setSpeed` | |
| `edit_add_effect` | W | `addEffect` | |
| `edit_set_mask` | W | `setMask` | |
| `edit_bookmark` | W | bookmark operations | |
| `edit_settings` | W | `setFps`, `setCanvas`, `setBackground` | |
| `edit_undo`, `edit_redo` | W | `undo`, `redo` | |
| `edit_export` | W | export through `ui/edit/export` | renders; 600 s timeout; overwriting asks |
| `scene_state` | R | `SceneStore` summary | rotation in degrees |
| `scene_list_objects` | R | `SceneStore.doc.objects` | ids, kinds, parents, transforms, group children |
| `scene_add` | W | `SceneStore.create` | transform, colour, material, light, lens, parent in one call |
| `scene_add_many` | W | `newObject`, `SceneStore.add` | up to 500 in one undo step; `ref` lets later items parent to an earlier group |
| `scene_update` | W | `update`, `reparent`, `setAspect`, `setSkybox`, `setSun`, `setActiveCamera`, `setPrompt` | |
| `scene_delete` | D | `SceneStore.remove` | |
| `scene_select` | W | `SceneStore.select` | no other tool needs a selection |
| `scene_group`, `scene_ungroup` | W, D | `group`, `ungroup` | |
| `scene_camera` | W | `update`, `setActiveCamera`, `lookAtEuler` | active, lens, position, look-at |
| `scene_kit_list` | R | `KitApi.items`, `savedPoses` | mannequins, starter pack characters, props, sets, motions, poses: the ids for `kitId` |
| `scene_character_get` | R | `Built.skinned`, `Built.parts`, `Built.morphs` | rig, main bones, clips, parts, shapes, attachments of a 3D figure; `characters_*` is about reference characters |
| `scene_character_set` | W | `SceneStore.update` (`data.parts`, `data.morphs`) | role, skeleton, part looks, shape weights |
| `scene_character_pose` | W | `ui/scene/pose/rigs` | kit pose, saved pose, rest, single bones in degrees, or `library` through `POST /api/bodies/pose` |
| `scene_character_clip` | W | `ui/scene/timeline/ops.addClip` | kit motion, a clip of the file, a library GLB, or `motionId` through `POST /api/bodies/motion`; `removeStripId` |
| `scene_character_attach` | W | `ui/scene/hand` (`data.attach`) | any object to a bone; null detaches |
| `scene_character_create` | W | `ui/scene/figure/bake.createCharacter`, `POST /api/bodies/bake` | a new adult body from a base, sliders, skin and garments |
| `scene_character_shape` | W | `ui/scene/figure/bake.shapeCharacter` | base, sliders, skin, hair, eyes, head and garments of a character made here; one undo step |
| `scene_base_mesh_add` | W | `ui/scene/figure/meshes.placeBaseMesh`, `POST /api/bodies/meshes/{id}` | a separate sculpting mesh as an object, never joined to a body |
| `scene_character_export` | W | `ui/scene/output/glb.exportCharacter` | a new library GLB with skins, face shapes and clips |
| `scene_send_formshot` | W | `ui/scene/output/formshot.sendScene`, `POST /api/scene/formshot` | FormShot's live link; FormShot asks |
| `scene_mode` | W | `EditorState.setMode` | keeps the selection |
| `scene_timeline_get` | R | `doc.timeline` | keys with ids, times, transforms, eases |
| `scene_keys_set` | W | `engine/scene/tl-batch.addKeys`, `commitTimeline` | batch, one undo step, any mode, no selection |
| `scene_keys_delete` | D | `tl-batch.removeKeys` | by key id, time range or all |
| `scene_timeline_set` | W | `setDuration`, `tl-batch.setRate`, `EditorState.setPlayhead` | duration, fps, playhead |
| `scene_capture` | W | `ui/scene/generate/frame.captureFrame` | keeps the still in the library unless `save` is false; image block |
| `scene_record_start` | W | command `scene.record` (`ui/scene/output/controller`) | switches to Record mode itself |
| `scene_record_status` | R | `EditorState.busy`, newest library video | `waitSec` up to 80 |
| `scene_record_stop` | W | command `scene.cancelOutput` | |
| `scene_save` | W | `SceneFiles.save`, `createProject` | `name` for a first save; `path` also exports |
| `scene_export` | W | `exportProject` | `.fcrft`; path checked against the write roots |
| `scene_open` | D | `SceneFiles.openId`, `importProjectPath` | `saveFirst` or `discardChanges` when unsaved |
| `scene_schema` | R | static | scene, object, key and `.fcrft` formats |
| `canvas_state` | R | `CanvasStore` summary | |
| `canvas_add_image` | W | `CanvasStore` node add | no raw strokes |
| `board_state` | R | `BoardStore` summary | |
| `board_add_items` | W | `BoardStore.addItems` | |

Time in edit tools is ticks (120000 per second) or seconds with the rule stated in each tool description.

## Never exposed

`PUT` and `DELETE /api/keys/*`, `POST /api/keys/*/check`, `PUT /api/settings`, the encode-session routes, cover uploads, and every agent route (`/api/agents/*`). No tool returns a key, a token or the token file contents.

## Bridge routes

| Route | Caller | Purpose |
| --- | --- | --- |
| `POST /api/agents/catalogue` | window | mirror tools and commands; engine emits `notifications/tools/list_changed` |
| `GET /api/agents/bridge/next?wait=25` | window loop | next call or approval; 204 on timeout; no poll for 40 s means the window is gone |
| `POST /api/agents/bridge/{id}/result` | window | result text, structured data, images, or an error |
| `POST /api/agents/approvals/{id}` | window | allow or deny, optionally remember |
| `GET` and `PUT /api/agents/state` | Preferences | master switch, per-client policy `allow`, `ask`, `deny`, token path |
| `POST /api/agents/token/rotate` | Preferences | rotate; the token is never returned |
| `GET /api/agents/activity`, `POST /api/agents/stop` | Preferences | last 200 calls; stop cancels pending bridged calls |
| `POST /mcp` | launcher or loopback client | bearer token, one JSON-RPC message in and out; notifications answer 202 |

## Adding a tool

1. Decide engine-direct (the engine already has the service) or window (only a DOM-free store in the window can do it).
2. Reuse the service or the store method the UI uses. No second code path.
3. Give it a name that fits the families above, the four hints, a `title`, an input schema, and say what costs money or deletes.
4. Add one row here, one row in `formcraft-driving` references if agents should use it, then run `python3 .claude/skills/check_skills.py`.
5. Never rename it afterwards.
