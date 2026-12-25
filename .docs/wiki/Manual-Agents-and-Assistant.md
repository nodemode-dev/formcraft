# Agents and the Assistant

formcraft can be worked by AI agents in three ways: the Assistant inside formcraft, agent programs started in formcraft's own dock, and outside agents (Claude Code, Codex, Cursor, Antigravity, Grok Build, OpenCode, Claude Desktop) that connect over MCP. All three are optional. A paid generation asks you first, unless you have allowed spending up to an amount you set.

## The agent dock

Open it with the Agents button at the top right of the title bar, View, Show Agents, or Mod+Backquote. It docks on the right or at the bottom of the window, and stays out of the way until you open it. Its tabs:

| Tab | Where | What it is |
| --- | --- | --- |
| Assistant | desktop and Android | asks a language model of your choice and runs formcraft's own commands |
| Terminal | desktop | a shell on your computer (View, Show Terminal or New Terminal) |
| Claude Code, Codex, OpenCode, Grok Build, Cursor, Antigravity | desktop | the agent program, started in a tab with formcraft's tools already connected |
| Ollama | desktop and Android | an Ollama server by its address, for the Assistant |
| Termux agents | Android | Claude Code, Codex, OpenCode and Grok Build running inside Termux, see [[Manual-Android]] |

A program that is not installed shows an Install button, which runs its maker's official installer in a terminal tab and shows the command first. The same is in Search commands as Install Claude Code, Install Codex, Install Cursor, Install Antigravity, Install Grok Build, Install OpenCode and Install Ollama. The dock opens on Claude Code when it is installed. The first time an agent program runs it may ask you to sign in to its own service.

## The Assistant

The Assistant is a chat in the dock. You ask in plain words ("show the library", "switch to the Edit studio") and it runs formcraft's own commands, the same ones as the menus, and says what it ran.

1. Open Preferences, Providers.
2. Choose a Provider and a Model, and save its Key (see [[Manual-Providers-and-Keys]]).
3. Turn on "Turn on the Assistant".
4. Open View, Assistant, type in the line "Ask the assistant to do something in formcraft" and press Send.

It is off until you turn it on. It never runs a command marked risky, and it does not run Quit, Preferences or Report a Problem. When a command cannot run right now it says so ("... is not possible now.") instead of guessing. It does not start paid generations.

## Letting outside agents use formcraft

Outside agents reach formcraft through its MCP server. This is off until you allow it.

1. Open Preferences, Agents, and turn on "Let outside agents use formcraft".
2. Connect your agent. Connect a client in the same section shows the setup for each program, and the command line `formcraft agents install` writes them all (details for developers in [[Agents-and-MCP]]).
3. When an agent asks to change something, a request card appears in the window. Choose Allow (Enter), Deny (Esc), Always allow in this project, Stop asking for this session, or Allow all when several wait.
4. Generating media costs money, so `generate` always asks with the estimated cost unless you turned on "Allow spending without asking" with a limit in Preferences, Agents, Allowed. Deleting, importing files into the library and overwriting always ask too. Opening a `.fcrft` project file (`projects_import`) follows the agent's level below.

Preferences, Agents, Clients sets a level for each agent (Ask every time, Ask once per session, Always allow in this project, Always allow everywhere, or Deny). Allowed lists every standing permission with a Revoke button, and Recent calls lists the last 200 calls with a Stop button.

## Good to know

- Agents never see your provider keys.
- Tools that work in the studios need the formcraft window open. With formcraft closed, an agent can still generate, search the library and manage projects.
- On Android there is no `formcraft mcp` command to set up in an agent program. The Assistant and the Termux agents are the way in there; the engine's address is shared only with other Form apps on the same device. Whether a Termux agent gets formcraft's tools has not been checked.
