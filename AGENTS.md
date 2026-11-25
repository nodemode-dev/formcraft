# AGENTS.md

Read `CLAUDE.md` in this folder first. It holds the project summary, the clean-room rules, the build rules and the commit rules, and it applies to every coding agent (Claude Code, Codex, Cursor, Antigravity) working in this repository.

formcraft's MCP server runs over stdio with `./formcraft mcp` (it attaches to the running engine at http://127.0.0.1:8290, or starts a headless one). Configs: `.mcp.json`, `.codex/config.toml`, `.cursor/mcp.json`, and for Antigravity `~/.gemini/config/mcp_config.json`. Run `./formcraft agents install` to write them for your home folder and the folder you ran it from, and to install the skills. The skill packs live in `.agents/skills`: `formcraft-driving` (using the app) and `formcraft-harness` (changing this repository). Agents are off until the person turns them on in Preferences, Agents.
