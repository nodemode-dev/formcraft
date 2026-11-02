# Providers and keys

formcraft generates through two cloud services, using their official APIs and your own keys, and can use ComfyUI as an optional local connection. It does not use accounts, shared credits or captured web sessions.

| Provider | What it makes | Where to get a key |
| --- | --- | --- |
| fal | images, video, music, sound, voice, 3D objects, camera angles, background and region removal, upscaling | https://fal.ai/dashboard/keys |
| World Labs | explorable worlds | https://platform.worldlabs.ai/api-keys |
| ComfyUI (optional) | a local address you run yourself | none, enter its URL |

## Add a key

1. Open Preferences (Mod+Comma), then Connections.
2. Paste the key for fal, and for World Labs if you want worlds, and save.
3. Press Test. formcraft asks the provider to confirm the key and says plainly if it was refused.

The engine stores the key in the system password store (Keychain, Credential Manager or the Secret Service) under the service name `formcraft`. The window never holds a key after you save it, and no key is written to a file, a project, a log or an environment variable. Removing a key in Connections deletes it from the store.

## Cost

Every run shows a dollar estimate before it starts, labelled as an estimate. The provider sets the final charge. Preferences, Generation can ask before runs estimated at one dollar or more, and sets what happens when you ask for a size or length the model does not offer (upgrade, downgrade, or stop and tell you). Agents must pass the estimate back before `generate` runs, see [[Agents-and-MCP]].

## The model catalogue

The 122 models are data in `backend/app/catalogue/data` (`image.json`, `video.json`, `audio.json`, `mesh.json`, `utility.json`, `world.json`), checked by `backend/app/catalogue/validate.py`. Each field, limit and price was read from the provider's own schema and price page. Adding a model is a data change only.

## Source map

| Path | What lives there |
| --- | --- |
| `backend/app/providers/` | `fal.py`, `worldlabs.py`, shared `http.py` and `base.py` |
| `backend/app/services/secrets.py` | the password store wrapper |
| `backend/app/routers/keys.py` | key status, save, delete and test routes |
| `backend/app/planner/` | request building and price estimates |
| `frontend/src/ui/panels/connections.ts` | the Connections panel |

## Contract

- A provider client reaches only its own documented host, with the official API and the user's key. No impersonated headers, no browser emulation.
- Key routes are never reachable by agents, and `app_status` reports only whether a key exists.
- A new provider needs a catalogue file, a licence check and a row in `LICENSES.md` and `NOTICE` if it adds a dependency.

Not yet run: generation has been checked against published schemas and a mock, not against the real services.
