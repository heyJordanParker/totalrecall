# An agent's sessions start with the recall its file names

Version: 0.10.0.

## Problem

On cmod 32, a session cmod starts or resumes has no recall when only its agent's file sets it. The same agent started by hand with `claude --agent` has it.

The cause: cmod 32 passes Claude Code its own definition of the agent, so Claude Code names no file for it. totalrecall is built on `@cmodjs/core` 27, which finds an agent's settings through the file Claude Code names. Core 32 hands a mod each agent's settings itself, as top-level keys the mod declares.

Source: probe sessions of one agent file on cmod 32.0.0 with totalrecall 0.9.3. Started by hand, the footer shows `recall local`. Started by cmod, it shows no recall.

## Modules

- The mod, `src/`: no change to `Module.md`.
  - Capabilities: "A person can set the recall an agent's sessions start with in that agent's file." Works again.
  - Depends on: cmod 32.0.0 or later, for agent settings.
- The program, `cli/`: no change. It moves to the same `@cmodjs/core`, as both share `src/protocol.ts`.

Overlaps: none. cmod owns reading agent files, and totalrecall owns what its keys mean.

## Capability changes

none

## UX changes

```diff title="src/UX.md"
 ## Set the agent's recall
-Sees: the front matter keys `memory` (...), `history` (...), and `team`, under `metadata`, then `totalrecall`
+Sees: the top-level front matter keys `recall` (...), `history` (...), and `team`
```

```diff title="an agent file"
-metadata:
-  totalrecall:
-    memory: project
-    history: linear
+recall: project
+history: linear
```

The key is `recall`, not `memory`: Claude Code reads a top-level `memory` in an agent file as its own agent memory, so the agent would get two.

## Precedent

UniiChat, as `src/Precedent.md` says, has no agents. The keys follow cmod's agent settings, which is the platform's one way for a mod to read an agent file. No new deviation.

## Architecture

```diff title="package.json"
+"agentSettings": {
+  "recall": { "type": "string", "enum": ["global", "user", "project", "local", "off"] },
+  "team": { "type": "string" },
+  "history": { "type": "string", "enum": ["linear", "branched"] }
+}
```

- `src/protocol.ts` types the three keys in `AgentSettings`.
- `src/mod.tsx` reads one agent with `agents.get(name, project)` in place of searching `agents.list()`, so an agent two projects both name reads its own project's file. A branch starts with `sessions.start({ agent })`, which replaces `agentType`.
- `src/mod.tsx` passes the fold's system to `model.complete` with no cast, as core 32 types it as Claude Code takes it. `src/CLAUDE.md` drops its line on the cast.
- `.claude-plugin/plugin.json` asks for cmod 32.0.0 or later.
- A session's own `totalrecall` entry keeps its shape, so a session set with `/totalrecall` keeps its recall.
- The mod reads no old form, so each agent file moves in two steps:
  1. Before the release, the file's owner adds the new keys beside the old block. 0.9.3 ignores them, so nothing changes yet. A template that writes agent files moves too.
  2. Once the agent's sessions run 0.10.0, the owner deletes the old block.
- The release waits for step 1. The Board thread's scan reads two places, on every computer that runs totalrecall:
  1. each project's agent files on its development branch on origin
  2. the agent file in the checkout each running session of that agent uses

  It prints every file that names its recall, and counts those with only the old block. `cmod publish` runs only when it counts 0. Whether a session shows recall today decides nothing, as cmod 32 hides what the file sets. A checkout no session of the agent uses gets the keys with its next pull.
- For everyone else, the 0.10.0 changelog opens with the change to make, and the Updated toast shows it.

## Verification

- `cmod check`: 13 checks pass, compiled against Claude Code's types, on core 32.
- `bun test` in `cli/`: 120 tests pass on core 32.
- A session cmod starts on an agent file with `recall: local` and `history: branched`: the footer shows `recall local branched`.
- Mail to that session: a branch of the same agent answers it from the session's history.
- An agent file with both forms: the footer shows the recall on 0.9.3 started by hand, and on this version started by cmod.

Undo: publish 0.9.3's code as 0.10.1. Every file still holds the old block then, so nothing else changes back.

## Done when

- Before the release, the scan counts 0 files with only the old block.
- After the release, a session cmod starts as each moved agent shows in its footer the recall its file names.
- The agent has no agent memory of Claude Code's own: no `.claude/agent-memory` folder appears.
- `grep -c "as never" src/mod.tsx` prints 0.
