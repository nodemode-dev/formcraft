---
name: agent-bridge
description: "Owns how outside agents reach formcraft: the MCP tool table, the engine bridge to the open window, consent, the token, the stdio launcher and the client configs (.mcp.json, .codex/config.toml, .cursor/mcp.json). Load when a task adds or changes an MCP tool, resource or prompt, the agents Preferences section, approvals, or formcraft mcp."
---

# Agent bridge

## Purpose

Keep one door for agents. Tools call what the UI calls, money and deletion always ask, and the tool names stay frozen. Hand back a tool that appears in `tools/list`, runs, and is described in both skills.

## Preconditions

Read `references/tool-map.md` fully. Read the agent sections of `backend/HASHOUT_LOG.md` and `frontend/HASHOUT_LOG.md` once they exist.

## Procedure

1. Classify the tool: engine-direct (service in the engine, works with the window closed) or window (needs a DOM-free store; goes through the bridge).
2. Engine-direct: add it to the table in `backend/app/services/mcp_tools.py` over an existing service. Window: add it under `frontend/src/automation/tools-*.ts` over the store method the UI uses, in one undo step, and mirror it in `automation/catalogue.ts`.
3. Give the name (snake_case, family prefix), `title`, input schema, and the four annotation hints. A new name never reuses an old one.
4. Consent order: `agentsAllowed` first, then per-client policy (`allow`, `ask`, `deny`), then risky tools ask in the window; with no window a risky tool is refused. `generate` needs `acceptCostUsd` at or above the estimate.
5. Secrets: never in a result, resource, log or error. Never expose key, settings or agent routes.
6. Client configs launch `./formcraft mcp` and stay small: `.mcp.json` (Claude Code, `type` stdio), `.codex/config.toml` (raise `startup_timeout_sec`), `.cursor/mcp.json` (`type` stdio). Use no absolute user paths in committed files. Antigravity has no file in the repo: `setup/agents.py` (`./formcraft agents install`) merges an absolute-path entry into `~/.gemini/config/mcp_config.json`, and `agents sync` keeps `.agents/skills` and `agents/manifest.json` in step with the tool table.
7. Add the row to `references/tool-map.md`, update `formcraft-driving` if agents should use it, then run `python3 .claude/skills/check_skills.py`.
8. Log the change in the matching `HASHOUT_LOG.md`.

## Gate

- `check_skills.py` exits 0 (no drift against the frozen list or `mcp_tools.py`).
- A protocol-level client (scratch script) gets the tool in `tools/list`, a successful call, and the right `isError` code for a refusal.
- `window_required` answers promptly when no window is connected.

## Hands back

The tool name and hints, the code locations, the consent behaviour, the check output.

## Owned resources

- `references/tool-map.md`, `references/engine-routes.md`, `references/verification.md`.
