# Changelog

Versions follow `v*.*.*` with dots. Dates are UTC.

## 0.24.1 · 2026-12-29

A small release for Android. On macOS, Windows and Linux nothing changes.

### Changed

- On Android the engine answers only FormCraft's own window, and agents that have the token.

## 0.24.0 · 2026-12-29

FormMaterials: 3,000 material presets, each a surface of its own. Checked on Linux with a software Vulkan driver, not on macOS, Windows or a graphics card.

### Added

- 1,987 new presets, for 3,000 in all, on 25 shelves: star tiles and mosaics, minerals and gems, figured woods and parquet, brick bonds and roofs of the world, dunes, ice and planets, barks, leaves and flowers, fur, feathers and shells, weaves and lace, wallpaper and quilts, cables, rugs and basketry, machined and corroded metal, paint, food, glass, pottery, and stylised worlds.
- Six new shelves: Minerals and gems, Planets and space, Animals and shells, Prints and wallpaper, Basketry and rope, and Glass and ceramics. Every shelf shows how many presets it has.

### Changed

- 256 of the first presets were another one in a different colour. Each has a build of its own now: another bond, weave, profile or finish.
- Agents: `formmaterials_info` answers the shelves and their numbers, and the presets that have the words you give it.

## 0.23.0 · 2026-12-29

FormMaterials in the Scene studio: 1,013 material presets, and a maker for your own. Checked in Chrome on Linux with a software Vulkan driver, not on macOS, Windows or a graphics card.

### Added

- 991 new presets, for 1,013 in all, on 19 shelves: tiles, stone, wood, roofs, brick, plaster, streets, ground, plants, cloth, knitwear, leather, metal, paint, art, plastic, food, sci-fi and the 22 classics. Each has its real size and repeats without a seam. Find one by shelf or by a few words.
- Make your own. Every preset has sliders for what it is made of (rust, moss, depth of the joints), a swatch for each colour, hue, colour strength, lightness, depth and width, and Shuffle the pattern. Save it under a name, and it is in every Form app on the computer. Rename, delete or share yours: Share saves one file, and Add a file takes one from someone else.

### Changed

- Patina is now FormMaterials, in the Material section, the Add menu, the window, the messages and the manual. The program that draws is still Patina by Kim2091 (Apache License 2.0), as the line at the bottom of the window says.
- The four agent tools are `formmaterials_info`, `formmaterials_preview`, `formmaterials_add` and `formmaterials_shape`. The first finds presets by words.

### Fixed

- A preset you saved after its last preview now has its picture in the list.
- A material on a flat box or a flat cylinder, such as a floor, repeats evenly both ways. It was stretched one way.

## 0.22.0 · 2026-12-28

Patina materials for the Scene studio: brick, boards, cloth, stone, rust and more, at their real size. Checked in Chrome on Linux with a software Vulkan driver, not on macOS, Windows or a graphics card.

### Added

- Patina, beside More materials in the Material section. Patina, by Kim2091 under the Apache License 2.0, draws seamless materials from short recipes. FormCraft downloads it when you press its button, about 170 MB once for every Form app on the computer.
- Put a material on the selected shape or model, or only add it to the library. On a shape it repeats so that it has its real size. A scene keeps the pictures and opens without Patina.
- Change a recipe, check it, draw it and keep it among your own; or start one from a photo or an old texture.
- Patina shapes, in the Add menu: four detailed models, new or worn.
- Shapes and models take a metalness map, beside colour, normal and roughness.
- Agents: `patina_info`, `patina_preview`, `patina_add` and `patina_shape`, and `metalnessMapId` in the scene tools. An agent can write a recipe; only you can download Patina.

## 0.21.1 · 2026-12-25

Paid runs start once and show the right price, a result that did not download can be fetched again, and exports, projects and saved keys keep what you gave them.

### Added

- A run that finished at the provider but could not be downloaded has a Fetch again button. It gets the finished result and does not pay for a new one. Run again beside it starts a new run.
- Before you delete library files, formcraft names the saved projects that use them. Such a file stays on disk while a saved project needs it.

### Changed

- Prices were read again on fal's pages on 25 December 2026 and corrected. Hunyuan 3D 3.1 Pro, 3.1 Rapid and 3.0, Vidu Q4 and Mirelo SFX 2.0 cost more than formcraft showed. Ideogram V4.5 in high quality and Seedance 2.0 at 720p cost less, and Seedance 2.0 shows a price at 1080p and 4K too.
- The price of a video edit counts the whole clip, not one second. Runs with reference videos on Seedance 2.5, 2.0, 2.0 Mini and 2.0 Fast, Kling 4.0, Wan 3.0 and Wan 3.0 Prime count the length of those videos too. When a length is not known, an agent always asks.
- Retry, Variations and Upscale ask before a costly run, as Generate does.
- Only the formcraft window can start runs and save or remove provider keys. Agents still work through the MCP server when you allow them.
- The agents' tool for clip speed takes 0.25 to 4, the same range as the window.

### Removed

- GPT Image 1.5, Hunyuan 3D 3.1 Part, Hunyuan 3D 3.1 Smart Topology and TripoSplat are off the menu, because fal no longer runs them and every run failed. 118 models remain. Mesh tools still splits and remeshes with the two Tripo models.
- Meshy 7.1 and Meshy 6 no longer offer Low poly and Smart Topology as mesh types, because fal accepts only the standard type there. Repeating an old request that used one says so and does not start a run.

### Fixed

- A double-click on Retry started two paid runs. It starts one, also when the card and the Jobs list are used at once.
- Retry on one failed result of several started all of them again. It starts the one that failed.
- When World Labs answered a start with a server error, the start could be sent again. It is sent once.
- A video export left out a clip that could not be read and said that it had finished. It now stops and names the clip.
- Saving an edit to disk only, a frame, a canvas or a board could remove a file from the library when the same file was already there. It only removes what it added itself.
- An edit exported to disk only no longer stays in the library.
- Extracted audio keeps playing backwards and keeps its fades. Recover audio brings the volume keyframes back.
- A `.fcrft` file carries the generated results of a canvas, so they show on another computer.
- Closing the question about unsaved changes after a crash keeps the recovered work until you restore or discard it.
- Switching to another board or storyboard after a failed save asks before it drops the changes.
- A replaced provider key is used even when the system's key store refuses to save it. The old key stayed in use before.
- A finished canvas run no longer shows as Interrupted after the Jobs list was cleared.
- The `{seed}` part of a file name is filled in.
- An agent's request comes back after the window reloads.

## 0.21.0 · 2026-12-25

FormCraft starts on Android again, and files you make there can leave the app. Checked with the engine on Android's packages and the window in Chrome at tablet and phone size with a stand-in for the Android app, not on a device.

### Fixed

- Android: the app could stop at every start with "the engine stopped before it served: 3" after Android had closed it once. It now starts, and your library, projects and keys are kept.
- Android: saves, exports and downloads stayed inside the app or did nothing, while the notice said Saved. They now go where you choose, and the notice comes after the file is there.
- Android: the theme, panel sizes, layout and the finished welcome were lost at each start.
- Android: new files and finished jobs could stop showing after the app had been in the background. The window finds the dead link and reads again what it missed.
- Android: menus, lists and search fields closed when the on-screen keyboard opened. They stay open, and the field you type in stays above the keyboard.
- Android: a tablet with a pen screen got the desktop layout.
- Android: 3D files and other less common types were grey in the file chooser.
- Edit: a touch drag that the system interrupted no longer moves the clip at the next touch.

