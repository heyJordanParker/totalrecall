# A tool an agent loaded once stays in the list of tools

## Problem

A turn that reads nothing from the cache writes its whole prompt again, about 120,000 tokens. From 19:22Z to 20:32Z on 23 December, 41 turns of sessions with recall did that, and the log of 0.12.14 names a reason for each:

| Reason | Turns | Tokens written |
| --- | --- | --- |
| the list of tools changed | 22 | 2,691,359 |
| the first turn after the program started | 9 | 947,612 |
| the third block of the system prompt changed | 5 | 602,749 |
| the first block of the instruction files changed | 3 | 307,832 |
| nothing before the view changed | 2 | 244,002 |

In 15 of the 22, the tool that came or went was one the agent, or another branch of it, had loaded before. Three things take a loaded tool away again:

- **A branch** starts without the tools its other branches loaded, so the list differs from branch to branch.
- **A `/compact`** drops the search that loaded the tool.
- **The next search** then puts it back, and the list changes a second time.

The cause is one function. `toolsWith` works out the list from the messages of the one request it holds, and keeps nothing.

## The totalrecall program, `cli/`

### Capabilities

none

### Precedent

UniiChat keeps every tool in the list of tools, on every request. This change comes closer to that.

### API changes

None.

### Depends on

oneclaude and Claude Code, as today.

## Overlaps

none

## UX changes

none

## Architecture

1. **One Precedent?** Yes, UniiChat, whose list of tools never changes.
2. **Does it still hold?** Yes.
3. **From first principles:** the list of tools comes first in a request, so it may only change when an agent gets a tool it never had.
4. **Does today's Architecture support it?** Yes. The program already keeps the rules and the lists that an agent's branches share, by the agent's main session.
5. **One simple call?** Yes. The caller of `toolsWith` stays as it is.

```diff title="cli/src/filter.ts"
-tools: toolsWith(request, state)
+tools: toolsWith(request, state, this.loadedBy(history, request, state))
```

- **What is kept:** each tool that any session of an agent loaded, with its whole definition, in the order of its first load. Claude Code leaves the definition of a tool that is not loaded out of a request, so the name alone is not enough.
- **Where:** in a file `<main session>.tools`, beside the `.keys` and `.logged` files in `Sessions`. A restart of the program reads it back.
- **Who gets it:** every turn of the main session and of its branches. A kept tool goes behind the tools that Claude Code shows from the start.
- **A definition that changed** replaces the kept one after five turns in a row with the new one, through `held` and `LIST_MOVES_AFTER`, as the shared lists do. So two branches with two versions do not take turns.
- **A tool that Claude Code took away in this session** is withheld from this session's requests, as today. The kept file still holds it.
- **A tool the session never loaded itself still runs.** I checked it with Claude Code against a server of my own: the reply called `CronList`, which that session never loaded, and Claude Code ran it.

**The log names the line that changed.** Five turns missed because the third block of the system prompt changed, and three because an instruction file did. The log prints how that block opens, which is the same before and after. `changedPiece` in `cli/src/diagnostics.ts` prints the first line that differs instead, cut at 60 characters. The fix for those eight turns is designed from that line.

**What it costs:** a kept tool stays in each request of the agent and is read from the cache. The largest set that one agent loaded was about 8,000 tokens.

**What stays:** the first load of a tool still changes the list once. That was 7 of the 22 turns.

**Undo:** revert the commit and release. The `.tools` files are then read by nothing.

## Verification

`bun run check`, with these new tests. Each fails on today's `main`.

In `cli/tests/filter.test.ts`:
- An agent loads a tool, and after a `/compact` its next turn has the same list of tools.
- A branch loads a tool. The next turn of the main session, and of another branch, has it too, with its definition.
- The program restarts, and the next turn has the same list.
- Two branches with two definitions of one tool send the same list.

In `cli/tests/diagnostics.test.ts`:
- A system block whose tenth line changed is named by that line.

After the release, one hour of the program's log names no tool that the agent or one of its branches had loaded before.

## Done when

- The tests above pass.
- `cli/tests/cache.test.ts` still reads at least the share it reads today.

## Revisions

1. The first design.
