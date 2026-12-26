# Android

formcraft for Android (new in v0.14.0) is the same window and the same engine as the desktop app in one APK, for Android 14 (API 34) or later on 64-bit Arm (arm64-v8a). Chaquopy runs the engine's Python inside the app on 127.0.0.1, and an Android WebView shows the window from it. The shell is the family's shared Android frame (first written for FormPDF) with formcraft's names. The Android build is **in testing**: the APK builds in formcompiler's experimental android extra and is in the v0.14.1 release, but nobody has run it on a physical device yet. `android/README.md` and `android/HASHOUT_LOG.md` are the shell's own notes; the user-facing page is [[Manual-Android]].

## Layout

| Path | What lives there |
| --- | --- |
| `android/app/src/main/java/ai/nodemode/formcraft/MainActivity.kt` | the WebView, the form factor it injects (`window.__FORM_PLATFORM__`), the window key, opening a viewed or shared `.fcrft`, the file chooser (ACTION_OPEN_DOCUMENT), the save and folder sheets, the start failure page with Try again, the Back button, the bridge |
| `android/app/src/main/java/ai/nodemode/formcraft/Engine.kt` | starts the engine once, publishes it through the engine provider, clears it when the engine stops; only a successful start is kept |
| `android/app/src/main/java/ai/nodemode/formcraft/Files.kt` | the data folder, copying an opened project in (4 GB cap), copying files out of the Outbox, the Android Keystore key that seals the engine's keys file |
| `android/app/src/main/java/ai/nodemode/formcraft/EngineProvider.kt`, `Termux.kt` | the family's shared files, unchanged but for the package line |
| `android/app/src/main/java/ai/nodemode/formcraft/FormcraftApp.kt` | the application object that holds the engine |
| `android/app/build.gradle.kts` | minSdk 34, targetSdk and compileSdk 35, arm64-v8a only, the version from `src-tauri/tauri.conf.json`, signing, the Chaquopy block (Python 3.13) |
| `android/app/src/main/AndroidManifest.xml` | the activity, VIEW and SEND filters for application/x-formcraft-project, WebView usage statistics off |
| `backend/formcraft_android.py` | the engine's Android entry: `start`, `stop`, `window_script` |
| `backend/app/services/outbox.py`, `backend/app/routers/android.py` | the Outbox and its routes, on Android only |
| `backend/app/services/window_store.py`, `backend/app/routers/window_store.py` | the kept copy of the window's settings, on Android only |
| `frontend/src/ui/android.ts`, `android-save.ts`, `typing.ts`, `finger.ts` | the bridge, saving through the sheets, the on-screen keyboard, finger reach |
| `backend/requirements_android.txt` | the engine's packages for Android |
| `setup/build_android` | the whole build, from the repository root |
| `setup/android_wheels.py` | builds pydantic-core for Android and fetches the Chaquopy runtime |
| `setup/android_start_check` | starts the engine twice with only the Android packages, the second time after a kill |

## How the APK is built

```sh
setup/build_android 0.21.0
```