### Added

- Android: every save, export and download opens Android's own save sheet. Several files at once, or all media of a board, open the folder sheet.
- Android: when a start fails, the page says why and has a Try again button.
- Two fingers move and zoom the scene and the board on a touch screen.

### Changed

- A finger takes the nearest handle from further away on the canvas, the board, the crop frame, masks, bones and the 3D gizmo. A mouse works as before.
- Tablet and phone: larger controls. On a phone the Scene studio shows one side panel at a time, and the panes of Edit swipe sideways.
- Android: finished results are no longer copied to an output folder by themselves, because no other app could open that folder. They are in the library.
- Android: Google's own usage statistics in the web view that shows the window are off.

## 0.20.1 · 2026-12-23

A small fix release.

### Fixed

- Right-clicking the window no longer opens the browser's menu (Back, Refresh, Save as, Print). Text fields and the terminal keep Cut, Copy and Paste, and FormCraft's own right-click menus work as before.

## 0.20.0 · 2026-12-23

All 26 Form themes, an agent dock tour that shows once, one look for every list, and a Windows app that starts faster.

### Added

- Nine more themes: Paper, Mist, Sage, Blossom, Graphite, Dusk, Fjord, Aurora and Cocoa. Deep Ocean, Rose Noir, Terminal Green and High Contrast can be chosen again. FormCraft's own looks follow under More looks, and the chosen theme's name shows under the squares.
- Preferences, Agents has Show agent dock tour again.
- The edge of Home's side panel takes the arrow keys, and a double-click puts the panel back to its first width.
- `run mcp`: `./formcraft run mcp`, and `formcraft run mcp` in an installed app, start the MCP server. `mcp` alone still works, and `run mcp --check` prints the server's name, version and number of tools.

### Changed

- The settings button is the family's solid gear, and Ctrl or Cmd with comma closes Preferences as well as opens it.
- Every list to choose from opens as a menu in FormCraft's own look, with arrow keys, and a search field when it is long.
- In a narrow window the tabs of Preferences shrink to icons.
- The right-click menu of the Edit timeline takes the arrow keys.
- On Windows the engine is a folder beside the app, so it no longer unpacks itself into the temporary folder at every start.

### Fixed

- The agent dock's tour came back at every start. It now shows once.
- The theme, the panel sizes and the dock's layout are kept between starts of the desktop app.
- On Windows, two ways a start could hang are closed. The engine no longer asks a Windows service (WMI) that may never answer, and nothing it loads or starts can wait on the pipe to its window, which stopped FormWav on one PC. Neither was reported for FormCraft. The engine's log says where a slow start hangs.

## 0.19.1 · 2026-12-22

A new person fills the view, a panel no longer covers them, and the starter garments lie as FormFabric made them.

### Changed

- Scene: a new character fills most of the height of the view at every window size. The view is fitted to the skin itself, so it also holds for a posed one. Mannequins from the Characters tab are framed the same way.
- Scene: when the Poses or Animations panel opens over a character, the view moves so that the character stands beside it. In a window too narrow for both, the view stays as it is.
- Scene: a card whose picture is still being drawn shows a moving sheen instead of a plain tile.

### Fixed

- Scene: clothes settle with FormFabric's final step, for both layers of cloth and for a tank top over shorts, and keep the thickness and the facing they were made with. Tight folds no longer show the inside of the cloth.
- Scene: orbiting after a character was added turned around the old point instead of the character.
- Scene: one pose picture that could not be drawn left all later ones empty.

### Notes

- The final step takes about twice as long. With two garments on, playback can be slower than in 0.19.0 on older computers.

## 0.19.0 · 2026-12-22

People made in formcraft have hair, eyes and a face, on new bodies, and clothes stay outside the body when they move.

### Added

- Scene: Blender's realistic and stylized adult bodies, female and male. The realistic female is the default base. Each base has a portrait on its card.
- Scene: Ellie from Blender Studio's Sprite Fright as a character, with her own clothes to put on and take off, and her credit.
- Scene: hair in 44 styles with colour, brows and lashes, drawn as strands. It is kept in Export GLB and Send to FormShot.
- Scene: eyes in several colours, a mouth with teeth, and on the two adjustable bodies a choice of head: the body's own or the GNM head with new adult faces.
- Scene: a pose library with full body and hand poses, an amount, and a mirrored version. Face, eye and mouth poses are there on bases with face shapes.
- Scene: Blender's separate heads, hands, feet, a skull and a skeleton as base meshes to place.
- Preferences: every character pack with its size, credit and licence, and a setting for MHR pose correctives. It is off, and turning it on shows a warning first.
- Agents: tools to list poses and base meshes and to place a base mesh; hair, eyes, head and library poses when making, shaping or posing a character.
- An Acceptable use section in the code of conduct.

### Changed

- Scene: a garment is a mesh of its own that is moved clear of the skin in every pose and every frame, in the view and in exported clips. A garment is offered only on a base where it stayed whole in every pose it was tried in. A garment you fit that the body comes through is refused, with the pose that showed it.
- Scene: new starter garments made in FormFabric: shorts and a tank top for the two realistic bodies, and a tank top for the two stylized ones. The T-shirt, skirt and dress of 0.17.0 did not pass and are gone. A new person on a realistic body starts in shorts and tank top.

### Fixed

- Scene: a hat fixed to the head sits on the head instead of round the neck.
- Scene: torn armpits in fitted shirts.
- Scene: blank eyes and mouths.

### Notes

- MHR, MakeHuman and the stylized male have no full outfit yet and start without one. The stylized female wears a plain layer that is part of her body.
- Exported clips carry the clothes as they lie in those clips. In another pose, made in another app, the skin can come through.
- With two garments on, playback can be slower on older computers.

## 0.18.0 · 2026-12-22

Characters made in formcraft move, have a skin of their own, and leave the app whole.

### Added

- Scene: a Motion library in Animations. Click one of 471 motions, or one of two idles that need no download, and it is made for the selected character's own body and put on its timeline row. Search by name, filter by kind, or keep the character in place. The library is one optional download of about 81 MB.
- Scene: a Skin group in the Character section: eight presets, and sliders for tone, undertone, flush, sun, freckles and shine. The colour comes from a pigment model, with redder cheeks, nose, ears and joints.
- Scene: Export GLB writes a character to the library as one file with its skeleton, clothes, face shapes, part looks, what it carries, every clip on its row, and the row as arranged. It is in the Character section and in File.
- Scene: Send to FormShot sends a character, or the whole scene from File, as it looks now, with the view. Sending again updates the same parts. FormShot has to be open on this computer and asks before the first change.
- Agents: three tools to list motions, export a character and send the scene to FormShot; `motionId` when putting a motion on a character and `look` when making or shaping one.

### Fixed

- Scene: a looping clip that an agent adds with a length keeps that length.

### Notes

- Skin is coloured per point of the body, so freckles and region colours are soft. Eyes, mouth and hair come in 0.19.0, with the Ellie pose library.
- A motion is made for the body as it is. After a large change of proportions, add the motion again.

## 0.17.0 · 2026-12-22

Characters made in formcraft are dressed.

### Added

