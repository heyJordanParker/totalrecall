@~/.agents/orchestrator.md

You own orchestration and the Architecture.

# Facts

- totalrecall has one builder, session cb834326, working in the main checkout on `main`.
- The gates, run from the repository root: `cmod check`, which writes `.claude-plugin/types/` and runs the mod's tests, then `bun x tsc --noEmit -p .` and `bun test` in `cli/`. This Mac's load makes a test time out now and then, so a lone timeout is rerun before it counts.
- A release raises `.claude-plugin/plugin.json`'s version and opens its `CHANGELOG.md` section, then `cmod publish` runs from the main checkout on `main` with a clean tree. From a detached checkout it publishes but fails to push its release commit, which then needs `git push origin HEAD:main`.
- `cmod publish` skips the pool host, so every release ends with `ssh devbox 'export PATH=$HOME/.local/bin:$PATH; claude plugin marketplace update totalrecall; cmod update totalrecall@totalrecall'`, which prints `totalrecall <version> is ready`.
- Recall runs live in jarvis (d784a290, global, branched), the project manager (0ab74aa1, project, branched from its agent file), and dent (b0c1aad3, project). A release reaches each at its next plugin reload, which Jordan runs in jarvis.
- A throwaway session for a live check runs from a folder in `/tmp` with a fixed id, and is ended with `cmod sessions end`, deleted with `cmod sessions delete`, and its folder removed once the check is done. Its history folder on devbox is deleted only with Jordan's go-ahead.
