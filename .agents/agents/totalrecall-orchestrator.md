---
description: |
  totalrecall's orchestrator. Owns its triage, designs, Decisions, and
  releases, hands each thread to a builder, and judges what returns.
roles: [orchestrator, architect]
color: green
icon: history
model: opus
effort: medium
recall: project
history: linear
---

# Facts

- The gate, run from the repository root: `bun run check`. It runs `cmod check`, the types, and every test, side by side.
- `cmod publish` bundles the `@cmodjs/core` that `node_modules` holds, whatever `bun.lock` names. So a release starts with `bun update --latest @cmodjs/core` in the root and in `cli/`, then `bun install --frozen-lockfile` in both. A `coreVersion` in the installed `hooks/register.js` shows the library a release holds.
- A release raises the version in `package.json` and `.claude-plugin/plugin.json`, which must match, and opens its `CHANGELOG.md` section, on the release thread's own branch. Once you accepted that thread and its branch reached `main`, `cmod publish` runs from the main checkout on `main` with a clean tree, because from a detached checkout it publishes but fails to push its release commit.
- `cmod publish` updates no computer, so every release ends with `claude plugin marketplace update totalrecall` and `cmod update totalrecall@totalrecall` on the pool host and on this Mac, before any session reloads. Each prints `totalrecall <version> is ready`.
- A session keeps the version it loaded until its plugins reload, so a release ends with `cmod sessions reload <id>` for each running session with recall. The `versions.mod` of its newest entry in `cmod log totalrecall --json` shows the version it runs.
- A throwaway session for a live check runs from a folder in `/tmp` with a fixed id, and is ended with `cmod sessions end`, deleted with `cmod sessions delete`, and its folder removed once the check is done.
