# formcraft on Android

formcraft for Android (new in v0.14.0) is the same window and the same engine as the desktop app, inside one app. It needs Android 14 or later on a 64-bit Arm device. Get the APK from the release (`formcraft-0.19.0-android-arm64.apk`) through https://formai.tools/download/ or FormPortal, see [[Getting-Started]].

The Android app is in testing. It is built by the release pipeline, but the developers have not yet run it on a physical phone or tablet, so expect rough edges and please report what you find (Help, Report a Problem...).

## The layout on each device

| Device | Layout |
| --- | --- |
| A wide window (1024 dp or more) with a mouse or touchpad, for example Samsung DeX or a Chromebook | the desktop layout |
| A tablet (600 dp or wider) | touch-sized controls |
| A phone | a compact layout |

The full menu row is at the top on every device and scrolls sideways when it does not fit. Plugging in or removing a mouse switches the layout. The Back button goes back a page inside the window when it can, and otherwise sends formcraft to the background without closing it. An older Android System WebView that lacks a feature formcraft needs makes the app say so and stop; update Android System WebView from the Play Store.

## What works and what does not

| On Android | Not on Android |
| --- | --- |
| The studios: Create, Canvas, Scene, Board, Edit, the Tools and the Library | the starter library and the demo projects (the Android app does not carry them) |
| Generating with your fal and World Labs keys | the Terminal tabs and the desktop agent programs (Claude Code, Codex, Cursor, Antigravity as programs on the device) |
| Video and audio work, with the FFmpeg the app carries (since v0.14.1) | the MCP launcher for outside agents |
| The Assistant, Ollama by its address, and Claude Code, Codex, OpenCode and Grok Build inside Termux | a save sheet to pick where a file goes (see below) |
| Opening a `.fcrft` from a file manager or by sharing it to FormCraft | |

## Opening projects

Tap a `.fcrft` in a file manager and choose FormCraft, or share it to FormCraft from another app. formcraft copies it into its own storage and opens the copy. Only `.fcrft` files open this way, up to 4 GB.

## Saving

On Android, the Form apps save through Android's own save sheet, ACTION_CREATE_DOCUMENT, where you choose the place (the device, an SD card or a cloud drive). formcraft v0.14.1 does not have that sheet yet. Save, exports and downloads stay inside formcraft's own storage on the device: they are in the library and the projects list, but other apps and the Files app cannot see them. Keep this in mind before you uninstall the app or clear its data, which removes them.

## Agents through Termux

1. Install Termux (from F-Droid or GitHub) and, inside it, the agents you want: Claude Code, Codex, OpenCode or Grok Build.
2. In formcraft open the dock (Agents) and the Termux agents tab.
3. Press "Allow running commands in Termux" and accept Android's question.
4. In Termux, add the line `allow-external-apps=true` to the termux.properties file in the .termux folder of Termux's home, then restart Termux.
5. Press Check again. Each agent Termux has gets a Start button, and opens in a Termux session.

The tab shows both setup steps until they are done.

## Ollama and the Assistant

The Ollama tab reaches an Ollama server by its address, on another computer or in Termux on this device; Change the Address sets it and "Use Ollama in the Assistant" points the Assistant at it. Any other provider is set in Preferences, Providers, see [[Manual-Agents-and-Assistant]].

## Keys on Android

Provider keys are kept in an encrypted file sealed with a key held by Android's Keystore. If that Keystore key is lost (for example after moving the app's data to another device), formcraft stops at start with a plain message rather than overwriting the old file; see [[Troubleshooting]].
