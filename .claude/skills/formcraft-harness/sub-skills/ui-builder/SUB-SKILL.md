---
name: ui-builder
description: "Changes anything the eye sees in formcraft: markup, CSS, tokens, the z-index scale, inline currentColor icons, themes, dialogs, Preferences sections, toasts, menus, status bar. Load when a task touches frontend/src/ui, frontend/src/styles, tokens.css, icons.ts or prefs-dialog.ts, or when a flash, flicker or layout jump is reported."
---

# UI builder

## Purpose

Own rendering. Hand back UI that appears once, changes in place, uses only tokens and inline icons, and is measured under throttling.

## Preconditions

Read the layer table in `frontend/HASHOUT_LOG.md` (z-index), the `ui/dom.ts` entries and the section for the file you edit. Read `references/architecture.md` for the folders.

## Procedure

1. Build the DOM once in the component's constructor or mount. Later changes patch text, attributes and classes in place; lists use `patchList` from `ui/dom.ts` (removal pass first, then survivors, so no survivor is moved).
2. Reserve space for anything that appears later: fixed widths, `visibility: hidden` for empty slots, never `display: none` that changes layout.
3. Colours, spacing, radii, shadows and z-index come from `styles/tokens.css`. Pick the lowest `--z-*` layer that works (`--z-raised`, `--z-rail`, `--z-menu`, `--z-modal`, `--z-settings`, `--z-context`, `--z-toast`, `--z-portal`). No raw numeric z-index, no new layer without a row in the layer table.
4. Icons: inline SVG with `currentColor` in `ui/icons.ts` (or a studio-local `icons.ts`). No icon library; no three-star sparkle.
5. Class prefixes: `cv-` for foundation parts, `fc-` for formcraft parts. One stylesheet per surface in `styles/`.
6. Preferences sections are separate regions of `ui/prefs-dialog.ts`; re-read the file right before editing because other agents edit other regions. Persist through `ui/prefs.ts` with validated fields; storage reads and writes sit in try and catch.
7. Text goes through `t()` from `ui/i18n.ts`. No emoji, no U+2014.
8. Theme boots before first paint (`index.html` inline script); reveal after the first real paint (`revealApp`).
9. Log in `frontend/HASHOUT_LOG.md` with file and symbol; update the layer table if a layer gained a user.

## Gate

- `npx tsc --noEmit` and `npm run build` pass.
- A search finds no raw numeric `z-index` and no hex colour outside `tokens.css` in the files touched.
- The throttled procedure in `references/verification.md` reports clean or expected-only.

## Hands back

Files edited with regions, tokens used, the throttled result with counts.

## Owned resources

- `references/architecture.md`, `references/verification.md`.
