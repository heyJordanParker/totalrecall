# An agent is told which tools it can load, whichever words Claude Code opens the list with

## Request

No request of the Architect asks for this. It brings back what [An agent keeps the lists of its Skills, agents, and tools](../lists-stay/design.md) gave every agent.

## Related requests

none

## Problem

An agent with recall has `ToolSearch`, and some of its turns do not name the tools it can load with it. The agent guesses their names, or goes without them.

The program's log on the pool host names this list as missing 10 times from 2026-12-24 to 2026-12-25, in 4 sessions.

### Cause

Claude Code 2.1.358 opens the list in two ways:

- `The following deferred tools are now available via ToolSearch.` at a start and after most compactions.
- `The following deferred tools are available via ToolSearch.` after a compaction whose summary Claude Code wrote itself, in a session that had loaded a tool.

`TOOLS.opens` in `cli/src/lists.ts` knows the first only. A list with the second one is taken for no list. When it stands after the start, the program drops it with the turns before.

Seven kept requests with the second wording went through the program. For three of them the notice was moved to a later place by hand:

- With the cause taken away, so that `opens` knows both wordings: all 7 turns hold the list, and none is told that it is missing.
- With it back: all 7 are told that it is missing, and 3 hold no list.

## Why

An agent finds the tool a task needs at its first try.

## Goal

none

## Current state

After such a compaction the agent reads `This turn has no list of tools to load`, in every turn until the next compaction or start.

## Solution

The program knows both wordings as the same list, and treats the list as it treats the first wording today.

## User's perspective

- **What gets better:** the agent reads the names of all tools it can load.
- **What stays:** the lists stand before the chat, in the part the cache holds.
- **What they give up:** nothing.

## UX

none

UX.md: none

## Architecture

```diff lang="ts" title="cli/src/lists.ts"
-const TOOLS: List = { …, opens: /^The following deferred tools are now available/, … }
+const TOOLS: List = { …, opens: /^The following deferred tools are (?:now )?available/, … }
```

1. **One Precedent?** Yes, UniiChat. The list is part of the one text before its view.
2. **Does it still hold?** Yes.
3. **From first principles:** a turn needs the list as Claude Code sent it. The request holds it, so nothing more is stored.
4. **Does today's Architecture support it?** Yes. `LISTS` holds the first words of each list in one place.
5. **One simple call?** No call changes.

- **`no longer available` stays a change of the list.** The new pattern does not match it.
- **A branch whose list has the other wording** reads the list's first line once more behind the chat, about 260 characters a turn. The list before the chat stays as it is, so the turn reads it from the cache.
- **What it costs:** nothing anyone waits on.
- **Decisions:** none added.
- **Undo:** revert the commit and release.

## The totalrecall program, `cli/`

### Capabilities

No line changes:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can bring in what is new since the last import.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.

### Precedent

UniiChat, as in [Precedent.md](../../../cli/Precedent.md). No line changes.

### API

No call changes:

- `totalrecall import [--since <day>] [--tools] [--yes] [<export>…]`: brings past chats in.
- `totalrecall import --help`: prints the flags.
- `totalrecall serve`: keeps the chat, for cmod to run.
- `totalrecall/Filter`: writes each recall turn's request, for oneclaude.

### Depends on

- cmod, as today.
- The mod, as today.

## Related work

- [An agent keeps the lists of its Skills, agents, and tools](../lists-stay/design.md) added the lists and the line that names a missing one.

## Overlaps

none

## Plan

1. Write the test below and see it fail.
2. Change `opens` of `TOOLS`.

## Verification

In `cli/tests/filter.test.ts`, one test with the notice of the kept request, shortened. It holds the notice on the loaded `TaskStop`, then the list that opens with `are available`, sent after a turn that ran a tool:

- The next turn holds the list before the view.
- It is not told that the list is missing, and the log names none.

## Done when

- `bun run check` passes with this test, and the test fails on today's `main`.
- After the release, the next turn of a real session whose turns lacked the list holds it.

## Revisions

1. The first design.
