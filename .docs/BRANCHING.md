# Branching

formcraft uses a short branch model so the release machinery can read it. Versions are semantic and written with dots: tags and branches read `v0.9.0` and `compile_v0.9.0`, never `v090` or `v0_9_0`.

## Branch table

| Branch | Purpose | Rules |
| --- | --- | --- |
| `main` | the working line; always builds and type-checks | changed by pull request; no force pushes; `ci.yml` must pass |
| `feat/<area>-<topic>`, `fix/<area>-<topic>`, `docs/<topic>` | one change each, branched from `main` | merged into `main` and deleted; areas are `engine`, `window`, `shell`, `setup`, `agents`, `docs` |
| `compile_v<version>` | a release cut, for example `compile_v0.9.0` or `compile_v0.9.0-beta.1` | created from a commit on `main`; the version files must equal `<version>`; never force pushed; never rewritten after formcompiler has built it |

Main is the release branch. Tags are `v*.*.*` with dots, live on main only, and are set by formcompiler at the gated commit when it drafts the release. A fix to a released version goes to `main` first and is then cut as the next version on a new `compile_v*` branch.

## Commits

Every commit of nodemode-ai's own work has one author and committer, `nodemode-ai <mackin@nodemode.ai>`, set per commit with `-c user.name=nodemode-ai -c user.email=mackin@nodemode.ai`. A contributor, and any chat or agent working for one, commits under the contributor's own name and GitHub email instead, and nobody else's commits are re-authored, re-signed, squashed or rebased. No `Co-Authored-By` or session trailer, and no "Generated with" line in a pull request. Message form: `type(scope): summary (x.y.z)`, then a body saying what changed, why, and what was run to check it.

## Pull request flow

1. Branch from `main` with the prefix above.
2. Make single-region edits, update the `HASHOUT_LOG.md` beside the code and, when a contract changes, its page in `.docs/wiki/`.
3. Run `./formcraft selfcheck` and `./formcraft version`.
4. Open a pull request into `main`. CI must be green.
5. Merge with a merge commit, through the owner's `fpush` or `formpr`, which sign the commits first. Never squash and never rebase-merge. Delete the branch. The `wiki` workflow publishes `.docs/wiki/` when it changed (see `.docs/wiki/Home.md`).

## The sign-and-push flow for a release

The owner holds the signing keys; nothing is signed from this repository.

1. The last commit of the series is `chore(release): X.Y.Z, <summary>`: it bumps every version site together and writes the `CHANGELOG.md` section. `./formcraft version` must exit 0.
2. The pull request merges into `main` with a merge commit once `ci.yml` passes.
3. The owner runs `formai-build`, which creates or moves `compile_vX.Y.Z` to main's head. By hand, the same is:

```shell
git push origin main:refs/heads/compile_v0.21.1
```

4. formcompiler's watch sees the new branch, checks the ref, the commit on main, the version file and that `ci.yml` succeeded, builds each platform and the experimental Android extra, signs and notarises with the owner's secrets, and drafts the release `vX.Y.Z` on this repository with the files and their checksum list.
5. The owner installs from the draft, then publishes it. The publishing pipeline copies it to the download store and the catalogue, and FormPortal picks it up. The full flow is on the wiki's Releasing page.

For a first run, use a beta ref such as `compile_v0.9.0-beta.1` with matching version files, and read the artifact table before cutting the stable branch.

## One-time GitHub settings

- Protect `main`: require a pull request and the `ci.yml` checks, block force pushes and deletion.
- Protect `compile_v*`: block force pushes and deletion.
- Keep the repository public, or give formcompiler a token that can read it.
- Default branch `main`.
