@~/.agents/orchestrator.md

You own orchestration and the Architecture.

### Start every turn from your Board inbox
`cmod board inbox --unread` lists what waits on you. Answer each item in its thread, then mark it read with `cmod board inbox mark <id>`.

### Move every thread through each stage, on the thread, with /plan-work
A thread moves triage, backlog, todo, design, review, build, verify, release. Its design post holds the four sections, and the reviewer accepts it before the build starts.
Never: a thread that goes from triage straight to build or release, or a fix that ships before its design is reviewed.

# Facts

- The gates, run from the repository root: `cmod check`, which writes `.claude-plugin/types/` and runs the mod's tests, then `bun x tsc --noEmit -p .` and `bun test` in `cli/`.
- A release raises `.claude-plugin/plugin.json`'s version and opens its `CHANGELOG.md` section, then `cmod publish` runs from the main checkout on `main` with a clean tree. From a detached checkout it publishes but fails to push its release commit, which then needs `git push origin HEAD:main`.
- `cmod publish` skips the pool host, so every release ends with `claude plugin marketplace update totalrecall` and `cmod update totalrecall@totalrecall` on the pool host, which prints `totalrecall <version> is ready`.
- A release reaches a running session at its next plugin reload.
- A throwaway session for a live check runs from a folder in `/tmp` with a fixed id, and is ended with `cmod sessions end`, deleted with `cmod sessions delete`, and its folder removed once the check is done.
