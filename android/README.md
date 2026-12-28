# FormCraft for Android

FormCraft on Android is the same window and the same engine as the desktop app. Chaquopy runs the engine's Python inside the app on 127.0.0.1, and an Android WebView shows the window. It installs on Android 14 (API 34) and newer, arm64-v8a.

## Build

From the repository root:

```
setup/build_android [VERSION]
```

The APK lands in `release-dist/formcraft-VERSION-android-arm64.apk`. Before Gradle it runs `setup/android_start_check` on the staged engine, which starts it twice, the second time after a kill, and stops the build when it does not start. The script's header lists what the build machine needs (Java 17, the Android SDK, Node 22, Python 3.13, Rust with the `aarch64-linux-android` target). It stages only the engine (`backend/app`, `backend/formcraft_android.py`) and the built window, so the APK stays small; the starter library and the demo projects are desktop only.

FFmpeg comes from formai-binaries' `aarch64-linux-android` release, checked against `backend/app/services/ffmpeg_record.py`, and is shipped in `jniLibs/arm64-v8a` as `libffmpeg.so`, `libffprobe.so` and the libraries beside them. Until that release is recorded the build stops; `FORMAI_ANDROID_ALLOW_MISSING_BINARIES=1` builds without it.

Signing: the family's release key when `FORMAI_ANDROID_KEYSTORE`, `FORMAI_ANDROID_KEYSTORE_PASSWORD`, `FORMAI_ANDROID_KEY_ALIAS` and `FORMAI_ANDROID_KEY_PASSWORD` are set (the `FORMPDF_ANDROID_*` names still work), the debug key otherwise.

## What is in the shell

- `MainActivity.kt`: the WebView, the form factor (`window.__FORM_PLATFORM__`: desktop on a window at least 1024dp wide with a mouse or touchpad, tablet from 600dp, phone below; a pen screen is not a mouse), the window key, the window's kept settings, opening a shared or viewed `.fcrft`, the start failure page with Try again, and the bridge `window.FormcraftAndroid`: Termux, `save` (Android's save sheet) and `saveFolder` (Android's folder sheet). `form-resume` tells the window that the app is in front again.
- `Engine.kt`: starts the engine once, publishes it through the engine provider, and clears the provider when the engine stops, fails to start or ends. Only a successful start is kept.
- `Files.kt`: the data folder, copying an opened project in, copying files and folders out of `FormCraft/Outbox`, and the Android Keystore key that seals the engine's keys file.
- `Termux.kt` and `EngineProvider.kt`: the family's shared files, unchanged but for the package line.

## On a device

- Projects: View and Send of `.fcrft` files open them in FormCraft.
- Saving: every save, export and download opens Android's save sheet, several files at once its folder sheet.
- Statistics: the WebView's own usage statistics to Google are off (`MetricsOptOut` in the manifest).
- Agents: the dock has the Assistant (any provider from Preferences, Providers), Ollama by its address, and the Termux agents (Claude Code, Codex, OpenCode, Grok Build) that Termux reports. Termux needs FormCraft allowed to run commands in it and `allow-external-apps=true` in `~/.termux/termux.properties`; the dock shows both steps until they are done.
- Not on Android: terminal tabs, the desktop agent programs, the starter library and demos, and FFmpeg when the build does not carry it.
