# WHY

totalrecall makes every Claude Code session the person turns it on in share one chat that never ends, as Victor Taelin's UniiChat design (gist 91837951a5ce5b38f341ec1ba1df6449) describes it: every message is logged forever, a cheap model folds the log into a binary tree of 512-byte summary lines, and each turn reads a 64-128 KB view of those lines instead of the old turns. The design is the spec, so a change that departs from it needs the maintainer's approval.

# Facts

- `node_modules/@cmodjs/core/docs/` holds the docs of the installed `@cmodjs/core`. Read the part's doc, from `index.md`, before cmod work.
- `bun run check` is every check, before each push. `tsc` reads `.claude-plugin/types/`, which `cmod check` writes.
- The design follows UniiChat's code (https://github.com/VictorTaelin/uniichat) wherever Claude Code allows: `Memory.ts` (the tree, the views, the compactor's order), `Import.ts`, and `prompt.txt`.
- `src/` is the mod, and `cli/` is the `totalrecall` program, built with `bun build --compile`. cmod runs `totalrecall serve` as an `isService` program on every machine, and one of them holds the chat, in its `CMOD_DATA`.
- `cmod try . --home ~` runs a throwaway session of this checkout on the live oneclaude. `cmod link` loads it in every new session.
- A turn that says it has no list of Skills, agents, or tools means Claude Code changed the words the program finds that list by. File it at triage.
- `main` is the development branch. `release` is the production branch, and only `cmod publish` writes it.

# Validation round

Every session of the Architect runs totalrecall, so a broken release stops all of his work at once. A release goes out only once both commands pass on the main checkout at the release commit:

- `bun run check` exits 0.
- `mkdir -p /tmp/<release thread id> && cd /tmp/<release thread id> && cmod try /Users/jordan/Developer/totalrecall -- -p "Run echo one, then echo two, then echo three, as three separate Bash calls, and reply with the three words joined by commas."` prints the three words, then `Removed what cmod set up for totalrecall`.
