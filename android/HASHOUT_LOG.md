# HASHOUT_LOG · android

Rationale for the Android shell, newest first. Times are US Eastern.

## 0.24.1 · 2026-12-29

- **Own window only.** Every app on a device can reach 127.0.0.1. `OwnWindowOnly` in `backend/formcraft_android.py` wraps the whole app, so whatever is under `/api/` needs the window key, a route added later too. The desktop engine is untouched. `/mcp` keeps its own bearer token.
- Pictures, downloads and the event stream cannot carry a header. The shell sets the key as a cookie (HttpOnly, SameSite=Strict) before it loads the page, and the check takes it for GET and HEAD only. A change still needs the header.
- The terminal's socket asked for the key already.
- Run: the engine started through `formcraft_android.start` on Linux, asked with and without the key, and the built window in Chrome with the cookie. No APK was built and no device was tried.

## 0.21.0 · 2026-12-25

- **The start (issue 25).** "the engine stopped before it served: 3" was the engine refusing a lock left by an engine that Android had killed. The reason and the fix are in `backend/HASHOUT_LOG.md`. The shell's part: only a successful start is kept, so Try again and a new window really start the engine again. An engine that ended by itself is forgotten, and its held address is cleared through `stop` first, because `start` answers a held address.
- `Engine.stop()` ran Python on the main thread, up to 10 seconds of a frozen app. It runs on the engine thread now. A turn number keeps an old start, stop or watcher from overwriting a newer one.
- The failure page shows the reason as text that can be selected and copied. `webview_old` has no Try again, because trying again cannot help there.
- **Save sheets.** `save(token, path, name, mime)` is ACTION_CREATE_DOCUMENT, `saveFolder(token, path)` is ACTION_OPEN_DOCUMENT_TREE. Both take files from `FormCraft/Outbox/` only, by canonical path, so a page cannot ask for the keys file. The page is answered after the copy, with the name Android gave, because Android may change the name. A cancel answers an empty text and says nothing; a failed copy answers the same and the shell shows `save_failed`. A folder answers JSON with fewer `files` than `of` when something could not be copied, and the page must say so.
- `copyOut` opens with `"wt"`: plain `"w"` leaves the old end behind when a shorter file goes over a longer one.
- The outbox copy is removed by the page after the answer (`/android/outbox/drop`), and the engine empties the folder at each start. A large video takes its room twice until then.
- **Return to the front.** `form-resume` goes to the window in `onResume`. The WebView pauses in `onStop`, not in `onPause`, so split screen and Android's own sheets keep the window drawing.
- **Kept settings.** `window_script()` is asked for at each new WebView and added before `loadUrl`; added later, the page would paint the default theme first.
- `pointer()` leaves out a device that is also a touch screen or a stylus. A tablet with a pen screen reports a mouse source and got the desktop layout.
- The file chooser dropped bare endings from a list such as `image/*,.glb`, so those files were grey. Endings are looked up as types, and one that Android does not know opens the list to all files.
- A download that nobody handles shows `download_unhandled` and logs the address without its query, 80 characters at most.
- `MetricsOptOut` in the manifest: Android's WebView can send Google usage statistics about the app it runs in. The owner's rule is that nothing about a person's use leaves the device.
- `setup/android_start_check` starts the engine as the app does, with `sys.platform` "android", hard links refused and only `requirements_android.txt` installed, kills it, points the lock it left at a live process and starts again. `setup/build_android` runs it on the staged engine, CI on every pull request.
- Not run on a device: Kotlin compiled, the window driven in Chrome with a stand-in shell, the engine on Linux with the Android packages. Open there: the real sheets, cloud drives as targets, a pen screen, FFmpeg from `jniLibs`, the Keystore key.
- Open: when the engine dies while the window is open, the page stays until it is opened again. `Files.bringIn` turns letters outside A to Z into `_` in the name of an opened project.

## 0.14.1 · 2026-12-16

- `setup/android_wheels.py` takes the Chaquopy runtime zip from Maven Central and, when that fails, from Google's mirror of Maven Central, and checks it against a pinned SHA-256 for 3.13.16-0 either way. In the first formai-build run 37 Android builds asked Maven Central for the same zip at once and several got 429 Too Many Requests (once 404); the mirror serves the identical file, so the hash keeps the second source honest.
- The FFmpeg record names release 7.1.5-3, which has the aarch64-linux-android build, and pins its nine files, so step 4 of `setup/build_android` finds the archive and places FFmpeg in `jniLibs` instead of stopping. 7.1.5-2 had no Android build.

## 0.14.0 · 2026-12-15

- The shell is FormPDF's frame with FormCraft's names (contract C5): Kotlin, Chaquopy 17.2.0 with Python 3.13, AGP 8.13.2, Kotlin 2.2.21, Gradle 8.14.3, minSdk 34, targetSdk and compileSdk 35, arm64-v8a only, `applicationId` `ai.nodemode.formcraft` from formcompiler's catalogue.
- `Termux.kt` and `EngineProvider.kt` are the family's shared files with only the package line changed. The manifest declares no permission of its own; the provider is exported and answers only callers signed with the same key. `EngineProvider.clear()` runs when the engine stops (the activity finishes), fails to start, or its server thread ends (the watch thread).
- The engine's keys file is sealed with a 32-byte key that the shell keeps wrapped by an Android Keystore AES-GCM key (`keys.wrapped` in the app's files) and hands to the engine at start. Keys are never only in memory. When `keys.wrapped` exists but cannot be unwrapped (or the Keystore entry is gone) the engine start fails with a plain message; a new key is made only when none was ever wrapped, so nothing overwrites the old one.
- `Engine.stop()` clears the kept outcome and `formcraft_android.stop()` clears its held address, so a stopped engine is never handed out again.
- Only `.fcrft` opens through View and Send, and only from `content:` addresses (no `file:`), copied with a 4 GB cap; the project is copied into the data folder (`FormCraft/Opened`) and handed to the window, which opens it as a dropped project path.
- The APK stages only the engine and the built window, because the repository is about 150 MB, most of it the starter library and demos in `assets/`.
- FFmpeg is a separate program from formai-binaries in `jniLibs` with `extractNativeLibs` and legacy packaging, every library of its shared build copied beside it, so the programs find them by their RUNPATH. Nothing is downloaded and run at run time.
- The form factor is decided in Kotlin and injected at document start; the window's boot script sets `data-form` before the first paint, so the layout does not jump.