- Scene: a Wearing section for characters made here: put on and take off shorts, a T-shirt, a skirt, a dress or your own garments. Clothes follow the body's sliders, every pose and every motion, and each is a part you can tint or hide.
- Scene: fit a garment in FormFabric for exactly this body: a sample it drafts, or a garment from a FormFabric project. FormFabric has to be open on this computer and asks before it acts.
- Scene: Add accessory picks a model from the library and fixes it to a bone.
- Agents: two tools to list garments and to fit one, and `wear` when making or shaping a character.

### Changed

- Scene: a new character starts in shorts and a T-shirt.

### Notes

- Hair comes in 0.19.0.

## 0.16.0 · 2026-12-21

Make adult characters in the Scene studio and shape their bodies.

### Added

- Scene: New character in the Add menu, and two bodies in the Characters tab: the Momentum Human Rig, with 72 face shapes, and MakeHuman.
- Scene: a Character section in the inspector: change the base, and shape the body with 30 sliders for height, age, build and proportions. Pose, motions, parts and attached things stay, and one change is one undo step.
- The bodies are one optional download of about 137 MB. formcraft asks first, checks the files and can remove them again in Preferences, Library and Files.
- Agents: five tools: read the bases and the sliders, install a character pack after you approve, make a character and shape it.
- `./formcraft characters` builds the character engine from source where Rust is installed.

### Changed

- Scene: when a model gets another file, the old one stays on screen until the new one is ready.

### Coming in 0.19.0

- Blender's human base meshes as the default bodies, GNM heads, drawn eyes and a mouth, and a setting for the pose correctives of the Momentum Human Rig.

### Notes

- Making and shaping characters needs a computer. On Android, characters made on a computer open, pose and animate.

## 0.15.0 · 2026-12-21

Characters from the Form apps and other tools behave as characters in the Scene studio.

### Added

- Scene: a Parts section for models made of several meshes (skin, eyes, teeth, hair, clothing): show or hide a part, tint it, and set its roughness, metalness and opacity.
- Scene: a Face shapes section for characters that carry them, with a search box and Reset.
- Scene: Attached to, in the inspector: fix a prop, a light, a picture, a model or a group to any bone of a character, and it follows every pose and clip.
- Scene: the starter poses and motions work on characters exported by FormCharacter, FormSculpt and FormRig.
- Agents: six tools to list the kit, read a character, change its parts and face shapes, pose it, put motions on it and attach things to it. `scene_add` and `scene_add_many` can place mannequins, starter pack characters, creatures, props and sets, and `scene_state` says what each character's rig is.

### Changed

- Scene: a model with a humanoid skeleton becomes a character by itself when you place it.

### Fixed

- Scene: skins that give a point more than four bones no longer lose the extra ones, which could make the skin tear or lag at the joints.
- Scene: deleting a character no longer breaks an object it was holding.
- Scene: the Pose, Poses and Animations bar sits over the viewport instead of covering the top of the outliner.

## 0.14.1 · 2026-12-16

A small fix release.

### Fixed

- The Android app builds again: the Python runtime it is built with now also comes from a second, identical source when the first is busy, and is checked against a fixed fingerprint either way.
- The Android app is built with FFmpeg inside it, so video and audio work on a phone or tablet: FormCraft now uses FFmpeg release 7.1.5-3, which has an Android build. On a computer, FFmpeg itself is the same; it is downloaded once more into a new folder the first time FormCraft needs it.

## 0.14.0 · 2026-12-15

FormCraft for Android, a language model Assistant with your own provider, OpenCode and Ollama in the agent dock, and FormCraft's own titlebar on Windows and Linux.

### Added

- Android: FormCraft for Android 14 and newer, the same window and engine running inside the app. On a wide window with a mouse it has the desktop layout, on tablets it is touch-sized, on phones it is compact, and the full menu row is at the top on every device, scrolling sideways when it does not fit. A `.fcrft` opens from a file manager or by sharing it to FormCraft.
- Android: the agent dock has the Assistant, Ollama by its address, and Claude Code, Codex, OpenCode and Grok Build when they are installed in Termux, with the two Termux setup steps shown until they are done.
- Preferences, Providers: choose a language model provider (OpenCode, OpenCode Go, Anthropic, OpenAI, xAI, Google, OpenRouter, Ollama, LM Studio, or your own OpenAI-compatible address), its model from the provider's list, and its key.
- Assistant: a new tab in the agent dock (and View, Assistant) where you ask in words and it runs FormCraft's own commands, the same ones as the menus. It is off until you turn it on in Preferences, Providers, and it never starts a paid generation.
- Agents: OpenCode and Ollama join the agent dock, its More agents menu and the Install commands, and `./formcraft agents install` sets up OpenCode too.
- Linux: Preferences, Interface, "Use the desktop's titlebar" (also in the View menu) keeps your desktop's titlebar from the next start, with FormCraft's menus in a row under it.

### Changed

- Windows and Linux: FormCraft draws its own titlebar with the menus, the window buttons and resize edges from the first moment the window shows. The View menu's Custom Title Bar item is gone.
- macOS: the menus are only in the menu bar at the top of the screen; the View menu's Menus in Window item is gone.
- Agents: Grok is now named Grok Build everywhere.
- Send to FormCut, FormVFX and FormEncoder find the apps where FormPortal installed them, including an apps folder you chose in FormPortal.

### Improved

- Keys: on a computer with no system password store, your keys are kept in an encrypted file only you can read, instead of a plain one, with its key kept apart from it. A plain file from an earlier version is encrypted the first time FormCraft reads it. If the encrypted file cannot be opened, FormCraft says so and leaves it untouched.

## 0.13.1 · 2026-12-11

### Fixed

- The Home side panel's agents entry reads "Agents" instead of the five program names cut short with an ellipsis; pointing at it or moving to it with the keyboard shows Claude Code, Codex, Cursor, Antigravity and Grok in its tooltip.
- In a browser tab at an interface size other than 100 %, tooltips sit next to the control they describe instead of above or below it.

## 0.13.0 · 2026-12-11

The Form family's suite release: Grok as a fifth agent, Install buttons, safer agent starts on Windows, an interface size, the family's themes and a Linux menu entry for the AppImage.

### Added

