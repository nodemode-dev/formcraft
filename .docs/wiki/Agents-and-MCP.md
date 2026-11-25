# Agents and MCP

formcraft arrives in v0.8.0 with a Model Context Protocol (MCP) server, so a coding or chat agent can generate media, search the library, manage projects and, with the window open, drive the Scene, Canvas, Board and Edit studios. Agents are off by default. Nothing is exposed until you turn them on in Preferences, Agents.

## How it fits together

| Part | Where | Job |
| --- | --- | --- |
| Launcher | `formcraft mcp` (`setup/mcp_stdio.py`, Python standard library only) | speaks MCP on standard input and output and forwards each message to the engine over loopback HTTP. It keeps no state |
| Server | the engine, `POST /mcp` and `/api/agents/*` (`backend/app/routers/mcp.py`, `routers/agents.py`, `services/agents.py`, `services/mcp_protocol.py`, `services/mcp_tools.py`) | the tool table, consent, token, activity, approvals and job waiting. The protocol is written by hand with no SDK dependency |
| Bridge | engine queue plus a long-poll from the window (`frontend/src/automation/`) | runs the tools that only the window can run, because the studio stores and the renderer live there |

The server speaks two protocol generations: the stateless `2026-07-28` revision (`server/discover`, version in `_meta`) and the handshake revisions such as `2025-11-25` (`initialize`, `notifications/initialized`, `ping`). It offers tools, plus a few resources and prompts.

## Engine tools and window tools

Engine tools work with the window closed. Window tools need the app open and answer `window_required` when no window is polling, and within a few seconds after the window closes or reloads, instead of waiting out the call limit (90 seconds; longer for `edit_export` and `scene_capture`). Tool names are frozen.

| Group | Tools |
| --- | --- |
| Status and models | `app_status`, `models_list`, `edit_capability` |
| Generation | `plan_generation`, `estimate_cost`, `generate`, `jobs_list`, `job_get`, `job_wait`, `job_cancel`, `mask_video` |
| Library | `library_search`, `library_item`, `library_frame`, `library_update`, `library_import`, `library_save_copy`, `library_delete` |
| Organising | `folders_list`, `folders_create`, `folders_update`, `folders_delete`, `folders_add_items`, `tags_list`, `tags_apply`, `tags_rename`, `tags_delete`, `characters_list`, `characters_get`, `characters_create`, `characters_update`, `characters_delete`, `prompt_history` |
| Projects and packs | `projects_list`, `projects_get`, `projects_create`, `projects_update`, `projects_export`, `projects_import`, `projects_delete`, `sounds_list`, `sounds_import`, `starter_pack_status`, `starter_pack_install` |
| Window: commands | `commands_list`, `command_describe`, `command_run`, `studio_state`, `studio_open` |
| Window: Edit | `edit_state`, `edit_add_media`, `edit_add_text`, `edit_move`, `edit_trim`, `edit_split`, `edit_remove`, `edit_set_param`, `edit_toggle_key`, `edit_set_speed`, `edit_add_effect`, `edit_set_mask`, `edit_bookmark`, `edit_settings`, `edit_undo`, `edit_redo`, `edit_export` |
| Window: Scene, Canvas, Board | `scene_state`, `scene_add`, `scene_update`, `scene_capture`, `canvas_state`, `canvas_add_image`, `board_state`, `board_add_items` |

Every tool has a title, a description and the four annotation hints (read-only, destructive, idempotent, open-world). `commands_list` shows the same command catalogue the window uses, with a description, parameters, whether the command changes anything and whether it is risky. Prefer a command over a low-level tool when one exists. Window tools appear in `tools/list` once the window has mirrored them; a change fires `notifications/tools/list_changed`.

Never exposed: provider keys (reading, writing or testing them), engine settings, encode sessions, cover uploads and the agent routes themselves.

## Consent, token and policies

- Master switch: Preferences, Agents, "Let outside agents use formcraft". It is the engine setting `agentsAllowed` and is off by default. While it is off every agent call is refused.
- Token: a random token in the file `agent.token` in the data folder, readable only by you. `formcraft mcp` reads it (or takes `FORMCRAFT_MCP_TOKEN`) and sends it as a bearer token to `/mcp`. Rotate it in Preferences, Agents; the token itself is never shown or returned.
- Policy per client: each client (by the name it reports when it connects) is set to allow, ask or deny.
- Ask: risky actions always ask in the window and wait up to 120 seconds. Risky means `generate`, `library_delete`, `projects_delete`, `library_import`, `starter_pack_install`, `library_save_copy` or `projects_export` with `overwrite`, and `command_run` for a command marked risky. With no window open a risky call is refused. If the agent gives up while the prompt is showing, the prompt closes by itself.
- Activity: Preferences, Agents lists the last 200 calls with client, tool, status and time, and a Stop button that cancels every pending bridged call.
- Secrets never appear in results, resources, logs or errors.

