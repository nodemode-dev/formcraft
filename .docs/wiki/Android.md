# Android

formcraft for Android (new in v0.14.0) is the same window and the same engine as the desktop app in one APK, for Android 14 (API 34) or later on 64-bit Arm (arm64-v8a). Chaquopy runs the engine's Python inside the app on 127.0.0.1, and an Android WebView shows the window from it. The shell is the family's shared Android frame (first written for FormPDF) with formcraft's names. The Android build is **in testing**: the APK builds in formcompiler's experimental android extra and is in the v0.14.1 release, but nobody has run it on a physical device yet. `android/README.md` and `android/HASHOUT_LOG.md` are the shell's own notes; the user-facing page is [[Manual-Android]].

## Layout

| Path | What lives there |
| --- | --- |
| `android/app/src/main/java/ai/nodemode/formcraft/MainActivity.kt` | the WebView, the form factor it injects (`window.__FORM_PLATFORM__`), the window key, opening a viewed or shared `.fcrft`, the file chooser (ACTION_OPEN_DOCUMENT), the Back button, the Termux bridge |
| `android/app/src/main/java/ai/nodemode/formcraft/Engine.kt` | starts the engine once, publishes it through the engine provider, clears it when the engine stops |
| `android/app/src/main/java/ai/nodemode/formcraft/Files.kt` | the data folder, copying an opened project in (4 GB cap), the Android Keystore key that seals the engine's keys file |
| `android/app/src/main/java/ai/nodemode/formcraft/EngineProvider.kt`, `Termux.kt` | the family's shared files, unchanged but for the package line |
| `android/app/src/main/java/ai/nodemode/formcraft/FormcraftApp.kt` | the application object that holds the engine |
| `android/app/build.gradle.kts` | minSdk 34, targetSdk and compileSdk 35, arm64-v8a only, the version from `src-tauri/tauri.conf.json`, signing, the Chaquopy block (Python 3.13) |
| `android/app/src/main/AndroidManifest.xml` | the activity, VIEW and SEND filters for application/x-formcraft-project |
| `backend/formcraft_android.py` | the engine's Android entry |
| `backend/requirements_android.txt` | the engine's packages for Android |
| `setup/build_android` | the whole build, from the repository root |
| `setup/android_wheels.py` | builds pydantic-core for Android and fetches the Chaquopy runtime |

## How the APK is built

```sh
setup/build_android 0.20.1
```

The build machine needs Java 17, the Android SDK (`ANDROID_SDK_ROOT` or `ANDROID_HOME`), Node 22, Python 3.13 as python3.13 (Chaquopy's build Python must match the app's) and Rust with the `aarch64-linux-android` target. The script installs NDK 28.2 unless `NDK_HOME` names one. It builds the window, makes a venv with maturin 1.16.0, builds pydantic-core with `setup/android_wheels.py` (the Chaquopy runtime comes from Maven Central, or Google's mirror of it, and must match a pinned SHA-256), stages only `backend/app` and `backend/formcraft_android.py` with the built window, fetches the `aarch64-linux-android` FFmpeg from formai-binaries (release 7.1.5-3, every file checked against `backend/app/services/ffmpeg_record.py`) into the staged jniLibs folder for arm64-v8a as `libffmpeg.so`, `libffprobe.so` and their libraries, and runs Gradle. The result is `release-dist/formcraft-<version>-android-arm64.apk`.

Signing: the family's release key when `FORMAI_ANDROID_KEYSTORE`, `FORMAI_ANDROID_KEYSTORE_PASSWORD`, `FORMAI_ANDROID_KEY_ALIAS` and `FORMAI_ANDROID_KEY_PASSWORD` are set (the older `FORMPDF_ANDROID_*` names still work), Android's debug key otherwise. The build stops when the FFmpeg release or its record is missing, unless `FORMAI_ANDROID_ALLOW_MISSING_BINARIES=1`.

In a release, formcompiler's android extra runs `setup/build_android "$FORMCOMPILER_VERSION"` on ubuntu-24.04 with Python 3.13, Java 17 and the Rust Android target. It is experimental: a failure does not block the desktop release. There is no Android job in this repository's CI.

## What works and what does not

| In the APK (as the code is written; not tried on a device) | Not on Android |
| --- | --- |
| the whole window and engine: the studios, generation with the user's keys, the library, projects | the starter library and the demo projects (`assets/` is about 150 MB, so it is desktop only) |
| video and audio with the FFmpeg the APK carries | terminal tabs and the desktop agent programs |
| the Assistant with any provider, Ollama by its address | the `formcraft mcp` launcher |
| Claude Code, Codex, OpenCode and Grok Build inside Termux | a save sheet: there is no ACTION_CREATE_DOCUMENT in the shell yet |
| opening `.fcrft` by View and Send (content addresses only) | FFmpeg when the build was made with `FORMAI_ANDROID_ALLOW_MISSING_BINARIES=1` |

## Saving and ACTION_CREATE_DOCUMENT

Every Android save in the Form apps is meant to go through ACTION_CREATE_DOCUMENT: the window writes the file into the app's storage, and the shell opens Android's create-document sheet so the person picks the place. formcraft's shell does not have this yet: `MainActivity.kt` handles ACTION_OPEN_DOCUMENT for picking files but has no create-document path and no download listener. Saves, exports and downloads therefore stay in the engine's data folder inside the app's private storage (FormCraft under the app's files). Adding it means a `save` bridge method in `MainActivity.kt`, called by the window after the engine has written the file, the same way the other Form apps' shells do it.

## Termux

The dock's Termux agents tab (`frontend/src/ui/termux.ts`) asks the shell, through the `FormcraftAndroid` bridge, whether Termux is installed and allowed, and starts claude, codex, opencode or grok in a Termux session. It needs FormCraft allowed to run commands in Termux and `allow-external-apps=true` in Termux's properties file; the tab shows both steps until they are done.

## The contract

1. The shell stays a copy of the family's shared Android shell with formcraft's names: change `EngineProvider.kt` and `Termux.kt` only in step with the other Form apps.
2. Nothing is downloaded and run at run time; programs ship in the APK's `jniLibs`.
3. The provider is exported but answers only callers signed with the same key; the manifest declares no permission of its own.
4. A stopped engine is never handed out again, and a keys file that cannot be unwrapped fails the start with a plain message instead of being replaced.
5. When the save sheet is added, every save goes through ACTION_CREATE_DOCUMENT; never write to shared storage directly.

## Related

[[Architecture]] · [[Releasing]] · [[Manual-Android]] · [[Troubleshooting]]
