# Third-party licences · formcraft

Version v0.24.1 · 2026-12-29

formcraft is licensed under the Apache License, Version 2.0 (see `LICENSE`), Copyright 2026 NodeAgentc, Inc. This file lists every third-party item that ships with formcraft or is used to build it, with its version, licence, where it ships and what the licence asks of us. `NOTICE` carries the short list of obligations that travel with the app and points here.

House rules for what may be added: GPL stays out of the distributed app, AGPL is used nowhere, LGPL is allowed only as a separate replaceable binary, MPL files stay unedited, CC BY is credited, CC NC and ND are never used. Every dependency, font, model weight and asset is recorded here and in `NOTICE` before it ships.

How to read the tables: the columns are item, version, licence, where it ships and obligation. Where a row names several packages, the versions in the Version cell follow the same order as the names; a very long group lists "name version" pairs in the Item cell and says so in the Version cell. "Keep the licence text" names the obligation; the full texts (copyright lines, conditions and disclaimers) of everything that ships are in `THIRD-PARTY-NOTICES.txt` at the repository root, written and checked by `setup/notices.py` (section 11). This file stays the human list.

## Contents

1. [Desktop shell (Rust, `src-tauri`)](#shell)
2. [Engine (Python, `backend`)](#engine)
3. [Window (TypeScript, `frontend`)](#window)
4. [Build tools](#build)
5. [System libraries](#system)
6. [Downloaded programs](#downloaded)
7. [ffmpeg: the LGPL build downloaded at first run](#ffmpeg)
8. [Family code ported from formvis](#family)
9. [Original assets](#original)
10. [Not third-party material](#not-third-party)
11. [Where the records disagree or leave a gap](#gaps)
12. [Licence text: SIL Open Font License 1.1](#ofl)
13. [Licence text: MIT (Vite preload helper, three, Spark, fflate, Meshopt decoder)](#mit)
14. [Model catalogue data](#catalogue)
15. [Licence text: BSD 3-Clause (httpx and httpcore)](#bsd)
16. [Downloadable content: the starter pack](#downloadable)
17. [Bundled starter content](#bundled-starter)

The Apache-2.0 text for third-party Apache-2.0 items is the repository's `LICENSE`; it is the same text.

---

## 1. Desktop shell (Rust, `src-tauri`) {#shell}

Versions are exact pins in `src-tauri/Cargo.toml`; `Cargo.lock` holds 497 packages across all targets (47 more than the 450 of v0.7.0, all brought in by `tauri-plugin-updater`; the lock file format is now version 4, written by cargo 1.97). Licences were read from `cargo metadata`.

| Item | Version | Licence | Where it ships | Obligation |
| --- | --- | --- | --- | --- |
| tauri | 2.12.5 | MIT OR Apache-2.0 | Linked into the desktop binary (macOS, Windows, Linux) | Keep the licence text |
| tauri-plugin-dialog | 2.8.4 | MIT OR Apache-2.0 | Linked into the desktop binary | Keep the licence text |
| rfd (brought in by tauri-plugin-dialog) | 0.17.2 | MIT | Linked into the desktop binary | Keep the licence text |
| tauri-plugin-single-instance | 2.5.5 | Apache-2.0 OR MIT | Linked into the desktop binary on Linux, macOS and Windows | Keep the licence text |
| tauri-plugin-updater (Copyright (c) 2017 - Present Tauri Apps Contributors in its MIT file) | 2.14.0 (published 2026-10-14) | Apache-2.0 OR MIT | Linked into the desktop binary on macOS, Windows and Linux; checks the update feed and installs a signed update (v0.8.0) | Keep the licence text |
| Crates brought in by tauri-plugin-updater, permissive: minisign-verify 0.3.0 (MIT), reqwest's TLS stack rustls 0.23.46 (Apache-2.0 OR ISC OR MIT), rustls-webpki 0.103.16 (ISC), rustls-pki-types 1.15.1, hyper-rustls 0.27.10, tokio-rustls 0.26.6, rustls-platform-verifier 0.7.1, rustls-native-certs 0.8.5, subtle 2.6.1 (BSD-3-Clause), untrusted 0.9.0 (ISC), zeroize 1.9.1, tar 0.4.46, filetime 0.2.29, xattr 1.7.0, osakit 0.3.1, objc2-osa-kit 0.3.2, base64 0.22.1, simd_cesu8 1.2.0, simdutf8 0.1.5, jni 0.22.4, security-framework 3.7.0, schannel 0.1.30, zip 4.6.1 (MIT, Windows only) and the others in the full list of this turn | see the Item cell | MIT, Apache-2.0, ISC, BSD-3-Clause, Zlib or a choice among them | Linked (some on one system only) | Keep the licence texts |
| ring | 0.17.14 | Apache-2.0 AND ISC (as written in its crate metadata) | Linked: the cryptography under rustls | Keep the licence text; the crate's own LICENSE file lists the notices of the code it contains, so read it when the installer licence texts are collected |
| webpki-root-certs | 1.0.11 | CDLA-Permissive-2.0 (the Mozilla root certificate list, data) | Linked through rustls-platform-verifier | Permissive data licence: when the data is shared, include its licence text (the crate's `LICENSE` file). Record it in the installer licence texts |
| regex | 1.13.1 | MIT OR Apache-2.0 | Linked | Keep the licence text |
| serde | 1.0.229 | MIT OR Apache-2.0 | Linked | Keep the licence text |
| serde_json | 1.0.151 | MIT OR Apache-2.0 | Linked | Keep the licence text |
| objc2 | 0.6.4 | MIT | macOS binary only | Keep the licence text |
| objc2-app-kit | 0.3.2 | Zlib OR Apache-2.0 OR MIT | macOS binary only | Keep the licence text |
| objc2-foundation | 0.3.2 | MIT | macOS binary only | Keep the licence text |
| cssparser | 0.37.0 | MPL-2.0 (file-level) | Linked, unmodified | Do not edit its source files; keep the licence text; source is the crates.io package of that name and version |
| cssparser-macros | 0.7.1 | MPL-2.0 (file-level) | Linked, unmodified | Same as cssparser |
| dtoa-short | 0.3.5 | MPL-2.0 (file-level) | Linked, unmodified | Same as cssparser |
| option-ext | 0.2.0 | MPL-2.0 (file-level) | Linked, unmodified | Same as cssparser |
| selectors | 0.38.0 | MPL-2.0 (file-level) | Linked, unmodified | Same as cssparser |
| zbus, zbus_macros, zbus_names, zvariant, zvariant_derive, zvariant_utils, endi, zcheapstr | 5.19.0, 5.19.0, 4.3.5, 5.15.1, 5.15.1, 4.2.0, 1.1.1, 1.2.0 | MIT | Linux binary only (D-Bus hand-off of the single-instance plugin) | Keep the licence text |
| async-io 2.6.0, async-lock 3.4.2, async-channel 2.5.0, async-executor 1.14.0, async-task 4.7.1, async-process 2.5.0, async-signal 0.2.14, async-broadcast 0.7.2, async-recursion 1.2.0, async-trait 0.1.92, blocking 1.7.0, concurrent-queue 2.5.0, event-listener 5.4.2, event-listener-strategy 0.5.4, futures-lite 2.6.1, parking 2.2.1, piper 0.2.5, polling 3.11.0, ordered-stream 0.2.0, signal-hook-registry 1.4.8, enumflags2 0.7.12, enumflags2_derive 0.7.12, errno 0.3.14 | Listed in the Item cell | MIT OR Apache-2.0 (some written Apache-2.0 OR MIT) | Linux binary only | Keep the licence text |
| rustix, linux-raw-sys | 1.1.6, 0.12.1 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT (used under MIT or Apache-2.0) | Linux binary only | Keep the licence text |
| tracing-attributes | 0.1.31 | MIT | All three systems (build-time macro of the plugin's logging) | Keep the licence text |
| hermit-abi, tempfile, uds_windows | 0.5.3, 3.27.0, 1.2.1 | MIT OR Apache-2.0, MIT OR Apache-2.0, MIT | In `Cargo.lock` only; not linked on Linux, macOS or Windows (`cargo tree --target ... -e normal`) | None; list them with the lock file if the licence collector reads the lock |
| All other transitive Rust crates of the above | see `Cargo.lock` | Permissive: MIT, Apache-2.0, BSD-3-Clause, ISC, Zlib, Unicode-3.0, Unlicense OR MIT, CC0-1.0 OR MIT-0 OR Apache-2.0. One crate, r-efi, is MIT OR Apache-2.0 OR LGPL-2.1-or-later and is used under MIT or Apache-2.0 | Linked | Keep the licence texts; no build step collects them into the installer yet (section 11). No GPL, no AGPL |

The shell's own files adapted from the owner's formvis shell are listed in section 8.

---

## 2. Engine (Python, `backend`) {#engine}

Versions are the pins in `backend/requirements.txt` and `backend/requirements_macos.txt`. Licences were read from each package's installed metadata (Windows-only and Python 3.11-only rows from the downloaded wheel or the 3.11 environment). Nothing here is GPL, AGPL or LGPL.

| Item | Version | Licence | Where it ships | Obligation |
| --- | --- | --- | --- | --- |
| fastapi | 0.141.1 | MIT | Engine | Keep notice |
| starlette | 1.10.0 | BSD-3-Clause | Engine | Keep notice |
| uvicorn | 0.53.0 | BSD-3-Clause | Engine (plain, without the `standard` extra) | Keep notice |
| h11 | 0.16.0 | MIT | Engine | Keep notice |
| click | 8.5.0 | BSD-3-Clause | Engine (uvicorn dependency) | Keep notice |
| colorama | 0.4.6 | BSD-3-Clause | Engine on Windows only | Keep notice |
| pydantic | 2.14.2 | MIT | Engine | Keep notice |
| pydantic-core | 2.50.2 | MIT | Engine | Keep notice |
| annotated-types | 0.8.0 | MIT | Engine | Keep notice |
| annotated-doc | 0.0.5 | MIT | Engine | Keep notice |
| typing-inspection | 0.4.4 | MIT | Engine | Keep notice |
| typing-extensions | 4.16.0 | PSF-2.0 | Engine | Keep notice |
| anyio | 4.15.1 | MIT | Engine | Keep notice |
| idna | 3.20 | BSD-3-Clause | Engine | Keep notice |
| httpx | 0.28.1 | BSD-3-Clause (Copyright 2019, Encode OSS Ltd) | Engine, bundled in the frozen build; the HTTP client for the fal and World Labs APIs | Reproduce the copyright notice, the three conditions and the disclaimer (section 15 and `NOTICE`); the licence file is `licenses/LICENSE.md` inside the installed `httpx-0.28.1.dist-info` |
| httpcore | 1.0.9 | BSD-3-Clause (Copyright 2020, Encode OSS Ltd) | Engine, bundled in the frozen build; the transport under httpx (needs certifi and h11 0.16 or later, both already listed) | Same as httpx; the licence file is `licenses/LICENSE.md` inside the installed `httpcore-1.0.9.dist-info` |
| python-multipart | 0.0.32 | Apache-2.0 | Engine (upload parsing) | Keep notice and licence text |
| pillow | 12.3.0 | MIT-CMU (HPND style) | Engine (thumbnails, image sizes); its wheels bundle their own codec libraries such as libwebp | Keep notice; the bundled libraries' licences are listed in the wheel's own metadata |
| certifi | 2026.10.23 | MPL-2.0 | Engine (`requirements.txt`, `requirements_macos.txt`); the package with its `cacert.pem`, unedited, used to verify the ffmpeg download's server | Keep notice; MPL files stay unmodified; source is the package on PyPI |
| keyring | 25.7.0 | MIT | Engine (system password store) | Keep notice |
| jaraco.classes | 3.4.0 | MIT | Engine (keyring dependency) | Keep notice |
| jaraco.context | 6.1.2 | MIT | Engine (keyring dependency) | Keep notice |
| jaraco.functools | 4.6.0 | MIT | Engine (keyring dependency) | Keep notice |
| more-itertools | 11.2.1 | MIT | Engine (keyring dependency) | Keep notice |
| importlib-metadata | 8.7.1 | Apache-2.0 | Engine on Python below 3.12 only | Keep notice and licence text |
| zipp | 3.23.1 | MIT | Engine on Python below 3.12 only | Keep notice |
| SecretStorage | 3.5.0 | BSD-3-Clause | Engine on Linux only (Secret Service backend of keyring) | Keep notice |
| jeepney | 0.9.0 | MIT | Engine on Linux only | Keep notice |
| cryptography | 50.0.2 | Apache-2.0 OR BSD-3-Clause | Engine on every system (`requirements.txt`, `requirements_macos.txt`): AES-GCM for the keys file when no system keychain answers, and SecretStorage's dependency on Linux; ships OpenSSL inside its wheel, Apache-2.0 | Keep notice |
| cffi | 2.1.1 | MIT-0 | Engine on every system (cryptography dependency) | None |
| pycparser | 3.12 | BSD-3-Clause | Engine on every system (cffi dependency) | Keep notice |
| pywin32-ctypes | 0.2.3 | BSD-3-Clause | Engine on Windows only (keyring Windows backend) | Keep notice |
| websockets (Copyright (c) Aymeric Augustin and contributors) | 17.4 | BSD-3-Clause | Engine (`requirements.txt`, `requirements_macos.txt`), bundled in the frozen build; the WebSocket protocol under uvicorn for the dock's terminal stream | Reproduce the copyright notice, the three conditions and the disclaimer (`NOTICE`); the licence file is `licenses/LICENSE` inside the installed `websockets-17.4.dist-info` |
| ptyprocess | 0.7.0 | ISC (its `LICENSE` reads "Ptyprocess is under the ISC license, as code derived from Pexpect") | Engine on macOS and Linux only; runs the dock's shells and agent programs in a pseudo-terminal | Keep notice and licence text |
| pywinpty | 3.0.5 | MIT (from the package's published metadata; the Windows-only wheel is not installed on the machine that wrote this row) | Engine on Windows only; the dock's pseudo-terminal through the Windows console API, a native extension inside the wheel | Keep notice and licence text |

Engine files adapted from the owner's formvis backend are listed in section 8.

The character engine (v0.16.0, `native/`, the Python module `fcb_engine`) is formcraft's own Rust, compiled into the desktop engine and absent on Android. It builds from form3d, the Form family's 3D library, fetched as source and checked against `native/form3d.json`; it is not kept in this repository. Versions are those of `native/Cargo.lock`.

| Item | Version | Licence | Where it ships | Obligation |
| --- | --- | --- | --- | --- |
| form3d (Copyright 2026 NodeAgentc, Inc.; its `NOTICE.md` names the parts it ported) | 0.17.2 | Apache-2.0 | Compiled into the engine | Keep its licence, `NOTICE.md` and `THIRD-PARTY-NOTICES.txt` (all three are in `THIRD-PARTY-NOTICES.txt`) |
| pyo3, pyo3-ffi, pyo3-macros, pyo3-macros-backend, pyo3-build-config | 0.29.3 | MIT OR Apache-2.0 | Compiled into the engine (the last two at build time only) | Keep the licence text |
| glam | 0.34.4 | MIT OR Apache-2.0 | Compiled into the engine | Keep the licence text |
| serde, serde_core, serde_derive, serde_json | 1.0.230, 1.0.230, 1.0.230, 1.0.157 | MIT OR Apache-2.0 | Compiled into the engine | Keep the licence text |
| All other crates of `native/Cargo.lock` | see the lock file | Permissive: MIT, Apache-2.0, Zlib, Unlicense OR MIT, Apache-2.0 WITH LLVM-exception | Compiled into the engine or used to build it | Keep the licence texts |
| maturin | 1.9 or later, below 2 (installed into `backend/venv` by `setup/engine_build`) | MIT OR Apache-2.0 | Build tool only | None for the distribution |

The starter garments in `backend/app/garments` are our own work: sewn and draped in FormFabric 0.66.0 (Apache-2.0, Copyright 2026 NodeAgentc, Inc.) on the bodies named in their file names. Apache-2.0. Nothing in them comes from another app or a scan.

The character packs are data that the engine downloads only when the person asks, never part of an installer. formcraft records each pack's address, size and SHA-256 in `backend/app/bodypacks`.

| Pack | Version | Licence | What is in it | Obligation |
| --- | --- | --- | --- | --- |
| form3d-bodies | 0.3.0 | Momentum Human Rig by Meta: Apache-2.0. MakeHuman base mesh, rig, weights and targets from MPFB2: CC0 1.0 | Two adjustable adult bodies and the table of 30 body sliders | The pack carries both licence texts and its own `NOTICE.md`; Preferences, Library and Files, names both sources |
| form3d-basemeshes | 0.1.1 | Human Base Meshes by Blender Studio (Dan Ulrich, Julien Kaspar, Paul Kotelevets and Tonatiuh de San Julián): CC0 1.0 | Realistic, stylized and simple adult bodies, and separate heads, hands, feet, eyes, jaws, a skull and a skeleton | None; the credit is given all the same in Preferences, Library and Files |
| form3d-groom | 0.2.1 | NodeAgentc, Inc.: Apache-2.0 | 24 hairstyles, 12 brow and 8 lash styles | The pack carries its licence and `NOTICE.md` |
| form3d-ellie | 0.1.0 | Ellie from Sprite Fright, (c) Blender Foundation / Blender Studio: CC-BY, https://creativecommons.org/licenses/by/4.0/ | The character with her clothes, two hairstyles and 39 clips, converted to glTF and given a bodysuit | Credit, licence link and a note of the changes: in Preferences, Library and Files, in `NOTICE` and in the pack. Work that shows or holds Ellie needs the same credit |
| form3d-poses | 0.1.0 | Ellie Pose Library v2.0.0 by Blender Studio, copyright Blender Foundation: CC-BY (the source names no version), https://creativecommons.org/licenses/by/4.0/ | 37 full body, hand, face, eye and mouth poses, retargeted | The same as for Ellie; the pose library shows the credit with its link |
| form3d-gnm | 0.1.1 | GNM Head, Copyright 2026 Google LLC: Apache-2.0. Tongue adapted from meshes Copyright (c) 2022 Salvador Medina: MIT | A head model with 66 face shapes, eyes, teeth and tongue | The pack carries both licence texts and its own `NOTICE.md`; Preferences, Library and Files, names both |
| form3d-motion | 0.1.0 | Microsoft Rocketbox Avatar library motion: MIT, Copyright (c) 2020 Microsoft. The rest: Apache-2.0 | 471 motion clips, converted, with a name map and an index | The pack carries the MIT text and its own `NOTICE.md`; Preferences, Library and Files, names the source. An exported GLB holds motion made from the clips |

The pictures of the characters in `frontend/public/characters` ship with the window. They were rendered in FormRig from the same sources: Human Base Meshes (CC0 1.0), the Momentum Human Rig (Copyright Meta Platforms, Inc. and affiliates, Apache-2.0), MPFB2 (CC0 1.0) and Ellie from Sprite Fright ((c) Blender Foundation / Blender Studio, CC-BY, https://creativecommons.org/licenses/by/4.0/). `CREDITS.md` beside them says which is which.

The Android app (v0.14.0, `backend/requirements_android.txt`) carries the same engine packages from Chaquopy's index where it builds them, with these differences, all permissive: pillow 11.0.0 (MIT-CMU), cryptography 42.0.8 (Apache-2.0 OR BSD-3-Clause, with OpenSSL, Apache-2.0) and cffi 1.17.1 (MIT) in Chaquopy's Android builds, pydantic 2.14.4 with pydantic-core 2.50.5 (MIT, built for Android by `setup/android_wheels.py`), and wsproto 1.2.0 (MIT) in place of websockets under uvicorn. The shell adds Chaquopy 17.2.0 (MIT) with CPython 3.13 (PSF-2.0), AndroidX AppCompat 1.7.1, Activity 1.10.1 and WebKit 1.14.0 and the Kotlin standard library 2.2.21 (all Apache-2.0). FFmpeg, when the build carries it, is formai-binaries' LGPL build run as a separate program from `jniLibs`, never linked. `setup/notices_android.py` writes the APK's `THIRD-PARTY-NOTICES.txt` from the installed packages' own metadata and licence texts on every build.

httpx and httpcore (added in v0.2.0) bring no other package: anyio, idna, certifi and h11 were already pinned and are listed above, and the optional extras of httpx (`http2`, `brotli`, `zstd`, `socks`, `cli`) are not installed. The provider clients in `backend/app/providers` use them to reach fal and World Labs; the ffmpeg download keeps using the standard library.

---

## 3. Window (TypeScript, `frontend`) {#window}

Licences were read from each package's installed `package.json` and licence files on 2026-11-01. The production dependency tree (`npm ls --omit=dev --all`, recounted on 2026-11-01 for v0.4.0) is nine packages: the two font packages, `@tauri-apps/api`, `three`, `@sparkjsdev/spark` and `fflate` (which comes in through Spark; `three` is also Spark's peer and is installed once), and, added in v0.4.0, `mediabunny` with the two type-declaration packages it depends on, `@types/dom-mediacapture-transform` and `@types/dom-webcodecs`. npm counts those two as production dependencies of mediabunny; they hold `.d.ts` files only and nothing from them is in `frontend/dist` (section 4). The whole installed tree is 37 packages (`npm ls --all --parseable` on 2026-11-01 prints 38 lines, the first being the project itself; the count varies with the optional platform binaries npm installs): no GPL, AGPL, LGPL, CC NC or unknown licence.

| Item | Version | Licence | Where it ships | Obligation |
| --- | --- | --- | --- | --- |
| @fontsource/inter (Inter font files, Copyright 2016 The Inter Project Authors, https://github.com/rsms/inter) | 5.3.0 | SIL OFL-1.1 | App bundle, `frontend/dist/assets` (woff2 and woff; subsets latin, latin-ext, cyrillic, cyrillic-ext, greek, greek-ext, vietnamese; weights 400, 500, 600) | Carry the copyright line and the OFL-1.1 text (section 12 and `NOTICE`); fonts are unmodified and never sold on their own; the Reserved Font Name rule applies only to modified versions |
| @fontsource/jetbrains-mono (JetBrains Mono font files, Copyright 2020 The JetBrains Mono Project Authors, https://github.com/JetBrains/JetBrainsMono) | 5.3.0 | SIL OFL-1.1 | App bundle, `frontend/dist/assets` (woff2 and woff; weights 400 and 700; subsets latin, latin-ext, cyrillic, greek, vietnamese; a few small woff2 files are inlined into the stylesheet as data URIs) | Same as Inter |
| @tauri-apps/api (Copyright (c) 2017 - Present Tauri Apps Contributors in its MIT file) | 2.12.4 | Apache-2.0 OR MIT (dual; Apache-2.0 chosen, both licence files ship in the package) | App bundle: lazy chunks loaded only inside the desktop shell (`core`, `window`, `menu`, `event`) | Keep the notice and the Apache-2.0 text (`LICENSE`); the package has no NOTICE file |
| @tauri-apps/plugin-updater (JavaScript bindings of tauri-plugin-updater; Copyright (c) 2017 - Present Tauri Apps Contributors) | 2.14.0 (published 2026-10-14) | MIT OR Apache-2.0 (`license` field of its `package.json`; the package ships `LICENSE.spdx` only, and the licence texts are those of the Rust crate of the same release) | App bundle: lazy chunk loaded only inside the desktop shell when Preferences, Updates is used (v0.8.0); its one dependency is `@tauri-apps/api` | Keep the notice; same texts as the Rust crate |
| Vite preload helper (a small helper inlined into the entry chunk by the build; Copyright (c) 2019-present, VoidZero Inc. and Vite contributors) | 8.3.8 | MIT | App bundle, `frontend/dist/assets/index-*.js` | Keep the MIT notice (section 13) alongside the build-tool rows |
| three (3D library; Copyright © 2010-2026 three.js authors) | 0.186.1 | MIT | App bundle, lazy chunks only (`three.module`, `stage`, `model-core`, `studio`, `FBXLoader`, `GLTFExporter`), loaded by dynamic import only. The add-ons used since v0.3.0 are `OrbitControls`, `RoomEnvironment`, `GLTFLoader` and `meshopt_decoder.module.js`; v0.4.0 adds `TransformControls`, `RoundedBoxGeometry`, `SkeletonUtils`, `BufferGeometryUtils` (`mergeGeometries`), `FBXLoader` (with `NURBSCurve` and `NURBSUtils`, and the fflate copy in the row below) and `GLTFExporter`. All of them are files of the three 0.186.1 package, under its MIT licence, imported as published and not edited. The scene's selection outline is formcraft's own code: no `EffectComposer` or outline pass is imported | Carry the copyright line and the MIT text (section 13 and `NOTICE`) |
| @sparkjsdev/spark (Gaussian splat renderer; Copyright © 2025 WORLD LABS TECHNOLOGIES, INC.) | 2.3.1 | MIT | App bundle, lazy chunk `splat-core`, including the WebAssembly module and the worker source that its dist inlines | Same as three. The licences of the Rust crates behind the WebAssembly module were not audited (open item, section 11) |
| fflate (Copyright (c) 2026 Arjun Barrett) | 0.8.3 | MIT | App bundle, lazy chunk `splat-core`; a dependency of Spark and the only transitive package in the production tree | Same as three |
| Meshopt decoder inside three (`examples/jsm/libs/meshopt_decoder.module.js`, a WebAssembly build of meshoptimizer 1.1; its header reads "Copyright (C) 2016-2026, by Arseny Kapoulkine") | Part of three 0.186.1 | MIT | App bundle, lazy chunk `model-core`; reads Meshopt-compressed GLB files | Carry the copyright line and the MIT text (section 13 and `NOTICE`) |
| mediabunny (media toolkit for reading and writing video files in the browser; Copyright (c) 2026-present, Vanilagy and contributors, as written in the header of each of its source files; its `LICENSE` file is the plain MPL-2.0 text) | 1.61.6 | MPL-2.0 (file-level) | App bundle, one lazy chunk (`src`, built from 69 files of the package's `dist/modules/src`), referenced only by the Scene studio chunk and loaded by `import('mediabunny')` in `ui/scene/output/window-sink.ts` when a scene recording uses the window's encoder. Used unmodified | Do not edit its source files; keep the licence text (the package's `LICENSE` goes with the bundled licences) and the notice in `NOTICE`; the Source Code Form is the npm package `mediabunny` 1.61.6 (its `src` folder holds the TypeScript) and https://github.com/Vanilagy/mediabunny. See the note below the table |
| fflate copy inside three (`examples/jsm/libs/fflate.module.js`; its header reads "version 0.8.2" and "Licensed under MIT" and names no copyright line; the holder is the fflate author, Arjun Barrett) | Part of three 0.186.1 (fflate 0.8.2 by its header) | MIT | App bundle, lazy chunk `FBXLoader`: `FBXLoader` imports `unzlibSync` from it to inflate compressed FBX data. A separate copy from the fflate 0.8.3 that Spark uses | Carry the copyright line and the MIT text (section 13 and `NOTICE`) |
| @xterm/xterm (terminal emulator; Copyright (c) 2017-2019, The xterm.js authors; Copyright (c) 2014-2016, SourceLair Private Company; Copyright (c) 2012-2013, Christopher Jeffrey) | 6.0.0 | MIT | App bundle, lazy chunk `terminal` (script and its stylesheet `xterm.css`), loaded by dynamic import only when the dock shows a terminal. Used unmodified | Carry the copyright lines and the MIT text (`NOTICE`) |
| @xterm/addon-fit (Copyright (c) 2019, The xterm.js authors) | 0.11.0 | MIT | App bundle, same lazy chunk `terminal`; sizes the terminal to the dock. Used unmodified | Same as @xterm/xterm |

The window's family code, icons and sounds are in sections 8 and 9. The Scene studio's starter kit (`frontend/src/ui/scene/kit/*`) is formcraft's own procedural code with no third-party asset; it is listed in section 9.

v0.5.0 (Canvas, Board, Background change, video region removal) added no dependency of any kind: `frontend/package.json` and `package-lock.json` hold the same packages as v0.4.0 (six dependencies, four dev dependencies), the engine's `requirements.txt`, `requirements_macos.txt` and `requirements_desktop.txt` are unchanged, and so are `Cargo.toml` and `Cargo.lock`. The Canvas and the Board draw with the browser's Canvas 2D API in formcraft's own code, the Canvas 3D model node uses the three already listed above, and the only new shipped files are the Examples media in section 9.

v0.6.0 (worlds as the scene environment, light and materials, scene to shot, generate into the scene, starter pack) added no package either: `frontend/package.json` still holds the same six dependencies and four development dependencies, and the engine's three requirements files and `Cargo.toml` and `Cargo.lock` are unchanged. The two three add-ons it newly imports, `EXRLoader` and `HDRLoader` (for pack skies), are files of the same three 0.186.1 package under its MIT licence, imported as published and not edited; `GLTFLoader`, the Meshopt decoder and `GLTFExporter` are the ones listed above. The starter pack files are not part of the app; they are downloaded on request and are recorded in section 16.

mediabunny and the MPL-2.0 (added in v0.4.0). mediabunny is installed from npm as published and the build bundles it without any change to its files. The build output is a minified chunk, which does not keep the source files' header comments, so the copyright line and the licence notice travel in `NOTICE` instead. Recipients can get the Source Code Form from the npm package and the public repository named in the row; no file of it is edited, forked or patched, and the rest of formcraft stays under Apache-2.0 (MPL-2.0 is file-level). Its only dependencies are the two type packages in section 4, which hold declarations and no code.

---

## 4. Build tools {#build}

None of these is shipped, with one exception: PyInstaller's bootloader is part of the frozen engine, under the exception noted in its row. Versions marked "installed" were read from the installed package metadata.

| Item | Version | Licence | Where it ships | Obligation |
| --- | --- | --- | --- | --- |
| PyInstaller | 6.22.3 (exact pin in `backend/requirements_desktop.txt`) | GPL-2.0-or-later with a special exception that permits building and distributing programs under any licence | Build tool only, installed into `backend/venv` by `install-desktop`, never in the app. The frozen engine carries PyInstaller's bootloader under that exception | The bootloader exception permits distributing the frozen engine under this project's licence (stated in `NOTICE`); keep PyInstaller out of `requirements.txt` and `requirements_macos.txt` |
| pyinstaller-hooks-contrib | 2026.9 (pip dependency of PyInstaller, not pinned by us) | GPL-2.0-or-later for the standard hooks; Apache-2.0 for the runtime hooks | The standard hooks run at build time only; the runtime hooks are copied into the frozen engine | List with PyInstaller as a build-time dependency; the Apache-2.0 runtime hooks inside the engine need no file beyond the Apache-2.0 text the project already ships |
| altgraph | 0.17.5 (pip dependency of PyInstaller) | MIT | Build time only | None beyond listing |
| setuptools | 84.2.1 (pip dependency of PyInstaller) | MIT | Build time only | None beyond listing |
| packaging | 26.3 (pip dependency of PyInstaller) | Apache-2.0 OR BSD-2-Clause | Build time only | None beyond listing |
| tauri-build | 2.7.4 | MIT OR Apache-2.0 | Build script only, not shipped | None at runtime |
| @tauri-apps/cli | 2.12.4 (exact devDependency in `frontend/package.json`; `setup/lib.sh` and `setup/install_desktop.bat` carry the same version as a fallback) | Apache-2.0 OR MIT | Dev and build time only (`frontend/node_modules`), never in the app | None for the distribution |
| @tauri-apps/cli-&lt;platform&gt; (eleven optional binary packages of the CLI recorded in the lock file; npm installs only the one for the machine) | 2.12.4 | Apache-2.0 OR MIT | Dev and build time only, never in the app | None for the distribution |
| vite | 8.3.8 (installed) | MIT | Build machine only | None for the distribution |
| rolldown | 1.2.16 (installed) | MIT | Build machine only | None for the distribution |
| @rolldown/binding-linux-x64-gnu | 1.2.16 (installed) | MIT | Build machine only; platform binaries differ per operating system (macOS and Windows CI install their own) | None for the distribution |
| @rolldown/pluginutils | 1.0.1 (installed) | MIT | Build machine only | None for the distribution |
| @oxc-project/types | 0.156.0 (installed) | MIT | Build machine only | None for the distribution |
| postcss | 8.5.32 (installed) | MIT | Build machine only | None for the distribution |
| nanoid | 3.3.20 (installed) | MIT | Build machine only | None for the distribution |
| picocolors | 1.1.1 (installed) | ISC | Build machine only | None for the distribution |
| source-map-js | 1.2.2 (installed) | BSD-3-Clause | Build machine only | None for the distribution |
| fdir | 6.5.0 (installed) | MIT | Build machine only | None for the distribution |
| picomatch | 4.0.7 (installed) | MIT | Build machine only | None for the distribution |
| tinyglobby | 0.2.17 (installed) | MIT | Build machine only | None for the distribution |
| detect-libc | 2.1.2 (installed) | Apache-2.0 | Build machine only | None for the distribution |
| lightningcss (CSS minifier used by Vite) | 1.33.0 | MPL-2.0 | Build machine only; not shipped, never edited | None for the distribution; keep unedited. If it were ever bundled, its source offer would apply |
| lightningcss-linux-x64-gnu | 1.33.0 | MPL-2.0 | Build machine only; not shipped, never edited | Same as lightningcss |
| typescript | 7.0.2 | Apache-2.0 | Build machine only (type check) | None for the distribution |
| @typescript/typescript-linux-x64 | 7.0.2 | Apache-2.0 | Build machine only (type check) | None for the distribution |
| rsvg-convert (librsvg) | not recorded | LGPL-2.1 | Icon render tool, not shipped | None |
| Pillow (as an icon render tool) | not recorded | MIT-CMU | Icon render tool, not shipped | None |
| @types/three (TypeScript declarations for three; Copyright (c) Microsoft Corporation) | 0.186.0 | MIT | Dev and build time only (a devDependency in `frontend/package.json`), never in `frontend/dist` | None for the distribution |
| @dimforge/rapier3d-compat | 0.12.0 (installed) | Apache-2.0 | Dev and build time only: a dependency of `@types/three`, declarations only, never bundled and not in `frontend/dist`. Nothing from it is distributed | None: no notice is owed because nothing from it is distributed. Apache-2.0 is allowed by the house rules |
| @tweenjs/tween.js | 23.1.3 (installed) | MIT | Dev and build time only: a dependency of `@types/three` | None for the distribution |
| @types/stats.js | 0.17.4 (installed) | MIT | Dev and build time only: a dependency of `@types/three` | None for the distribution |
| @types/webxr | 0.5.24 (installed) | MIT | Dev and build time only: a dependency of `@types/three` | None for the distribution |
| meshoptimizer (Copyright (c) 2016-2026 Arseny Kapoulkine) | 1.1.1 (installed) | MIT | Dev and build time only: a dependency of `@types/three`, used here only to make a Meshopt test file in a scratch folder | None for the distribution |
| @types/dom-webcodecs (WebCodecs type declarations; Copyright (c) Microsoft Corporation) | 0.1.13 | MIT | Build time only: a dependency of `mediabunny` (added in v0.4.0), read by the type check through mediabunny's `.d.ts` files. npm lists it in the production tree; it holds declarations, not code, and no built `.js` or `.map` file in `frontend/dist` names it | None for the distribution |
| @types/dom-mediacapture-transform (Copyright (c) Microsoft Corporation) | 0.1.12 | MIT | Same as `@types/dom-webcodecs`: a dependency of `mediabunny`, type declarations only, not in `frontend/dist` | None for the distribution |
| vitest (Copyright (c) 2021-Present VoidZero Inc. and Vitest contributors) | 5.0.5 | MIT | Development only (a devDependency in `frontend/package.json`): runs the interface tests in `frontend/tests/unit`, never in `frontend/dist` | None for the distribution |
| happy-dom (Copyright (c) 2019 David Ortner (capricorn86)) | 21.0.4 | MIT | Development only (a devDependency in `frontend/package.json`): the document the interface tests run in, never in `frontend/dist` | None for the distribution |
| pytest, pluggy, iniconfig | 9.2.0, 1.7.0, 2.3.1 (exact pins in `backend/requirements-test.txt`; licences read from the installed metadata) | MIT | Development only: run the engine tests in `backend/tests`, never in the frozen engine. `requirements-test.txt` also pins `packaging` 26.3, listed above | None for the distribution |

The six rows from `@types/three` to `meshoptimizer` (added in v0.3.0) are the type package and the packages it brings. `package-lock.json` marks all six as `dev`, and none of them is in `frontend/dist`. One of them, `@dimforge/rapier3d-compat`, is Apache-2.0; it never ships, so nothing is owed for it. It is listed so the record is complete.

Tools used only to drive and watch the app under a virtual display during verification are not part of the build and are not shipped, linked or kept in the repository: xdotool 3.20160805 (BSD-3-Clause), x11-utils 7.7 with xwininfo and xprop (MIT/X11), openbox 3.6.1 (GPL-2.0-or-later), Xvfb and dbus-run-session, all installed from the Ubuntu archive. They are named here so nobody has to ask.

---

## 5. System libraries {#system}

| Item | Version | Licence | Where it ships | Obligation |
| --- | --- | --- | --- | --- |
| WebKitGTK (`webkit2gtk-4.1`), GTK, libsoup | 2.52, 3.24, 3 | LGPL-2.1-or-later (WebKitGTK also has BSD parts) | Linux only. The deb, the rpm and the tar.gz made by `setup/package_desktop.py linux-tar` (the deb's `usr` tree) contain none of them; the app loads them from the system. The AppImage that `tauri build` makes carries them, with the shared libraries they need, as separate files copied unmodified from the build machine's Ubuntu packages (`libwebkit2gtk-4.1-dev` in formcompiler's `linux_packages`) | LGPL as separate, replaceable shared libraries: dynamic linking only, no modification. The LGPL 2.1 text ships in every package as `licenses/LGPL-2.1.txt` (`tauri.conf.json` `bundle.resources`, from `licenses/LGPL-2.1.txt` in the repository). `NOTICE` says the libraries are unmodified and where the source is: the upstream releases (https://webkitgtk.org/releases/, https://download.gnome.org/sources/gtk+/, https://download.gnome.org/sources/libsoup/) and, for the exact build in an AppImage, the Ubuntu source package of the same name and version. The version in the Version cell is the record's; the AppImage carries whatever the build machine has, which is not recorded per release (section 11) |

---

## 6. Downloaded programs {#downloaded}

Not bundled in any installer. The engine downloads them at first run (see section 7). Licences were read from the formcut-binaries record `ffmpeg-licence.json` (release `7.1.5-3`) and its `THIRD-PARTY-NOTICES.txt`, both of which the engine installs beside the programs.

| Item | Version | Licence | Where it ships | Obligation |
| --- | --- | --- | --- | --- |
| FFmpeg: programs `ffmpeg` and `ffprobe` and the libraries libavcodec, libavformat, libavutil, libavfilter, libavdevice, libswresample, libswscale | 7.1.5 | LGPL-2.1-or-later (built with `--disable-gpl --disable-nonfree`) | Downloaded on first run when no ffmpeg is found; run only as a separate program, never linked; libraries are shared and found through a relative path, so they can be replaced | The LGPL text (`LGPL-2.1.txt`) and `THIRD-PARTY-NOTICES.txt` are installed beside the programs; `NOTICE` states that ffmpeg is a separate program that may be replaced and where its source is (section 7) |
| libopus | 1.6.1 | BSD-3-Clause | Compiled into libavcodec of the downloaded ffmpeg, all platforms | Notice and licence text travel in the downloaded `THIRD-PARTY-NOTICES.txt`; listed in `NOTICE` |
| libvpx | 1.17.0 | BSD-3-Clause | Compiled into libavcodec of the downloaded ffmpeg, all platforms | Same as libopus |
| libva | 2.24.1 | MIT | Linux download only (`libva.so.2`, `libva-drm.so.2`) | Notice travels in `THIRD-PARTY-NOTICES.txt` |
| libdrm | 2.4.134 | MIT | Linux download only (`libdrm.so.2`) | Notice travels in `THIRD-PARTY-NOTICES.txt` |
| nv-codec-headers | 12.0.16.1 | MIT | Headers compiled into libavcodec and libavutil of the Windows and Linux downloads | Notice travels in `THIRD-PARTY-NOTICES.txt` |
| AMF headers | commit 6277e35 | MIT | Headers compiled into libavcodec and libavutil of the Windows download only | Notice travels in `THIRD-PARTY-NOTICES.txt` |
| winpthreads (mingw-w64) | not recorded | Expat (MIT) with BSD-3-Clause and public-domain files, as written in `THIRD-PARTY-NOTICES.txt` | Linked statically into `avcodec-61.dll` of the Windows download | Notice travels in `THIRD-PARTY-NOTICES.txt` |

Patina, the program that draws the materials of FormMaterials since v0.22.0, is downloaded only when the person presses Download FormMaterials. `backend/app/services/form_patina.py` fetches the items below from their own publishers into the Form apps' shared cache folder and runs Patina as a separate program; Remove FormMaterials deletes them. Licences were read from the installed packages. formcraft's own code for it, and the 2,978 presets in `backend/app/services/form_presets/` (added in v0.23.0 and v0.24.0, Apache-2.0, written for the Form apps in Patina's recipe language), copy nothing from Patina. A preset a person makes from one of Patina's own 22 names it and its licence in its first lines.

| Item | Version | Licence | Where it comes from | Obligation |
| --- | --- | --- | --- | --- |
| Patina by Kim2091 (https://github.com/Kim2091/patina-toolset) | 1.1.0, commit 57d4a62 | Apache-2.0, with shape formulas by Inigo Quilez under MIT | Its source from GitHub, compared with a pinned SHA-256 over the files kept. Its Blender worker (GPL-3.0-or-later) and its game-engine asset files are left out and never written to disk | Its LICENSE, NOTICE and THIRD_PARTY_NOTICES.md are kept in the install |
| uv by Astral | 0.11.32 | Apache-2.0 OR MIT | Its release file from GitHub, compared with the pinned SHA-256; sets up Patina's own Python | None: formcraft does not distribute it |
| CPython (python-build-standalone) | 3.13 | PSF-2.0 | Fetched and checked by uv | Licence file installed with it |
| numpy, scipy, pycparser | as in Patina's `uv.lock` | BSD-3-Clause (numpy's wheel also names 0BSD, MIT, Zlib and CC0-1.0 parts) | PyPI, checked by uv against the hashes in `uv.lock` | Licence files installed with them |
| wgpu (with wgpu-native), rendercanvas | as in `uv.lock` | BSD-2-Clause; wgpu-native is MIT OR Apache-2.0 by its own repository | PyPI, as above | Licence files installed with them |
| pillow, xatlas, pydantic, pydantic-core, annotated-types, typing-inspection, cffi, typing-extensions | as in `uv.lock` | MIT-CMU (pillow), MIT-0 (cffi), PSF-2.0 (typing-extensions), MIT (the others) | PyPI, as above | Licence files installed with them |

---

## 7. ffmpeg: the LGPL build downloaded at first run {#ffmpeg}

formcraft does not contain FFmpeg. When no ffmpeg is installed, formcraft downloads FFmpeg 7.1.5 (the LGPL build that the form family publishes at https://github.com/nodemode-dev/formai-binaries/releases/tag/ffmpeg-7.1.5-3), checks every file against a SHA-256 recorded in formcraft (`backend/app/services/ffmpeg_record.py`), installs it in a per-person folder shared with the other form apps (`formcut-binaries/ffmpeg-7.1.5-3`), and runs it as a separate program. FFmpeg is licensed under the GNU Lesser General Public License, version 2.1 or later; this build is configured with `--disable-gpl --disable-nonfree`, and its libraries are shared and can be replaced by the person who installed it. The licence text, the third-party notices and the build record are installed beside the programs. libopus 1.6.1 and libvpx 1.17.0, compiled into the FFmpeg libraries, are licensed under the BSD 3-Clause licence; on Linux the download also carries libva 2.24.1 and libdrm 2.4.134 (MIT), and on Windows and Linux it carries MIT-licensed codec headers (nv-codec-headers, AMF) compiled in.

Source offer. The exact source of the FFmpeg, libopus and libvpx used (ffmpeg-7.1.5.tar.xz, libopus-1.6.1.tar.gz, libvpx-1.17.0.tar.gz, and for Linux libva-2.24.1.tar.bz2 and libdrm-2.4.134.tar.xz) is attached to the same release, beside the binaries, as the record requires; the record (`ffmpeg-licence.json`, installed with the programs) names every upstream download with its SHA-256 and the configure line of each target.

The engine's download code (`ffmpeg_fetch.py`, `ffmpeg_record.py`) is family code under Apache-2.0 (section 8). certifi (section 2) supplies the certificate bundle that verifies the download's server.

---

## 8. Family code ported from formvis {#family}

formvis is the owner's own application, licensed under Apache-2.0, Copyright 2026 NodeAgentc, Inc. These files were ported and adapted into formcraft, which has the same licensor, licence and copyright holder. No third-party notice is owed for them; keep the Apache-2.0 licence and the NodeAgentc copyright line.

| Item | Licence | Where it ships | Obligation |
| --- | --- | --- | --- |
| Desktop shell: `src-tauri/src/reveal.rs`, `traffic_lights.rs`, `text_edit.rs`, `window_state.rs`, `packaged.rs`, `main.rs` (splash timing, title bar lights, edit bridge, window memory, engine path, boot and window build), `build.rs`, the `tauri.conf.json` splash window and bundle layout, `tauri.macos.conf.json`, `capabilities/default.json`, `entitlements.plist`, and the `frontend/public/splash.html` card | Apache-2.0, same owner | The formcraft desktop binary and the splash page | `NOTICE` says the shell is adapted from the owner's formvis shell |
| Engine: `core/config.py`, `core/durable.py`, `core/local_guard.py`, `core/runtime.py`, `services/secrets.py`, `main.py`, `formcraft_engine.py`, and `app/services/ffmpeg_fetch.py` and `ffmpeg_record.py` | Apache-2.0, same owner | Repository and engine | None beyond the project's own licence |
| Window foundation: dom helpers, themes and the boot profile table, i18n, toasts, dialogs, controls, shortcuts, commands, emitter, and the tokens, shell, dialog, scrollbar and light-mode stylesheets | Apache-2.0, same owner | App bundle, as formcraft's own source (`frontend/src`) | None beyond the project's own licence; no third-party code in these files |
| Title bar: menu bar and popup menu (`ui/menu.ts`), native macOS menu (`ui/native-menu.ts`), caption buttons (`ui/caption-buttons.ts`), title-bar tools (`ui/titlebar-tools.ts`), tabs title logic (`ui/doc-tabs.ts`), and the `styles/menu.css` and `styles/titlebar.css` rules. Dropped from the port: hidden-menu items and colours, workspaces, dock and Lock buttons, pinned and draggable tabs | Apache-2.0, same owner | App bundle (`frontend/src/ui`, `frontend/src/styles`) | None beyond the project's own licence |
| Status bar and Jobs list: Working indicator delays, Jobs popover, patchList rows (`ui/status.ts`, `ui/jobs-list.ts`, `styles/status.css`) | Apache-2.0, same owner | App bundle (`frontend/src`) | None beyond the project's own licence |
| Home screen: `ui/home.ts` from `HomeScreen`, `ui/home-files.ts` from `HomeFiles`, and the `.cv-home*`, `.cv-hf*` and `.cv-key` rules in `styles/home.css` | Apache-2.0, same owner | App bundle (`frontend/src`) | None beyond the project's own licence |
| Preferences: the dialog (rail, wire and port, stacked foldable section cards, scroll spy, Done bar), the prefs store pattern, the provider-key panel pattern and the dialog stylesheet rules, written into `ui/prefs.ts`, `ui/prefs-dialog.ts`, `ui/panels/connections.ts`, `ui/panels/library-files.ts` and `styles/prefs.css`, with formcraft's own sections, wording and engine calls | Apache-2.0, same owner | The frontend bundle (`frontend/dist`) in the desktop app | `NOTICE` says the Preferences dialog is adapted from the owner's formvis dialog |
| Root and `setup/` launcher scripts: `formcraft`, `formcraft_oc_install`, `setup/*` | Apache-2.0, same owner | In the repository only | None beyond the project's own licence |

Written fresh, not ported: `ui/keybinds-panel.ts`, `ui/cheatsheet.ts`, `ui/keyview.ts`, `ui/sounds.ts` and `styles/keybinds.css` (from the behaviour specification and the foundation modules), and `ui/importer.ts` with the `.fc-home-*` and `.fc-pv-*` rules, tile text and page text (every label and message is written fresh). These are the project's own work under the repository licence.

---

## 9. Original assets {#original}

Drawn or made for formcraft, Copyright 2026 NodeAgentc, Inc., Apache-2.0 with the repository. No third-party art, icon pack, sample, loop, preset or recording is used in any of them.

| Item | Licence | Where it ships | Obligation |
| --- | --- | --- | --- |
| App icon `assets/formcraft_icon.png` (1024 by 1024 master, replaced in v0.8.0), its PNG, ICO and ICNS renders in `src-tauri/icons`, `frontend/public/favicon.png` and the splash's inline WebP | Artwork supplied by the owner (NodeAgentc, Inc.) for formcraft, Apache-2.0 with the repository | Window and bundle icons, favicon, splash page | None beyond the repository licence. The earlier vector icon and favicon were removed in v0.8.0 |
| Window icons: `frontend/src/ui/icons.ts` (including the title-bar and status-bar icons) and `frontend/public/favicon.svg` | Original work, Apache-2.0 | App bundle | None. Drawn on the family conventions (24 grid, stroke 1.6, `currentColor`); no icon set or library used |
| Rail icons `pfInterface`, `pfPerformance`, `pfFold`, registered from `ui/prefs-dialog.ts` | Original work, Apache-2.0 (inline `currentColor` strokes) | The frontend bundle | None beyond the repository licence |
| Alert sounds `job-queued.wav`, `job-succeeded.wav`, `job-failed.wav`, `export-finished.wav` (14156, 40616, 45908 and 49436 bytes; 0.16 to 0.56 s) | Original work, Apache-2.0: synthesised from sine arithmetic with Python's `wave` and `math` modules | `frontend/public/sounds/`, copied to `frontend/dist/sounds/` | None beyond the repository licence. The generator script is kept in the build scratchpad, not in the repository; the recipe is in `frontend/HASHOUT_LOG.md` |
| Scene starter kit, `frontend/src/ui/scene/kit/*` (mannequins, creatures, objects, sets, shapes, skies, motions and poses) and the scene's selection outline, `frontend/src/ui/scene/view/outline.ts` | Original work, Apache-2.0: built in code from three.js primitives and formcraft's own geometry, clip and pose arithmetic | App bundle, lazy Scene studio chunk | None beyond the repository licence. No image, model, texture, audio or font file ships with the kit (the kit folder holds eleven `.ts` files and nothing else; thumbnails are drawn offscreen at run time), and no third-party asset, preset or recording is used. `kit/rig.ts` strips a common rig bone-name prefix so uploaded rigs match the kit rig; that is a naming rule, not an asset |
| Examples media, `frontend/public/examples/` (v0.5.0): `beach-clip.mp4`, `forest-clip.mp4`, `neon-clip.mp4`, `snow-clip.mp4` (25296, 25338, 26281 and 19255 bytes; 1280x720, 3 s, 24 fps, no audio, so every listed background model accepts them) and `beach-ref.jpg`, `forest-ref.jpg`, `neon-ref.jpg`, `snow-ref.jpg` (19378, 45332, 43594 and 16645 bytes; 1280x720), shown on the Examples tab of Background change | Original work, Apache-2.0: drawn by formcraft's own script from flat shapes and gradients with Pillow 12.3.0 (HPND style, section 2) and encoded to MP4 with ffmpeg (a build-time program on the developer's machine, not shipped, not part of the app) | `frontend/public/examples/`, copied to `frontend/dist/examples/`; fetched by the window only when an example is tried | None beyond the repository licence. No third-party footage, still, audio, model output or preset is used. The script is kept with the build records, not in the repository |

---

## 10. Not third-party material {#not-third-party}

Listed so that nobody has to ask. None is a dependency and none ships a file.

- Platform APIs of the web view, used at run time only: `matchMedia('(prefers-color-scheme: dark)')`, CSS `zoom`, `localStorage`, the Web Audio API (`AudioContext`, `decodeAudioData`).
- Unicode modifier glyphs on macOS key caps (U+2318, U+2303, U+2325, U+21E7), drawn by the system font; no font file is shipped for them.
- The splash font stack `-apple-system, BlinkMacSystemFont, 'Inter', sans-serif` names system fonts; Inter is named but not loaded by the splash.
- The names and keys-page addresses of fal and World Labs shown in the Connections panel are plain web addresses, opened or shown on the user's click. Names are used only to say which service a key belongs to; no logo, text or asset of either service is shipped.

---

## 11. Where the records disagree or leave a gap {#gaps}

- Rust package count: the shell record counted 412 packages across all targets; `Cargo.lock` went from 412 to 450 when `tauri-plugin-single-instance` was added and from 450 to 497 with `tauri-plugin-updater`. It holds 497 at v0.9.1 (recounted); section 1 uses 497.
- The title-bar record names its tabs file `ui/tabs.ts`; the file in the tree is `ui/doc-tabs.ts`. This file uses `ui/doc-tabs.ts`.
- The window record lists only the `core` and `window` lazy chunks of `@tauri-apps/api`; the title-bar work added `menu`, and `app.ts` also imports `event`. Section 3 lists all four.
- Bundle resources: `src-tauri/tauri.conf.json` ships `LICENSE`, `NOTICE` and `LICENSES.md` and `licenses/LGPL-2.1.txt` (the official LGPL 2.1 text, kept in `licenses/` at the repository root) under `licenses/` in every installer. No written offer is stored in this repository or produced by the build. Only the AppImage distributes LGPL libraries (WebKitGTK, GTK, libsoup and what the bundler copies with them); they are unmodified, `NOTICE` and section 5 say where their source is, and their versions are those installed on the build machine, which no step records per release.
- Collected licence texts (closed in v0.11.0): `setup/notices.py` writes `THIRD-PARTY-NOTICES.txt` with the full licence files of the Python runtime, the PyInstaller bootloader, every Python package the engine freezes on macOS, Linux and Windows (from each package's installed metadata), the twelve npm production packages (from `node_modules`), and the 496 crates `Cargo.lock` reaches from `formcraft` (from the cargo registry), plus a reference to the FFmpeg release the engine downloads, whose own `THIRD-PARTY-NOTICES.txt` and LGPL text travel with it. 38 crates publish no licence file (the `objc2` family, `jni`, `ndk` and others); their SPDX licence and repository are recorded with a note saying so. The file ships under `licenses/` in every installer (`bundle.resources`), is frozen into the engine and is shown in About formcraft, Third-party notices. `python setup/notices.py --check` (CI, `tests` job) fails when a pin, an npm package or a crate is added, removed or changed without the file following.
- The npm production tree (`npm ls --omit=dev --all`, recounted for v0.9.1) is twelve packages: the nine direct dependencies in `frontend/package.json`, `fflate` (through Spark) and the two type packages of mediabunny.
- No record covers the system web views on macOS (WKWebView) or Windows (WebView2); only WebKitGTK on Linux is listed. One record mentions that the Linux binary loads libdbus-1 through GTK and WebKitGTK, and no record gives its licence. No rows were added for either.
- Versions that no record gives: the five MPL-2.0 crates (read from `Cargo.lock`), the Vite build tree other than rolldown, postcss, lightningcss and typescript (read from the installed packages), winpthreads, rsvg-convert and the icon-render Pillow (left as "not recorded").
- httpx and httpcore: the licence files were read from the installed packages in the Python 3.13 environment. The Python 3.11 and 3.12 environments were not rebuilt for v0.2.0, so their copies were not read; the pins are the same in both requirements files.
- Audited (v0.3.0): the WebAssembly module inside `@sparkjsdev/spark` 2.3.1 is built from Spark's Rust sources. Spark's `rust/Cargo.lock` at the `v2.3.1` tag (fetched from the project's public repository on 2026-11-01) lists 167 packages: 3 are Spark's own workspace crates, and the 164 others were looked up one by one on crates.io. All are permissive: 140 are MIT, Apache-2.0 or a choice that includes them; Zlib (foldhash, slotmap, zlib-rs); Apache-2.0 only (codespan-reporting, gl_generator, glutin_wgl_sys, khronos_api, spirv, zopfli); CC0-1.0 (hexf-parse, tiny-keccak); ISC (libloading); Apache-2.0 OR BSL-1.0 (ryu); unicode-ident adds Unicode-3.0. No GPL, LGPL, MPL or AGPL crate appears. The lock file covers every target and build tool of Spark's workspace, so only part of it is compiled into the module. The obligations are notice-only (keep copyright and licence texts); the package's MIT `LICENSE` and this record satisfy them for the shipped module, and none of the Apache-2.0-only crates ships a NOTICE file in its published crate that would need repeating.
- Development-only packages (v0.3.0): `@types/three` brings five packages that are present only at build time, one of them (`@dimforge/rapier3d-compat` 0.12.0) Apache-2.0. None is in `frontend/dist`, so no Apache-2.0 notice travels with the app for it; section 4 lists all six.
- The MIT text of the Meshopt decoder embedded in `three` is taken from the `LICENSE.md` of the `meshoptimizer` package (1.1.1, a separate copy that is installed for development only), because the decoder file itself carries only a two-line header naming the MIT licence and the copyright line. Same author, same licence and same year range; section 13.
- Installed npm tree, recounted for v0.3.0: 34 packages by `npm ls --all --parseable`. The earlier record said 20; nine of the 14 extra packages are the ones v0.3.0 added (three, Spark, fflate and the six development-only packages), and the other five were not traced. The musl variants of the rolldown binding, lightningcss and the Tauri CLI that npm installed on this machine carry the same licences as their gnu siblings in section 4 and have no row of their own.
- Installed npm tree, recounted for v0.4.0: 37 packages by `npm ls --all --parseable` (38 lines with the project itself). The three new ones are `mediabunny` and its two type packages; the production tree (`npm ls --omit=dev --all`) went from six to nine packages. Defect D2-01 of the v0.4.0 audit (mediabunny in neither this file nor `NOTICE`) is closed by these records.
- mediabunny's `LICENSE` file is the plain MPL-2.0 text with no copyright line; "Copyright (c) 2026-present, Vanilagy and contributors" is read from the header of its source files (`src/index.ts` and others), and the package's `package.json` names the author as Vanilagy.
- The fflate copy inside three (`examples/jsm/libs/fflate.module.js`) names version 0.8.2 and the MIT licence but no copyright line. The MIT text in section 13 is the one installed with fflate 0.8.3 (Copyright (c) 2026 Arjun Barrett); the year of the 0.8.2 copy was not checked.
- The imports were checked by reading the source (`grep` of `frontend/src` on 2026-11-01): the add-ons named in the three row of section 3 are the only files imported from `three/addons`, none from `three/examples/jsm`, and `mediabunny` is imported once (`ui/scene/output/window-sink.ts`). No file imports `EffectComposer`, an outline pass or any other post-processing add-on.

---

## 12. Licence text: SIL Open Font License 1.1 {#ofl}

Applies to Inter and JetBrains Mono (section 3). The text is the one shipped in the installed packages, which is identical for both fonts.

Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)

Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL

```
-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

---

## 13. Licence text: MIT (Vite preload helper, three, Spark, fflate, Meshopt decoder) {#mit}

Applies to the small preload helper that the build inlines into the entry chunk (section 3). The text is the one shipped in the installed `vite` package. The MIT texts of three, `@sparkjsdev/spark`, fflate and the Meshopt decoder follow it, each under its own label; they are the texts shipped in the installed packages. The fflate text also stands for the fflate copy inside three (section 3). The MPL-2.0 text of mediabunny is not repeated here: it is the package's own `LICENSE` file, which travels with the bundled licences.

```
MIT License

Copyright (c) 2019-present, VoidZero Inc. and Vite contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

three 0.186.1 (the `LICENSE` file of the installed package):

```
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

@sparkjsdev/spark 2.3.1 (the `LICENSE` file of the installed package):

```
The MIT License

Copyright © 2025 WORLD LABS TECHNOLOGIES, INC.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

fflate 0.8.3 (the `LICENSE` file of the installed package):

```
MIT License

Copyright (c) 2026 Arjun Barrett

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Meshopt decoder inside three (header of `examples/jsm/libs/meshopt_decoder.module.js`: "This file is part of meshoptimizer library and is distributed under the terms of MIT License. Copyright (C) 2016-2026, by Arseny Kapoulkine"); the text is the `LICENSE.md` of the meshoptimizer package, 1.1.1 (see section 11):

```
MIT License

Copyright (c) 2016-2026 Arseny Kapoulkine

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## 14. Model catalogue data {#catalogue}

formcraft's model catalogue (`backend/app/catalogue/data/*.json`) is the project's own data. It records facts read from fal's and World Labs' public API documentation: endpoint names, field names, input limits and prices. No text from either service's documentation or website is copied into it or anywhere else in the repository; every label and sentence in the catalogue and in the window is written fresh. A price the provider does not publish is stored as null, never guessed.

Model names (for example the names of image, video, audio and 3D models) belong to their makers. formcraft uses a name only to say which model a request runs on, and implies no endorsement by or affiliation with the maker. No maker's logo, wordmark or artwork ships in the app, and no model weights ship: generation runs on fal's and World Labs' servers through their official APIs with the person's own keys.

---

## 15. Licence text: BSD 3-Clause (httpx and httpcore) {#bsd}

Applies to httpx 0.28.1 and httpcore 1.0.9 (section 2). The texts are the ones shipped in `licenses/LICENSE.md` of the installed `httpx-0.28.1.dist-info` and `httpcore-1.0.9.dist-info`; only the line breaks of the httpx text are reflowed to match the httpcore text, the wording is unchanged. The two licences differ only in the copyright line.

httpx:

```
Copyright © 2019, [Encode OSS Ltd](https://www.encode.io/).
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this
  list of conditions and the following disclaimer.

* Redistributions in binary form must reproduce the above copyright notice,
  this list of conditions and the following disclaimer in the documentation
  and/or other materials provided with the distribution.

* Neither the name of the copyright holder nor the names of its
  contributors may be used to endorse or promote products derived from
  this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

httpcore:

```
Copyright © 2020, [Encode OSS Ltd](https://www.encode.io/).
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this
  list of conditions and the following disclaimer.

* Redistributions in binary form must reproduce the above copyright notice,
  this list of conditions and the following disclaimer in the documentation
  and/or other materials provided with the distribution.

* Neither the name of the copyright holder nor the names of its
  contributors may be used to endorse or promote products derived from
  this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

---

## 16. Downloadable content: the starter pack {#downloadable}

New in v0.6.0. The Scene studio's starter pack has two parts, both listed in `backend/app/pack/manifest.json` (schema 1, version 1, 18 items, 36,724,763 bytes). The five assembled sets (5 items, about 6.2 MB) are bundled: they are in the repository tree under `backend/app/pack/sets/` and ship inside the engine (section 16.3). The five characters and eight skies (13 items, 30,304,895 bytes) are not bundled in any installer and are not in the repository tree as files: the engine downloads them into the data folder only when the person presses Install in the Scene studio, from the pinned addresses in the manifest. formcraft does not host or redistribute the files; each one comes from its upstream repository. The engine accepts only https addresses on `raw.githubusercontent.com` at a 40-character commit or on `github.com/.../releases/download`, checks the size and the SHA-256 of every file against the manifest, deletes a file that does not match, and rejects at load any item whose licence is not CC0-1.0 or CC-BY-4.0 (a non-commercial or no-derivatives item cannot be listed). The window reads the files at run time and, for characters, re-skins them in memory to the kit rig; no file on disk is edited.

Every item below is CC0 1.0 (public domain dedication): no obligation attaches. The credit lines are courtesy credits and are kept in the `credit` field of each manifest item.

### 16.1 Characters: KayKit Adventurers by Kay Lousberg

| Item | Pinned source | Licence evidence | Credit line |
| --- | --- | --- | --- |
| Barbarian, Knight, Mage, Rogue and Rogue Hooded (`Characters/gltf/{Barbarian,Knight,Mage,Rogue,Rogue_Hooded}.glb`, about 3.6 MB each; download addresses on `raw.githubusercontent.com`) | Repository https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0 at commit `672074b73ba276876a19e8816ecdc5241817ab47` (tree: https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/tree/672074b73ba276876a19e8816ecdc5241817ab47) | `LICENSE.txt` at the repository root at that commit: "License: (Creative Commons Zero, CC0)"; the README says "Licensed under CC0 1.0 Universal" (https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/blob/672074b73ba276876a19e8816ecdc5241817ab47/LICENSE.txt) | "Barbarian by Kay Lousberg (KayKit Adventurers), CC0 1.0", and the same line with Knight, Mage, Rogue and Rogue Hooded |

### 16.2 Skies: eight Poly Haven HDRIs as pinned in the three.js repository

The files are the 1024 x 512 Radiance `.hdr` copies in the three.js repository, https://github.com/mrdoob/three.js at commit `8086b3fda07a70bffad7ee39265c9617994ec482`, path `examples/textures/equirectangular/<id>_1k.hdr`. The repository's code licence is MIT; that licence covers the repository's code and is not what makes these files usable, and none of the repository's code is downloaded. The licence of each file is Poly Haven's: "Our assets are all licensed as CC0" (https://polyhaven.com/license).

| Sky (file id) | Author | Poly Haven page | Licence evidence | Credit line |
| --- | --- | --- | --- | --- |
| Venice Sunset (`venice_sunset`) | Greg Zaal | https://polyhaven.com/a/venice_sunset | Stated in the pinned repository: `examples/textures/hdr-native/README.md` at the commit above reads "Venice Sunset by Greg Zaal, CC0 / Poly Haven". Also the Poly Haven licence page | Venice Sunset by Greg Zaal, Poly Haven, CC0 1.0 |
| Blouberg Sunrise (`blouberg_sunrise_2`) | Greg Zaal and Rico Cilliers | https://polyhaven.com/a/blouberg_sunrise_2 | Not stated in the repository. Poly Haven licence page; asset confirmed by id on `api.polyhaven.com/info/blouberg_sunrise_2` | Blouberg Sunrise by Greg Zaal and Rico Cilliers, Poly Haven, CC0 1.0 |
| Spruit Sunrise (`spruit_sunrise`) | Greg Zaal | https://polyhaven.com/a/spruit_sunrise | Not stated in the repository. Poly Haven licence page; asset confirmed by id on the Poly Haven API | Spruit Sunrise by Greg Zaal, Poly Haven, CC0 1.0 |
| Quarry (`quarry_01`) | Sergej Majboroda | https://polyhaven.com/a/quarry_01 | Not stated in the repository. Poly Haven licence page; asset confirmed by id on the Poly Haven API | Quarry by Sergej Majboroda, Poly Haven, CC0 1.0 |
| Pedestrian Overpass (`pedestrian_overpass`) | Greg Zaal | https://polyhaven.com/a/pedestrian_overpass | Not stated in the repository. Poly Haven licence page; asset confirmed by id on the Poly Haven API | Pedestrian Overpass by Greg Zaal, Poly Haven, CC0 1.0 |
| Moonless Golf (`moonless_golf`) | Greg Zaal | https://polyhaven.com/a/moonless_golf | Not stated in the repository. Poly Haven licence page; asset confirmed by id on the Poly Haven API | Moonless Golf by Greg Zaal, Poly Haven, CC0 1.0 |
| Ferndale Studio (`ferndale_studio_04`) | Dimitrios Savva and Jarod Guest | https://polyhaven.com/a/ferndale_studio_04 | Not stated in the repository. Poly Haven licence page; asset confirmed by id on the Poly Haven API | Ferndale Studio by Dimitrios Savva and Jarod Guest, Poly Haven, CC0 1.0 |
| Monochrome Studio (`monochrome_studio_02`) | Grzegorz Wronkowski | https://polyhaven.com/a/monochrome_studio_02 | Not stated in the repository. Poly Haven licence page; asset confirmed by id on the Poly Haven API | Monochrome Studio by Grzegorz Wronkowski, Poly Haven, CC0 1.0 |

### 16.3 Bundled sets: assembled from KayKit pieces by Kay Lousberg

Unlike the characters and skies, these five sets ship inside the app and the frozen engine at `backend/app/pack/sets/` (6.2 MB in all) and are served by the engine from its own folder after a SHA-256 check, with no download. formcraft assembled each set into one GLB from unmodified KayKit pieces (geometry and textures as published), in metres; the recipes are kept in the planning records.

| Set (file) | Pieces from (repository at pinned commit) | Licence evidence | Credit line |
| --- | --- | --- | --- |
| Restaurant kitchen (`sets/kitchen.glb`) | KayKit-Game-Assets/KayKit-Restaurant-Bits-1.0 at `153c8a7535b48237854cb54ff6890679f8c574d1` | `LICENSE.txt` in that repository: "License: (Creative Commons Zero, CC0)" | Restaurant kitchen: pieces by Kay Lousberg (KayKit), CC0 1.0 |
| Apartment room (`sets/apartment.glb`) | KayKit-Furniture-Bits-1.0 at `96d5930a8dbdb363409bbc2d3341718b00e17c9c`, plus Restaurant Bits above | `LICENSE.txt` in each repository, same wording | Apartment room: pieces by Kay Lousberg (KayKit), CC0 1.0 |
| Town street (`sets/street.glb`) | KayKit-City-Builder-Bits-1.0 at `63976910ca04d16f0fc531b9c614244be8128713` | `LICENSE.txt`, same wording | Town street: pieces by Kay Lousberg (KayKit), CC0 1.0 |
| Moon base (`sets/moonbase.glb`) | KayKit-Space-Base-Bits-1.0 at `6dfbcac9927d06283752c4defd4882cfe0d29666` | `LICENSE.txt`, same wording | Moon base: pieces by Kay Lousberg (KayKit), CC0 1.0 |
| Stone hall (`sets/tavern.glb`) | KayKit-Dungeon-Remastered-1.0 at `b0ca9bd96a8072ab36a3a5464f00ed1e06a16d07` | `LICENSE.txt`, same wording | Stone hall: pieces by Kay Lousberg (KayKit), CC0 1.0 |

Obligation: none (CC0); the credit lines are kept in the manifest.

### 16.4 Decisions and gaps

- Licence evidence for seven of the eight skies: the house rule asks for the licence text in the source repository, and the three.js repository states it only for Venice Sunset. The other seven rest on Poly Haven's own site-wide statement, checked by asset id against the Poly Haven API on 2026-11-02; the files are Poly Haven's content at 1K. This reading is a decision the owner can overrule: removing the seven items from the manifest leaves the pack working with one sky.
- The five scenes assembled from KayKit Restaurant, Furniture, City Builder, Space Base and Dungeon Remastered pieces (same author, CC0) are in the manifest as bundled items and recorded as shipped in section 16.3.
- Not in the manifest, so not recorded as shipped: the 100Avatars R1 VRM characters (Polygonal Mind, CC0) and seven 2K sky originals, which need hosts the engine does not allow. Each needs a row in this section before it is added to the manifest.
- No new package entered v0.7.0 either: the Edit studio uses only packages already listed (mediabunny 1.61.6 for decoding and window-side export, unmodified and lazy; the bundled Inter and JetBrains Mono for the font picker). Its colour and gradient presets, shape stickers and the 24 sounds of the sounds library are formcraft's own, made in code (the sounds are synthesised by the engine on first use), so they carry no third-party licence. Engine-side export runs through the same ffmpeg already recorded; MP4 there uses whichever H.264 encoder that ffmpeg offers, and the family LGPL build has no libx264.
- No new package entered v0.6.0 (section 3). The catalogue gained two Meshy entries (rigging and character); section 14 applies unchanged: facts only, no weights, no logo.

## 17. Bundled starter content {#bundled-starter}

New in v0.10.0, re-sourced in v0.11.0. The folder `assets/starter/` ships inside every installer (Tauri resource `starter/`, about 118 MB). It holds 17 packs and 653 items. Every file comes from the publisher's own website or the publisher's own upload, not from a GitHub mirror. 16 packs are CC0 1.0 Universal; one, Prelinger Archives, is under the legacy Creative Commons Public Domain Dedication. Both are public domain dedications: no obligation attaches, and the credit lines below are courtesy credits. Each pack folder carries a `pack.json` (author, source address, version, retrieval date, and two licence evidence URLs) and a `LICENSE.txt`; `assets/starter/CREDITS.md` lists all 17 packs. The engine loads a pack only when its `pack.json` names CC0-1.0 or a public domain dedication and the folder holds `LICENSE.txt`. This content is separate from the downloadable starter pack in section 16 and from the five bundled sets in `backend/app/pack/sets`.

| Source and author | Packs and files | Source address | Evidence |
| --- | --- | --- | --- |
| Poly Haven artists (named per item) | 1 pack of 27 3D models, 1 pack of 26 PBR materials (78 maps), 1 pack of 16 HDRI skies with previews, 1K | https://polyhaven.com | https://polyhaven.com/license and the API record of each item, `LICENSE.txt` in each pack |
| ambientCG and its contributors | 1 pack of PBR textures (180 maps, 60 materials) | https://ambientcg.com | https://docs.ambientcg.com/license/ and each material's page, `LICENSE.txt` |
| Derived from ambientCG textures by the formcraft build | 1 pack of 8 colour palettes (images) | https://ambientcg.com | derivative data of CC0 works, `LICENSE.txt` |
| The Cleveland Museum of Art, The Metropolitan Museum of Art, The Art Institute of Chicago (open access) | 4 packs of reference pictures: Cleveland works (41) and photographs (41), Met photographs (33), Art Institute works (43) | https://www.clevelandart.org/open-access, https://www.metmuseum.org, https://www.artic.edu/open-access/open-access-images | each museum's open access statement and the CC0 status in each item's API record |
| Negative Space | 1 pack of 10 colour photographs (city and architecture) | https://negativespace.co | https://negativespace.co/license/ and each photo's page |
| Prelinger Archives (films by various original producers) | 1 pack of 17 film excerpts, audio removed, under the legacy Creative Commons Public Domain Dedication | https://archive.org/details/prelinger | each film's record and the collection statement, `LICENSE.txt` |
| graphite412 (Electronica 4 God netlabel) | 1 pack of 101 field recordings and foley sounds | the author's own uploads on https://archive.org (djt002, djt003, djt005) | the CC0 licence in each item's metadata record and the author's CC0 statement in each item's description, `LICENSE.txt` |
| Komiku (Monplaisir), WinAAA, ricohman | 3 packs of music: 3 Komiku tracks and 3 WinAAA loops (50 second excerpts), 4 short jingles | the publishers' own uploads on https://archive.org | the CC0 licence in each item's metadata record and the CC0 statement in each item's description, `LICENSE.txt` in each pack |
| NodeAgentc, Inc., generated for FormCraft | 2 packs: FormCraft Synth Audio (19 sounds) and FormCraft Generated Video (29 clips), made procedurally for this project and dedicated to the public domain under CC0 1.0 by NodeAgentc, Inc. | not applicable (generated) | `LICENSE.txt` in each pack |

The demo projects in `assets/demos/` (six `.fcrft` files and their covers) are original to formcraft.
