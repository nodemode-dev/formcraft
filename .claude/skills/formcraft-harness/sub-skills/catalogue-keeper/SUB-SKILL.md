---
name: catalogue-keeper
description: "Maintains the formcraft model catalogue as data: backend/app/catalogue/data JSON files, the option vocabulary, the validator, pricing words and the starter pack. Load when a task adds, edits or retires a model, a page, an input name, an option key, or a starter pack set."
---

# Catalogue keeper

## Purpose

Keep the catalogue declarative. A model is a data entry, never code; the planner turns it into a provider call. Hand back entries that pass the validator and read correctly in the picker.

## Preconditions

Read the `app/catalogue/*` and `app/planner/*` sections of `backend/HASHOUT_LOG.md`, and the schema and category documents in the planning sidecar (`CAT_00_SCHEMA.md` and the category files). Provider contracts are `PROV_01_FAL_CONTRACT.md` and `PROV_02_WORLDLABS_CONTRACT.md`.

## Procedure

1. Choose the group file: `audio.json`, `image.json`, `mesh.json`, `utility.json`, `video.json` or `world.json` in `backend/app/catalogue/data/`.
2. Write the entry from the contract: id, provider, kind, page, inputs, options, pricing, limits. Use only vocabulary in `catalogue/vocab.py` (pages, kinds, providers, input names, generic option keys); extend the vocabulary there first if a new page or input is needed.
3. Check option labels and values have plain words in `planner/words.py` and `frontend/src/engine/labels.ts` (the UI passes them through `t()`).
4. Never put a price you cannot source; pricing words come from the contract.
5. A model for a new provider needs a provider client first (engine-builder) and a licence decision (licence-keeper).
6. Run the validator through the engine self-check; problems reject, notes inform.
7. The starter pack lives in `app/pack/manifest.json` and `sets`; every asset needs a recorded licence.
8. Log in `backend/HASHOUT_LOG.md`; update the model count where the docs state it (118 models, 6 data files).
9. When a provider drops a model, remove its entry. When it drops one value of a choice, take the value out of `values` and name it in the option's `retired` map, so a stored request that asks for it is refused by name.

## Gate

- `python backend/formcraft_engine.py --selfcheck` reports the catalogue with zero problems.
- `POST /api/plan` for the new entry answers a plan with no errors in a scratch engine.
- No entry names the studied application or its vendor.

## Hands back

Entries added or changed by id, vocabulary additions, self-check output.

## Owned resources

- `references/engine-routes.md` for `/models`, `/plan`, `/costs/estimate`.
- `references/verification.md`.