The build machine needs Java 17, the Android SDK (`ANDROID_SDK_ROOT` or `ANDROID_HOME`), Node 22, Python 3.13 as python3.13 (Chaquopy's build Python must match the app's) and Rust with the `aarch64-linux-android` target. The script installs NDK 28.2 unless `NDK_HOME` names one. It builds the window, makes a venv with maturin 1.16.0, builds pydantic-core with `setup/android_wheels.py` (the Chaquopy runtime comes from Maven Central, or Google's mirror of it, and must match a pinned SHA-256), stages only `backend/app` and `backend/formcraft_android.py` with the built window, runs `setup/android_start_check` on them, fetches the `aarch64-linux-android` FFmpeg from formai-binaries (release 7.1.5-3, every file checked against `backend/app/services/ffmpeg_record.py`) into the staged jniLibs folder for arm64-v8a as `libffmpeg.so`, `libffprobe.so` and their libraries, and runs Gradle. The result is `release-dist/formcraft-<version>-android-arm64.apk`.

Signing: the family's release key when `FORMAI_ANDROID_KEYSTORE`, `FORMAI_ANDROID_KEYSTORE_PASSWORD`, `FORMAI_ANDROID_KEY_ALIAS` and `FORMAI_ANDROID_KEY_PASSWORD` are set (the older `FORMPDF_ANDROID_*` names still work), Android's debug key otherwise. The build stops when the FFmpeg release or its record is missing, unless `FORMAI_ANDROID_ALLOW_MISSING_BINARIES=1`.

In a release, formcompiler's android extra runs `setup/build_android "$FORMCOMPILER_VERSION"` on ubuntu-24.04 with Python 3.13, Java 17 and the Rust Android target. It is experimental: a failure does not block the desktop release. This repository's CI does not build the APK; its `android-start` job runs the start check on Python 3.13.

## What works and what does not

| In the APK (as the code is written; not tried on a device) | Not on Android |
| --- | --- |
| the whole window and engine: the studios, generation with the user's keys, the library, projects | the starter library and the demo projects (`assets/` is about 150 MB, so it is desktop only) |
| video and audio with the FFmpeg the APK carries | terminal tabs and the desktop agent programs |
| the Assistant with any provider, Ollama by its address | the `formcraft mcp` launcher |
| Claude Code, Codex, OpenCode and Grok Build inside Termux | saving finished results to a folder by itself: they are in the library, and Download places them |
| opening `.fcrft` by View and Send (content addresses only) | FFmpeg when the build was made with `FORMAI_ANDROID_ALLOW_MISSING_BINARIES=1` |
| saving, exporting and downloading through Android's save and folder sheets | the output folder settings and Show in Folder |

## Starting

The engine runs in the app's own process, and Android ends that process without a goodbye. The lock in the data folder is therefore nearly always left behind, and on Android a lock from another process is always taken over, because no second process can own that folder. When a start fails, the page says why and offers Try again.

## Saving and ACTION_CREATE_DOCUMENT

The app's data folder is private, so a file that is only written there is lost to the person. Every save goes in three steps:

1. The engine writes the file into `FormCraft/Outbox`: `POST /api/android/outbox` for bytes made in the window, `/outbox/media` for library items, `/outbox/project` for a `.fcrft`.
2. The window calls `save(token, path, name, mime)` on `window.FormcraftAndroid` for one file, or `saveFolder(token, path)` for several. The shell opens ACTION_CREATE_DOCUMENT or ACTION_OPEN_DOCUMENT_TREE, copies, and answers through `__formcraftAndroidDone` with the name Android gave, or with an empty text after a cancel.
3. The window shows its notice only then, with that name, and removes the Outbox copy. What is left is removed at the next start.

`frontend/src/ui/android-save.ts` is the only module that calls these two methods. Save on a project asks for a place each time; the project itself is kept in the app as well.

## Settings, the live link and the keyboard

- A WebView keeps the window's settings by address. The engine uses the port of the last start again when it is free, and `window_script()` puts a kept copy of the settings back before the page loads. Keys and tokens are never in that copy.
- Android can leave the event stream dead without an error. The window asks for an answer on it (`POST /api/events/ping`) on return, when it was quiet for 17 seconds and after its own changes, and replaces a silent stream. The shell sends `form-resume` when the app is in front again.
- The on-screen keyboard only makes the page shorter. Menus close when the width changes and are placed again when only the height does (`typing.ts`). A finger takes the nearest handle within 22 px, a mouse keeps its reach (`finger.ts`).

## Termux

The dock's Termux agents tab (`frontend/src/ui/termux.ts`) asks the shell, through the `FormcraftAndroid` bridge, whether Termux is installed and allowed, and starts claude, codex, opencode or grok in a Termux session. It needs FormCraft allowed to run commands in Termux and `allow-external-apps=true` in Termux's properties file; the tab shows both steps until they are done.

## The contract

1. The shell stays a copy of the family's shared Android shell with formcraft's names: change `EngineProvider.kt` and `Termux.kt` only in step with the other Form apps.
2. Nothing is downloaded and run at run time; programs ship in the APK's `jniLibs`.
3. The provider is exported but answers only callers signed with the same key; the manifest declares no permission of its own.
4. A stopped engine is never handed out again, and a keys file that cannot be unwrapped fails the start with a plain message instead of being replaced.
5. Every save goes through Android's save or folder sheet; never write to shared storage directly, never show a private path, and never say "Saved" before the shell has answered.
6. Nothing about a person or their use leaves the device: no telemetry package, and the WebView's own statistics are off.

## Related

[[Architecture]] · [[Releasing]] · [[Manual-Android]] · [[Troubleshooting]]
