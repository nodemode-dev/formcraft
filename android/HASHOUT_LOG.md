# HASHOUT_LOG · android

Rationale for the Android shell, newest first. Times are US Eastern.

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
