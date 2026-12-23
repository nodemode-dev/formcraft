---
name: formcraft-driving
description: "Drives the running formcraft app through its MCP tools. Use whenever an agent must operate formcraft rather than change its code: connect to formcraft mcp, get consent, plan and generate images, video, audio, 3D and worlds with acceptCostUsd, wait on jobs, search the library, build a timeline edit, stage a scene and capture shots, export a video. Not for editing the formcraft repository: formcraft-harness covers that."
license: Apache-2.0
metadata:
  audience: agents using the app through MCP
  version: "0.9.1"
---

# Driving formcraft through MCP

formcraft exposes one MCP server, started with `formcraft run mcp` (stdio; `formcraft run mcp --check` prints its name, version and tool count). The 52 engine-direct tools always work, with the app window closed; the 60 window tools work only while the app window is open. Use only the tool names listed in `references/tools-by-task.md`: the set is frozen and a name that is not there does not exist. If a tool you expect is missing from `tools/list`, say so; do not invent a substitute call.

## Connect

1. The repo ships `.mcp.json` (Claude Code, and Grok Build reads it too), `.codex/config.toml` (Codex) and `.cursor/mcp.json` (Cursor), each launching `./formcraft mcp`; Antigravity reads `~/.gemini/config/mcp_config.json`, OpenCode reads `opencode.json`, and `./formcraft agents install` writes them all. Elsewhere, register the installed `formcraft` executable with the argument `mcp`. On Android there is no `formcraft mcp` command: agents run in Termux and reach the app's engine only through the engine provider of a Form app signed with the same key.
2. Call `app_status` first. It reports the engine, which provider keys are present (never the key), and whether a window is connected.
3. Consent is off by default. If a call answers that agents are not allowed, ask the person to open Preferences, Agents, switch agents on and choose allow or ask for this client. Never try to work around it; no tool changes consent, keys or settings.
4. Window tools answer `window_required` when the app is closed. Ask the person to open formcraft, then retry; do not loop.

## Rules that protect the person

- Money: plan first, then estimate, then generate. `generate` refuses without `acceptCostUsd` at or above the estimate, so show the person the estimate and take their go-ahead before passing it. Reuse one `clientRequestId` for a retry so a repeat never charges twice.
- Destructive and risky calls (`library_delete`, `projects_delete`, `library_import`, overwriting exports, `starter_pack_install`, `body_pack_install`, `garment_fit`) ask in the window. Wait for the answer; a denial is final for that call.
- World jobs may still be charged after `job_cancel`. Say so before cancelling one.
- Prefer reading before writing: `library_search`, `projects_get`, `edit_state`, `scene_state` first.
- Report errors with their code (`plan_invalid`, `provider_not_configured`, `window_required`) and the fix, not a retry storm.

## By kind of task

| Task | Go to |
| --- | --- |
| Generate something and wait for it | Generate in `references/tools-by-task.md` |
| Find, tag, move or save library items | Library in `references/tools-by-task.md` |
| Build or change a video edit | Edit in `references/tools-by-task.md` |
| Stage a 3D scene and capture shots | Scene in `references/tools-by-task.md` |
| Canvas and board work | Canvas and board in `references/tools-by-task.md` |
| Projects and files | Projects in `references/tools-by-task.md` |
| Anything the UI can do with no dedicated tool | `commands_list`, `command_describe`, `command_run` |
| Failures and what they mean | Errors in `references/tools-by-task.md` |

## The app's own Assistant and menus

formcraft also has an Assistant tab in its agent dock, off until the person turns it on in Preferences, Providers. It uses the language model chosen there (OpenCode, OpenCode Go, Anthropic, OpenAI, xAI, Google, OpenRouter, Ollama, LM Studio or a custom OpenAI-compatible address) and runs the same commands as the menus. No MCP tool reads or changes providers, keys or the Assistant switch. The menus are in the window's titlebar on Windows, Linux and Android and in the macOS menu bar; `commands_list` returns the same commands on every system.

## Default workflow for a generation request

1. `app_status`, then `models_list` for the page (image, video, audio, object, world) to pick a model id.
2. `plan_generation` with the intended request; read warnings and errors, adjust options, repeat until clean.
3. `estimate_cost` with the same body. Tell the person the figure.
4. `generate` with the same body, `acceptCostUsd`, and a fresh `clientRequestId`.
5. `job_wait` on the returned job; poll with `job_get` if the wait times out. Terminal statuses are `succeeded`, `failed`, `cancelled`, `timed_out`.
6. `library_item` or `library_frame` to inspect the result; `library_update` to name or tag it.