## The cost rule

`generate` costs money. It refuses unless the call carries `acceptCostUsd` at or above the estimate, so the agent must call `plan_generation` or `estimate_cost` first and pass the figure. The calls are idempotent by `clientRequestId`. A cancelled World Labs job may still be charged by the provider.

## Connect a client

Use an absolute path to the `formcraft` program that FormPortal or your installer placed on your computer, or `./formcraft` from a clone. FormPortal can write these entries for you. The server name is `formcraft`. If formcraft is not open, `formcraft mcp` starts a headless engine for itself and stops it when the client disconnects. If the app is open it attaches to the app's engine.

### Claude Code

```shell
claude mcp add --transport stdio formcraft -- /path/to/formcraft mcp
claude mcp get formcraft
```

In a clone of this repository, `.mcp.json` already runs `./formcraft mcp` for the project.

### Claude Desktop

Edit `claude_desktop_config.json` (Settings, Developer, Edit Config), then restart Claude Desktop completely.

```json
{
  "mcpServers": {
    "formcraft": { "command": "/path/to/formcraft", "args": ["mcp"] }
  }
}
```

The file is `~/Library/Application Support/Claude/` on macOS, `%APPDATA%\Claude\` on Windows (escape backslashes in JSON) and `~/.config/Claude/` on Linux. A per-platform `.mcpb` bundle attached to releases (`formcraft-mcp-<version>-<platform>-<arch>.mcpb`) runs the packaged engine in MCP mode and installs without editing JSON.

### Codex

```toml
[mcp_servers.formcraft]
command = "/path/to/formcraft"
args = ["mcp"]
startup_timeout_sec = 60
tool_timeout_sec = 120
```

This goes in `~/.codex/config.toml`, or `.codex/config.toml` in a trusted project. The default start-up limit is 10 seconds; raise it if the first start is slow.

### Cursor

```json
{
  "mcpServers": {
    "formcraft": { "type": "stdio", "command": "/path/to/formcraft", "args": ["mcp"] }
  }
}
```

This goes in `~/.cursor/mcp.json`, or `.cursor/mcp.json` in a project.

### Antigravity

```json
{
  "mcpServers": {
    "formcraft": { "command": "/path/to/formcraft", "args": ["mcp"] }
  }
}
```

This goes in `~/.gemini/config/mcp_config.json`. Restart Antigravity, or refresh its MCP list, after you change it.

### All at once

`./formcraft agents install` writes the Claude Code, Codex and Cursor entries (`.mcp.json`, `.codex/config.toml`, `.cursor/mcp.json`) in the formcraft folder and in the folder you ran it from, adds formcraft to Antigravity's `~/.gemini/config/mcp_config.json`, and copies the two skills to `~/.claude/skills`, `~/.agents/skills` and `.agents/skills`. It merges into existing files, keeps every other server, and saves the old file as `.bak-<time>` before changing it. `--dry-run` lists what it would do and writes nothing. `./formcraft agents sync` refreshes the skill copies and `agents/manifest.json`; `sync --check` changes nothing and exits 1 when they are stale.

## Launcher options

`formcraft mcp [--attach] [--root DIR] [--read-root DIR] [--user-data-dir DIR] [--where]`. `--attach` never starts an engine. `--root` and `--read-root` confine where agents may import from and save to. `--user-data-dir` picks the data folder. `--where` prints the data folder, the engine it found and the token file, and starts nothing. The environment variable `FORMCRAFT_MCP_URL` points at a specific engine and `FORMCRAFT_MCP_TOKEN` supplies the token. On stdout the launcher writes only protocol messages, one per line; logs go to standard error and the engine log.

## Skills

Two Claude skills ship in `.claude/skills/`: `formcraft-driving` teaches an agent to use formcraft through these tools, and `formcraft-harness` teaches an agent how to change this repository. Releases attach them as `formcraft-skills-v<version>.zip`.

## Contract for a new tool

- Name in snake_case, never renamed after release. Give it a title, a description, an input schema and all four hints.
- Call the same service or store action the interface calls. No second code path, and one undo step for each window mutation.
- Check `agentsAllowed` first. If it can spend money or delete, mark it risky and require consent; if it spends money, require `acceptCostUsd`.
- Return failures as tool errors with the engine's `error.code`. Never return key material.