- Grok (xAI's Grok Build) is the fifth agent program beside Claude Code, Codex, Cursor and Antigravity: in the agent dock, in Preferences, Agents and in `./formcraft agents install`. A Grok tab gets formcraft's tools through a `.mcp.json` in a folder of its own, which is removed when the tab closes.
- Install buttons: a program that is not on this computer gets an Install button in the agent dock, which runs its maker's official installer in a terminal tab with the command shown, then opens the program when it is there. The command palette has Install Claude Code, Install Codex, Install Cursor, Install Antigravity and Install Grok.
- The dock opens on Claude Code when it is installed.
- Interface size in Preferences, Interface: 75, 90, 100, 110, 125 or 150 %, or a custom size from 50 to 200 %. View has Zoom In, Zoom Out and Actual Size. In the desktop app the size is the window's own zoom, so text stays sharp, and it is applied before the window paints. A size chosen in an earlier version carries over.
- Themes: FORM-DARK and AMOLED Black join the picker, which now offers 26 themes, nine of them light. AMOLED Black is true black on every surface.
- Linux AppImage: formcraft adds itself to your applications menu the first time it starts and says so once, with a Remove button. Preferences, General, Startup has "Add to the applications menu (AppImage)" to turn it off or on at any time.

### Changed

- New installs start with the FORM-DARK theme and FormCraft's violet accent (`#9f75e7`). If you already chose a theme and accent, they stay exactly as you saved them; the new themes are there to switch to.
- Text on the accent colour (primary buttons, the active Preferences tab, badges and ticks) turns black or white by contrast, so it stays readable with any accent.
- Deep Ocean, Rose Noir, Terminal Green and High Contrast leave the theme picker. If one of them is your theme it keeps applying and still shows in the picker.
- Development ports: the window now runs on 5400 (preview 5401) and the engine on 8400, were 5290, 5291 and 8290, so FormCraft and FormCAD can run at the same time from source. The desktop app still picks a free port, and the agent setups start `./formcraft mcp` with no port in them, so nothing needs installing again.
- The shared agent finder is 1.2.0 and the shared agent dock 2.3.0.
- Home and About read "formcraft by nodemode.ai".

### Fixed

- Windows: a Claude Code tab whose words the Windows command line would refuse now starts anyway: its instructions go in a private file, paths use their short names, and a first prompt that cannot be passed is typed into the tab once it is ready.
- Windows: the terminal tab starts your shell when `COMSPEC` is quoted, points at a missing file or is not set, in any folder, spaces included.
- Windows: the installer stops a running formcraft engine before it replaces or removes its files, so an update no longer stops with a file-in-use error.
- Linux: the AppImage starts on Wayland desktops whose Wayland libraries are newer than its own, using the system's copies. `FORMCRAFT_BUNDLED_WAYLAND=1` keeps the AppImage's own copies. deb, rpm and Flatpak are not affected.
- A prompt sent to a Claude Code tab that is already running arrives as one message, line breaks included.

### Checked

- Engine tests, the finder tests with and without the stand-in for Windows short names, the type check, the production build, the frontend tests, the agents and skills checks, the version check, the engine self-check and `cargo check` of the desktop shell pass on Linux. The window was looked at in Chromium at 75 % and 150 %.
- Not run here: Windows, macOS, a real Wayland desktop, real installs of the five agent programs and signed builds.

## 0.12.0 · 2026-11-30

Menus that stay clear of the title bar and say when there is more to scroll.

### Added

- A long menu that is cut off fades out its bottom rows and shows a small pill with a down arrow while rows remain below. At the last row both fade away, and they come back when you scroll up. A menu that fits shows nothing.

### Fixed

- Menus from the title bar always open just under their button and are at most three quarters of the window tall; the rest scrolls. Before, a long menu in a short window could be lifted off its button.
- Submenus keep under the title bar and take the same three-quarter limit.
- Right-click menus (library tiles, folders, Home project cards, results, the outliner, the Canvas, timeline clips) and the toolbar menus opened beside a button keep opening at the pointer, but no longer reach past three quarters of the window, stay under the title bar and show the same pill when rows remain below.

### Checked

- Type check, production build and 1189 frontend tests pass on Linux.
- Not run: the menus measured in a browser, the hint timings, keyboard checks, the engine tests, the installer and the desktop build.

## 0.11.1 · 2026-11-29

A hardening release for agents and the local engine, on top of 0.11.0.

### Changed

- Agents: the controls behind Preferences, Agents (approvals, policies, the token, activity and stop) and settings changes are accepted only from the FormCraft window itself. The window works as before.
- Agents: deleting a folder, a tag or a character, and replacing a project's document, always ask first, whatever the approval level. Replacing a project's document cannot be remembered, so it asks every time. Renames and cover changes still follow the level you chose.
- The engine accepts the development and preview addresses of the window only in a development build. The desktop app accepts its own window only.
- Windows: an agent installed as a command script (for example through npm) is started directly where possible. When it cannot be, a launch whose words contain characters the Windows command line would treat specially is refused with a message that says how to pass long text instead.

### Fixed

- Windows: the first prompt of a Claude Code tab started through a command script is typed into the new tab, so it reaches Claude Code as written.

### Checked

- Type check, production build, 1186 frontend tests, 579 engine tests, the engine self-check, the version check, the skills check and the agents check pass on macOS. Engine tests were added for the agent controls, the approvals, the Windows launch and the engine's accepted addresses.
- Not run: the Windows launch on a Windows machine, the installer, the engine freeze, the desktop build, and a generation against a provider.

## 0.11.0 · 2026-11-29

Parity and polish on top of 0.10.0, with the starter library re-sourced from the publishers' own websites.

### Added

- Edit: cross dissolves between clips (button on the cut, Ctrl or Cmd+T, drag to change the length), rendered the same in preview and export; fades and dissolves also shape the sound.
- Edit: track lock, solo and drag-to-resize heights, saved with the project; Full, Half and Quarter preview quality; slip (Alt-drag) and slide (Alt+Shift-drag); ripple trim on both edges; play backwards; freeze frame; Lower third, Centred title and End card presets.
- Canvas: a Text tool, an Eyedropper, Crop and canvas size with extend for outpainting, Rectangle and Lasso selection (fill, clear, invert, feather, selection to mask), layer opacity and six blend modes, groups, merge down and merge visible, flip, and a tool rail that folds.
- Canvas: three plain choices for generating (change the whole image, only the masked area, or extend it), a placeholder with Cancel over the area being changed, a review card to step through, compare, accept or discard each result, and Send to Create, Scene, Board or Edit.
- Board: align and distribute, lock, Alt-drag duplicate, arrows that follow their items, extract a palette from a picture, drag to reorder in the grid, a resizable details column, Send to Canvas, Scene or Edit, and export all media of a board.
- Scene: select several objects (Shift or Cmd click, Shift drag, select all, invert), move them together, and edit their common fields at once; copy, paste and duplicate for every kind of object; snap steps shown on the toolbar and editable; safe-area guides in camera view and Align camera to view. Display settings are saved with the scene.
- A Jobs button in the title bar: running and waiting jobs with a count, Cancel, Retry, Edit prompt, Open result and Recreate. Scene recordings and Edit exports appear there too.
- A key sheet on the prompt box: when a model's provider has no key, paste it, test it and press Save and generate, without leaving what you were doing. Preferences, Generation has "Confirm before runs over" an amount.
- A floating Library window (Media button, View, Show Library): move it, resize it, and drag items onto Scene, Canvas, Board or Edit.
- Help: a short guided tour in each studio, Getting Started, Open a Demo, What's New, Report a Problem and Show Logs Folder.
- The full FormCraft icon set: a macOS icon, a document icon for `.fcrft` files, a favicon, a small mark, and the real icon in the title bar, the Home side panel, the welcome and About.
- Starter library: 16 HDRIs as real `.hdr` files, 26 materials and 27 models from Poly Haven; 60 materials from ambientCG; 117 photographs from the Metropolitan Museum of Art, the Cleveland Museum of Art and the Art Institute of Chicago; 10 photographs from Negative Space; 17 archival film clips from the Prelinger Archives; 101 field recordings and foley sounds and 10 music tracks published as CC0 by their creators on the Internet Archive.

### Changed

- Home and its side panel follow the Form family layout used by FormDeck: the real icon and "formcraft by nodemode-ai", Start, Recent, Library, Outputs, Demos and Starter library with counts, a Demos page with categories and search, and Local only, Preferences and About at the bottom.
- Every starter pack now comes from its publisher's own website. Each licence is confirmed by two statements read on that publisher's site (the site licence page and the item's own page or record), recorded in the pack with the date. Packs whose files came from GitHub mirrors (Kenney, KayKit, the Khronos samples) or from sites that ask AI agents not to fetch from them (OpenGameArt, Free Nature Stock, and itch.io download links, which removed the Quaternius packs) were taken out.
- The Prelinger clips carry the Creative Commons Public Domain Dedication, shown as "Public domain dedication"; everything else in the starter library is CC0 1.0.
- Snapping in Scene defaults to 0.1 m, 5 degrees and 0.1 scale.
- Board: Shift, not Alt, skips snapping while dragging.

### Fixed

- A restored project keeps its current name, not "Untitled scene (recovered)".
- Preferences, Agents shows a project grant under the project's current name after a rename.
- A Scene recording or a generated result identical to an earlier one gets its own library item.
- Keys are no longer read from the system keyring at start-up, which could show Keychain prompts on macOS. A small index of which providers have keys, and their last four characters, is kept instead.
- Download and install refuses while jobs are running.
- Dropped files that are programs or not media are named and left out.
- The Edit welcome card no longer covers the empty timeline.
- The Canvas prompt no longer keeps Generate off after you type a prompt. On short windows it folds to one line so the canvas stays usable.
- After a crop or extend, Canvas generation sends the composed picture and the mask, not the original picture.
- Opening an Edit project or demo no longer shows an empty timeline: the studio started blank while the project was still loading and kept the blank one.
- The Media button was unstyled in Scene, Canvas and Board, the shortcut cheatsheet cut off its right column, and "About this asset" showed broken evidence links.

### Checked

- Type check, production build, 1186 frontend tests, 478 engine tests, the engine self-check, the version check, the skills check and the agents check pass on Linux. No test was added or changed.
- The built app was driven end to end in a headless browser against the engine at 1440x900 and 1100x700: the welcome and Home, the Demos page, all six demos, every studio's tour and empty state, Scene multi-select, copy and paste, camera view and a recording that showed in Jobs and the library, Canvas text, selection, blend, crop and the key sheet, Board align, arrows and undo, an Edit dissolve with lock, solo and preview quality and an engine MP4 export (H.264, 1280x720, 16 s), the Library window dropping an HDRI on Scene and a photo on Board, the starter browser, every Preferences section and the Help menu.
- Every starter pack validates (17 packs, 653 items, 118 MB): each file opens, sizes match, and each pack records two licence statements from its publisher's own site. Each source's robots.txt was read, and nothing was fetched from a site or path it closes to AI agents.
- A mechanical comparison of FormCraft's code and files with ArtCraft's (identical files, and every run of six normalised lines) found no identical file and no shared code. The one match is a provider's own list of voice names in the model catalogue, present since 0.2.0. Nobody who changed FormCraft read ArtCraft's source, and the source was deleted from the build machine.
- Not run: the macOS and Windows desktop builds and `cargo check` (no GTK here); native dialogs and Keychain; a generation against a provider; the Canvas extend round trip with a real key.
- Known: Esc on a new Board note with text deletes it; "Add and use" from the starter library puts a second Edit clip on a new track; Scene Record has no duration setting; the restore prompt can appear for a demo copy that was only opened; the cheatsheet's Display menu row shows no key.
- Esc closes the Jobs popover on the first press when a tour has run.

## 0.10.0 · 2026-11-29

A usability release, made after the first day of real use on macOS.

### Fixed

- Scene, Record: a recording no longer stops at 1 or 2 percent. The window's own video encoder could wait for ever on an event the macOS webview may never send. Record now sends frames one by one to the engine's ffmpeg when it has one and uses the window encoder only as a fallback. Every wait has a time limit and fails with a plain message and Retry.
- Scene, Record: Stop returns you to the studio within about two seconds, puts the playhead pose back and says nothing was kept. A recording left open by a closed window no longer blocks new ones.
- Scene, Record: recordings use the timeline's frame rate and length instead of a fixed 30 frames a second. Entering Record no longer drops the selection.
- Agents: "Remember this choice" now covers every window action from that agent. It was saved per command, so each new command asked again.
- Agents: scene tools that said rotations were in degrees passed them through as radians. They are degrees now.
- Projects: an export with no path, including the agent export tool, no longer writes to the Downloads folder. It goes beside the project's saved file or into the app's projects folder, never replaces a file, and returns the path.
- Quit on macOS waits for the Save, Don't Save, Cancel question.
- The "Saved" toast, tooltips and menus no longer cover controls: toasts sit in a reserved strip above the status bar, and tooltips, menus and dropdowns stay between the title bar and the status bar.

### Added

- Projects: Save, Save As, Save a Copy, Open Recent, Export, Reveal and Close in the File menu of every studio, with a native save dialog that remembers the last folder. The title bar shows Saved, Edited or Saving.
- Projects: Scene and Canvas changes are autosaved to the app's own folder, and after a crash the next launch offers to restore them.
- Scene: orbit, pan and zoom toward the pointer with mouse or trackpad, fly with the right button and WASD, frame the selection with F, view presets, orthographic view, a corner axis gizmo and a navigation help card.
- Scene: display modes (Solid, Wireframe, Solid with wire, Material preview, Bounding box), viewport toggles, and "Display as" per object. Display modes never change a capture or a recording.
- Scene: materials with colour, normal and roughness maps, tiling, glow and opacity, and an environment image saved with the project.
- Scene, Record: with "Also save depth and mask" on, a recording also saves a depth video and a mask video.
- Agents: Ask every time, Ask once per session, Always allow in this project and Always allow everywhere, per agent program; a spending switch that is off by default; and a list of what is allowed, with Revoke.
- Agents: 19 scene tools, 93 tools in all: list, add many, delete, select, group, cameras, mode, timeline keys in batches, duration and frame rate, record start, status and stop, save, export, open, and `scene_schema`, which describes the formats.
- A title bar Agents button with a running dot and a waiting count, and View menu entries for agents and panels.
- Home opens on "What do you want to make?", with recent projects, demos and the starter library. A short welcome runs on first launch and can be skipped. The app icon opens a menu of every studio and tool.
- Six demo projects, one or more per studio, that open as unsaved copies and need no key.
- A starter library of CC0 content: 294 3D models, 40 materials, 10 environments, pictures, sprites, 29 video clips and 149 sounds, 43 MB in all. Each item keeps its licence, author and source. See `assets/starter/CREDITS.md`.
- Rendering: the engine finds ffmpeg through one resolver that follows formai-binaries, a render service for image sequences and joined clips, a Rendering section in Preferences, and "Send to FormEncoder".
- Preferences, Files and Output: output folder, ask where to save, save finished results automatically, and a file name template with a live preview.
- Keyboard: Blender-like and Maya/Unity-like presets, swap on conflict, import and export, search by pressing a key, and a cheatsheet on `?` or by holding Ctrl or Cmd.
- Edit: in and out points, loop, cut, fades with a dip to black, an add-media menu and a hint line.
- Canvas: a Layers panel, export as PNG, JPEG or WebP, and copy to the clipboard.
- Board: undo and redo in the grid, export the board as a picture, and "Make prompt" from the board's notes and tags.

### Changed

- Scene: the panels are docked and no longer float over the view: one toolbar row that never wraps, outliner on the left, inspector on the right, the shot box under the view, and a bottom strip that grows into the timeline. Columns resize, fold and are remembered. File has "Reset layout".
- Scene: the outliner scrolls, has a search box, a count and collapse all.
- Agents: an ordinary request shows as a small card at the top right that names the action in plain words and queues requests, instead of a dialog that blurs the window. The dialog is kept for spending and risky steps.
- Preferences, Connections: each key says where it is stored. Keys found in the fallback file move into the system keyring at start-up.
- Results: feed cards, the lightbox and the library offer the same actions in the same order. Pending cards show the cost; failed cards give the reason and Retry. The jobs list is grouped.
- Create: the model button shows the full name, the picker pins Favourites, Recently used and Recommended, Generate reads "Add key" when the model has none, and the page switch is a fixed bar.
- New project offers the things people make and opens the right place.
- Names: "3D object" is "3D model", the transform space "World" is "Global", the Board view "Canvas" is "Freeform".
- File names never replace a file: a second copy gets `_1`, `_2`.

### Checked

- Type check, production build, 1186 frontend tests, 478 engine tests, the engine self-check, the version check, the skills check and the agents check pass on Linux.
- The built app was driven end to end in a headless browser against the engine: first launch, Home and the six demos, every studio at 1100x700 and 1440x900, Scene navigation and display modes on the corridor demo, a two second recording with depth and mask (60 frames at 30 a second, not black), Stop at 30 percent (usable in 1.2 s, no ffmpeg left running), the forced window-encoder stall (an error with Retry after 12 s), save and re-import, the close question, the restore prompt, the agent tools over MCP with the request card and a project grant, the starter library and all 17 Preferences sections.
- No test was added or changed.
- Not run: the macOS and Windows desktop builds and the macOS webview, where the recording fault was reported; native save and open dialogs; the system keyring on a real Mac or Windows PC; a real FormEncoder; a generation against a provider. Canvas, Board and Edit were opened and their new controls exercised by the agents that built them, but not in the final end to end pass.
- Known: a restored project can be named "Untitled scene (recovered)" when it had another name; a project grant keeps the project's old name after a rename; a recording identical to an earlier one is merged into the earlier library item.

## 0.9.4 · 2026-11-28

### Changed

- OBJ and STL files open in the 3D viewer, show a preview and a cover, and can be placed in a scene. They are converted to GLB in the window, as FBX files are, and show in neutral grey, because the library keeps no material file beside them. Mesh tools preview them too. USDZ and DAE are still stored only.

### Fixed

- A private file restored from its backup copy is readable by you alone from the moment it is opened, as a newly written one already was.
- The library picker shows the "stored, cannot be previewed yet" note for 3D formats the viewer cannot show, as the library and the upload dialog do.

### Checked

- Type check, production build, 1186 frontend tests, 478 engine tests, the engine self-check, the version check, the skills check and the agents check pass on Linux. A small OBJ and a small STL were converted through the built app in a headless browser.
- Two assertions in the viewer's format test that said OBJ is unknown and cannot be previewed now expect the opposite. No test was added.
- Not run: the installer, the engine freeze, the desktop build, and a generation against a provider.

## 0.9.3 · 2026-11-28

### Changed

- Every package carries the LGPL 2.1 text as `licenses/LGPL-2.1.txt`, for the WebKitGTK, GTK and libsoup libraries the AppImage includes. NOTICE and LICENSES.md say so.
- The desktop engine no longer ships source maps: its interface files drop from 26 MB to 8.5 MB.
- The installer uses Python 3.12 when it is present, since that is the tested version, and says which Python it chose when it has to use another.
- The README and wiki say which 3D formats open (GLB, glTF, FBX), which are only stored (OBJ, STL, USDZ, DAE), what can be exported, and that only the Linux build has been opened so far.

### Fixed

- Keys: with no system password store, the key file and its folder are readable by you alone from the first write. Before, each save made the file with default permissions for a moment.
- Preferences, Connections: the key note names the store the last save really used.
- Upload and library: a 3D file the viewer cannot show says it is stored and can be downloaded, but cannot be previewed or placed in a scene yet.
- Agents: a generate request with no cost estimate no longer offers "Remember this choice", which did nothing there.
- `./formcraft agents sync --check` fails when the engine's list of window tools and the manifest's list differ, and names the tools.

### Checked

- Type check, production build with no source maps, 1186 frontend tests, 478 engine tests, the engine self-check, the version check, the skills check and the agents check pass on Linux.
- Not run: the installer and the new CI install job, the engine freeze, the desktop build, and the window in a browser.

## 0.9.2 · 2026-11-28

### Changed

- FormCraft is released. The README says so, carries the current description, and ends with a note that it is still being developed and tested.
- Agents: a new agent program starts at Ask. Programs you already set to Allow or Ask keep that setting.
- Preferences, Connections: the ComfyUI address field is gone. Nothing used it.
- The Captions tab and the empty Scene and Video preference panes are hidden until they do something.

### Fixed

- Agents: "Remember this choice" on a generate approval covers later generates only up to the cost you approved; a dearer one asks again. Before, it covered every later generate at any cost. Approvals remembered before this version ask once more.
- Agents: with the window closed, a studio tool answers `window_required` and says to open the FormCraft window. Before, it answered "Unknown tool".
- Agents: in a copy of the repository with nothing installed, a tool call says to run `./formcraft install`. Before, it said another formcraft may be starting.
- Agents: `.mcp.json` starts the server from any subfolder of the repository.
- Preferences, Connections: the key note says where keys are kept on this computer, the system password store or a private file.
- Badges, card buttons, the star hover, presenter text and colour picker handles follow the chosen theme. The export result list shows the app's own check icon.
- NOTICE and LICENSES.md describe what the Linux packages really contain: only the AppImage carries WebKitGTK, GTK and libsoup, and neither file promises a licence file the build does not make.
- The skills check compares the tool list with `agents/manifest.json`, so CI no longer skips it.

### Checked

- Type check, production build, 1186 frontend tests, 478 engine tests, the engine self-check and the version check pass on Linux. The agent server was run in a copy with nothing installed.
- Not run: the desktop build, a generation against a provider, and the window itself in a browser after these changes.

## 0.9.1 · 2026-11-25

### Fixed

- The terminal draws in its own font and colours: the engine page's content security policy blocked the terminal's style elements. Styles now allow `'self' 'unsafe-inline'`, as the family does; scripts still need their hash.
- A second window's dock says that another window holds the key and what to do, instead of "Only the formcraft window can do this."

### Checked

- The dock and Home were run in Chrome against the live engine, also with the CPU and network throttled: the terminal connects, the policy does not block its socket, and nothing shifts when the dock opens.

## 0.9.0 · 2026-11-25

### Added

- The Form family terminal dock (2.2.1): terminals and Claude Code, Codex, Cursor and Antigravity tabs under View, with its place reserved so nothing jumps. The engine gains the terminal routes, a window key the page claims once, and one-use tickets for the terminal stream. Agent tabs follow the Agents switch in Preferences and say so when it is off.
- Antigravity support: `./formcraft agents install` writes the MCP entries for Claude Code, Codex, Cursor and Antigravity and installs the skills; `agents sync` keeps the mirror and manifest in step; an Antigravity tab in Preferences.
- A test suite: 1,184 interface tests (vitest) and 477 engine tests (pytest), run by `./formcraft test` and in a `tests` CI job. `docs/TESTING.md` says how.
- Community files: a code of conduct, a contributing guide, a security policy, an editor config and the wiki workflow.

### Changed

- Home follows the family layout: brand, open projects, an Agents entry, the local library note, a side panel you can resize and hide, an Examples row.
- New requirements: `@xterm/xterm` 6.0.0 and `@xterm/addon-fit` 0.11.0 in the interface; `websockets`, `ptyprocess` and, on Windows, `pywinpty` in the engine. All are recorded in `LICENSES.md` and `NOTICE`.

### Fixed

- Curves: the value before the first key of a curve with a linear lead-in.
- Edit timeline: a clip placed on a track that does not exist stays on its own track instead of vanishing.
- Feed: the last viewed item is remembered when the stored value was malformed.
- Planner: a rising seed wraps inside the option's range.
- Themes: an accent that is not a 3 or 6 digit hex colour falls back to the default tint.
- Scene pack: bones named `CC_Base_Hip` map to the hips.
- Vite dev: the `/api` proxy carries web sockets.

## 0.8.3 · 2026-11-04

### Changed

- The README follows the Form family layout, with screenshots of the Scene, Edit, Canvas and Board studios under `docs/images/`.

## 0.8.2 · 2026-11-03

### Changed

- The unified v3 app icon replaces the old one in the desktop app, the web favicon and the README.
- The compiled app is named FormCraft: the bundle product name, the window titles and the page titles.
- The repo is now co-owned by gbarnai in CODEOWNERS.

## 0.8.1 · 2026-11-02

### Changed

- The README follows the form family layout:
  - the app icon at the top
  - version, Node.js, Python and licence badges
  - a stack and scale line
  - highlights that include the Edit studio, agents, and desktop apps and updates
  - separate desktop and agent commands in Quick Start
  - the MCP variables
  - an up-to-date architecture tree
  - a Development section, a phase-by-phase Status and Contributors

## 0.8.0 · 2026-11-02

### Added

- Agents can now use formcraft through MCP.
  - `formcraft mcp` speaks both current protocol versions on stdio. It attaches to a running app, or starts its own engine and stops it when the client leaves.
  - 44 engine tools cover status, models, plan and estimate, generate, jobs and waiting, the library, folders, tags, characters, prompt history, projects, sounds and the starter pack.
  - 30 studio tools run through the open window, including commands, Edit timeline building and export, scene staging and capture, and canvas and board.
- Consent:
  - Agents are off until you switch them on in Preferences, Agents.
  - Each client can be set to allow, ask or deny.
  - Risky calls ask in the window.
  - `generate` needs an accepted cost.
  - The token stays in the data folder, and the activity list has a Stop button.
- Two Claude skills: one for changing this repository and one for driving the app. The repository also has client configs for Claude Code, Codex and Cursor.
- Release groundwork:
  - CI that builds and type-checks on three systems.
  - Release notes from this changelog.
  - Per-platform MCP bundles and a Linux tarball.
  - A bundled `form-app.json`, and licence texts shipped with the app.
  - An Updates section in Preferences for in-app updates, which needs the owner's signing key.
- A `.fcrft` export also writes a `.preview.webp` for FormPortal.
- A new app icon.
- A wiki, a branching guide, a ledger audit (every studied feature now has a status) and a test plan for later.

### Changed

- The Edit studio's commands do real work from menus and the keyboard editor. In v0.7.0 they were placeholders.
- The app attaches to an engine that is already running for the same data folder.

### Fixed

- The frozen engine can run as the MCP server.
- A call made right after the window reloads is no longer lost.
- Remembering an approval covers only that command.
- Window tools appear for clients that list tools once.

### Not yet

- The LGPL text and the written offer for ffmpeg are not yet files in the repository, so they do not ship.
- The updater has no signing key or feed until formcompiler provides them.
- Not yet tried on macOS or Windows, with real MCP clients, or with Claude Desktop and an `.mcpb`.
- The formcompiler and FormPortal changes are written up for the owner, not made.

## 0.7.0 · 2026-11-02

### Added

- The Edit studio, a multi-track video editor. Overlay, main and audio tracks hold video, images, audio, text, stickers, shapes and effect clips. Edits are projects: they autosave, reopen from Home and travel as `.fcrft` files with their media.
- The timeline. You can move, trim, split (both sides, or keep the left or right), ripple, duplicate, extract and recover audio, mute, hide and change speed with or without keeping pitch. It also has snapping, a marquee, bookmarks with notes and colours, zoom, keyframe lanes and a curve editor with presets and saved curves. Every change undoes in one step, and the keys can be rebound in Preferences.
- The preview shows the exact frame. You can move, scale and rotate on the canvas, edit text in place, edit masks, show grid and safe-zone guides, type a timecode and save a snapshot.
- Effects and finishing:
  - blur
  - nine mask kinds with feather, invert and stroke
  - keyframes on any value that can move
  - text styling with a font picker
  - shape stickers
  - backgrounds in colour, gradient or blur, with formcraft's own presets
  - an original library of 24 sounds
- Export to MP4 or WebM, to disk and to the library. The export panel checks what this computer can encode, in the window or in the engine, and says plainly what is missing. The studio is locked while it renders, and Cancel always cleans up.
- Add to edit from the Scene studio's shots, the lightbox and the library.
- A shared media panel that drags library items into Canvas, Board and Scene.
- Open in formcut and Send to formvfx for files, when those apps are installed.

### Fixed

- Shortcuts follow the edit that is open after switching projects.
- Keyframes at zero survive reopening.
- The first frame shows right after opening a project.
- Delete removes a selected mask point before the clip.
- An export left running when the window closes is stopped.

### Not yet

- Captions are a placeholder tab.
- formcut and formvfx receive files only. Their own project formats and sending results back come later.
- The two preview preferences (WebGPU, preview quality) are not used yet.
- Only checked in Chromium and against the engine here. Not yet checked on WebKitGTK, WKWebView or WebView2, or with real H.264 sources.

## 0.6.0 · 2026-11-02

### Added

- Worlds are places now: a World Labs world opened in the Scene studio becomes its environment at true scale, with its real floor for placing things, its panorama as background and light, and the camera inside at eye height. Every file a world comes with is kept.
- Generate from inside the scene: an object, a character or a world, from a prompt, a picture or the current frame, landing sized and placed. Characters come back rigged (or get an automatic skeleton) and can be posed and animated; props can go into a character's hand.
- A prompt bar on the stage: describe the shot, pick the model, Generate from the camera; characters in the frame send their reference picture so the same person appears shot after shot; results line up on the stage and Animate turns a still into a clip.
- Real materials and light: models keep their textures and finishes, with filmic tone mapping, sky and world lighting, and soft shadows, the same in the live view, stills and recordings.
- A starter pack you can install from the presets: CC0 characters, sets and skies, checked file by file.
- Two new verified models: a rigged-character model and a rigging model.

### Changed

- The Scene studio's Generate panel is replaced by the prompt bar.

### Fixed

- A scene exported and opened on another computer keeps its characters' reference pictures and its results strip, so the next shot still shows the same people; a reference that has gone missing is redrawn or skipped instead of stopping the shot.
- The prompt bar no longer moves when the inspector opens or a new result arrives; Generate world and Generate object start on the recommended model; character portraits include the whole face.

### Not yet

- Everything here was checked against provider mocks and software rendering; the first real run with fal and World Labs keys is the true test (collider and panorama alignment, the rigged files' bone names).
- The video editor arrives in the next turn.

## 0.5.0 · 2026-11-02

### Added

- The Canvas studio: start from your files, the library or a blank canvas in nine sizes; paint, erase, draw shapes, place pictures and 3D models, transform them, and paint an inpainting mask; Generate sends inpainting models the picture and the mask, and edit models the whole composition with your references; results stay in a strip beside the canvas and load as the new base on a click. Canvases are projects, and Edit image opens any picture from the lightbox, the Library or Create.
- The Board studio: boards of pictures, videos, notes, colours and links in a fast grid with sections, ratings, tags, search, filters, a palette in the inspector, Present and Use as reference, plus a free canvas view with groups, snapping, text notes, Fit to grid, Pack collage and Auto-group. Boards save themselves.
- Background change: swap a video's background or scene from a reference picture, with six verified video-edit models, examples made by formcraft, and history that remembers your settings.
- Remove a region now works on video: paint the mask on a frame and the engine makes the mask video the model needs.

### Changed

- The Canvas and Board studios load their heavy parts only when you first open them, so start-up stays light.
- Closing the window asks about an unsaved canvas too, and waits for a board's last save.

### Not yet

- fal's acceptance of the engine's mask videos and the mask colour one eraser model expects are unconfirmed until a real run.
- Dragging a library item straight onto the canvas or a board; use Edit image, the library picker or a file drop.
- The Edit studio (the video editor) arrives in the next turn.

## 0.4.0 · 2026-11-01

### Added

- The Scene studio: stage characters, props, sets, shapes, lights, water, image and video planes, 3D models and worlds in 3D, with a selection outline, a move, rotate and scale gizmo with snapping, a Blender-like grab, a free camera, groups, copy and paste, and 64 steps of undo.
- Cameras: up to six, camera view with a frame that matches the output exactly, five aspect ratios, a focal length control from 10 to 200 mm, and Build and Record modes.
- An original starter kit made in code: six rigged characters, five creatures, 29 objects, six sets, six shapes, five skies, 18 motions and 14 poses.
- Posing: bone markers and a rotation gizmo, a pose library (the kit's poses and your own), and a skeleton overlay that never reaches an output.
- The timeline: keyframes with easing presets and a curve editor, animation strips that move, trim, loop and cross-fade, embedded clips from your models, an animation library with your own animation files, and playback that matches the recording frame for frame.
- Output: Capture saves a PNG (optionally with depth and mask images), Record renders an H.264 MP4 at 30 fps, and the result goes straight to Make image or Make video.
- Generate from the scene: send a camera's frame as the source image of an image model, with a preview of the latest result.
- Scenes are projects: New, Open, Save, Save as copy, Revert, Export as `.fcrft` (with every file the scene uses), a cover on every save, and a prompt before closing with unsaved work.
- Open in Scene from the lightbox and the Create pages, and files dropped on the Scene studio land where you drop them.
- Mesh tools: split a model into parts, clean its topology, segment it or remesh it.
- FBX files are converted to GLB on upload, and 3D uploads can be marked as an object, character, creature, set or animation.

### Not yet

- Recording on Linux needs a webview with an H.264 encoder or a system ffmpeg with one; the bundled LGPL ffmpeg has none, so Record says so when neither is there.
- The Canvas, Board and Edit studios arrive in later phases.
- No run against the real fal or World Labs services, and no run on a real Mac or Windows PC, was possible from the build environment.

## 0.3.0 · 2026-11-01

### Added

- The Library studio: folders (nested, coloured, starred, with covers), tags, favourites, hidden items, renaming, search and sort, a grid that stays smooth at ten thousand items, marquee and keyboard selection, a context menu, bulk actions and drag and drop onto folders; runs with several results show as one group.
- Characters: save a person or a look from an image and mention it with @ on the Image and Video pages; its image is sent as a reference.
- Prompt history on the create pages, and the prompt of each generation in the Jobs list.
- 3D object and World pages on Create, with a model viewer (GLB, glTF) and a Gaussian splat viewer (SPZ, PLY, SPLAT, KSPLAT, SOG) in the lightbox, and covers for 3D items in the feed and the library.
- Tools: Angles with an orbit sphere, Remove background, Remove a region with mask painting, a Frame extractor, and Storyboard (shots, a timeline, playback, keyboard transport and a sketch tool).
- Projects as `.fcrft` files that carry their media: New Project, Open Project (a native dialog in the desktop app), files opened from the system or dropped on the window, and recent projects on Home.
- Lightbox tags and favourites, and hand-offs from the lightbox to Remove background, 3D object and World.

### Not yet

- Removing a region from a video needs a mask video, which arrives with the video tools (Phase 15). FBX preview and conversion arrive in Phase 12; Open in Scene with the Scene studio.
- No run against the real fal or World Labs services was possible from the build environment.

## 0.2.0 · 2026-11-01

### Added

- Create works: Image, Video and Audio pages with a prompt box, a model picker, the options each model offers, references from your files or the library, and a feed where runs appear at once, show their stage and land as results.
- fal and World Labs connections through their official APIs and your own keys, with a Test button in Preferences, Connections.
- A model catalogue of 112 models (image, video, music, sound, voice, 3D object, world, camera angles, background and region removal, upscaling), each checked against the provider's own schema and price page.
- Dollar estimates before every run, labelled as estimates, with a details view and an optional check before runs of $1.00 or more.
- Generation jobs that keep going across an engine restart without being sent twice, can be cancelled, retry what is safe to retry, and explain failures in plain words (key, balance, input, content policy, service down).
- The lightbox (zoom, pan, video, waveform audio, the prompt and options used), the library picker and browser, the upload dialog, Recreate and Make video.
- Preferences: Enter to generate, images per run, confirm before costly runs, how to handle options a model does not offer, and the model list layout.

### Changed

- Generation jobs run in their own lane, so long video runs never hold up imports and downloads.

### Not yet

- 3D object and World pages, the tools, the library manager and the other studios arrive in later phases.
- No run against the real fal or World Labs service was possible from the build environment; request shapes were checked against their published schemas and a mock.

## 0.1.0 · 2026-11-01

### Added

- The app is formcraft (renamed from the planning name), at nodemode-dev/formcraft, with `.fcrft` project files.
- The desktop shell: a rounded splash card that shows at once, a main window that appears whole with no white frame, the macOS overlay title bar with centred traffic lights, single instance, `.fcrft` files handed to the window, links to fal, World Labs and GitHub opened in the browser, and a folder picker.
- The local engine: jobs with real states, progress, cancel, timeouts and restart recovery; a live event stream; a content-addressed library with thumbnails, video posters, durations and safe downloads; provider keys in the system password store; settings; and the cost-estimate contract (prices arrive with the providers).
- ffmpeg the family way: an ffmpeg any family app already installed is reused; otherwise the LGPL build is downloaded on first run and checked file by file.
- The window: the title bar with menus (native on macOS), caption buttons on Windows and Linux, command search, the document tab, the studio switcher, the status bar with the Jobs list as the generation queue, Home with studio and tool tiles and the library views, file drop and Import..., and Preferences with thirteen sections including fal and World Labs keys.
- One rebindable shortcut registry with an editor, two presets, conflict handling and a hold-to-show cheatsheet; four original alert sounds, off by default.
- Install, boot, engine, frontend, freeze, desktop build, selfcheck and version commands for macOS, Linux and Windows.
- `LICENSES.md` lists every dependency and asset by side; NOTICE summarises what travels with the app.

### Not yet

- The studios and tools are placeholders until their phases (providers and the prompt box next).
- Run on Linux only so far: macOS and Windows builds are written and type-checked but have not been run on those systems.

## 0.0.1 · 2026-11-01

- The repository exists: Apache-2.0 licence with "Copyright 2026 NodeAgentc, Inc." at the top, NOTICE, agent and clean-room rules, commit attribution turned off, and a planning-stage README.
- No application code yet: the behaviour specification and dev plan ship in the planning sidecar and wait for the owner's approval.
