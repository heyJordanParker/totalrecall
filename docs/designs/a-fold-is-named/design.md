# The program's log names a fold as the cause of a turn that reads less

## Request

None. It keeps to the decision [A turn reads as much from the cache as recall can reach](../../architecture/decisions/0002-a-turn-reads-from-the-cache.md), whose log line has to name what a turn lost.

## Related requests

none

## Problem

The program's log says `nothing before the view changed` for a turn whose view folded. A person who looks for wasted tokens then searches for a cause that does not exist.

It happened 5 times in one session on 2026-12-25, for 459,000 tokens.

### Cause

1. Each of the 5 turns read exactly 24,688 tokens, and was 17,000 to 23,000 tokens smaller than the turn before. The view shrinks only when it folds. The turns before and after each one read 64,000 to 89,000.
2. `Diagnostics.missed` in `cli/src/diagnostics.ts` picks between two reasons by the share a turn read. Under `startShare` it takes `asked.reason`, which looks only at what stands before the view. `startShare` is counted in characters and the read in tokens, so a turn that read its whole start can fall just under it.
3. When nothing before the view changed, `asked` writes `UNCHANGED` as that reason, although it has just compared the views too.

**Root cause:** the program decides by an estimated size which comparison to report, and drops what the other one found.

## Why

Whoever counts what the cache missed gets each fold under its own name.

## Goal

A high share of each turn read from the cache.

## Current state

`nothing before the view changed` stands for a fold, for a turn on another account, and for a cache that ended.

## Solution

When nothing before the view changed and the view did, the line gives both facts: `nothing before the view changed, and the view folded at line 10752+256`. A turn that read nothing at all, such as one whose cache ended, keeps the first fact, which a fold alone would hide.

## User's perspective

- **What gets better:** the line of such a turn names the fold too.
- **What stays:** every other line of the log, and every request.
- **What they give up:** nothing.

## UX

none

UX.md: none

## Architecture

```diff lang="ts" title="cli/src/diagnostics.ts, in Diagnostics.asked"
     return {
       ...known,
-      reason: changedBilling(last.parts, parts) ?? UNCHANGED,
+      reason: changedBilling(last.parts, parts) ?? (isViewSame ? UNCHANGED : `${UNCHANGED}, and ${viewReason}`),
-      viewReason: last.parts.view === undefined || parts.view === undefined ? UNCHANGED : changedView(last.parts.view, parts.view),
+      viewReason,
     }
```

`viewReason` is what the comparison of the views gives today. `isViewSame` holds when that comparison found no change, or when one of the two turns had no view.

1. **One Precedent?** Yes, UniiChat. The log is not part of what it sends.
2. **Does it still hold?** Yes.
3. **From first principles:** both comparisons are already made, so the line only has to give the one that found something.
4. **Does today's Architecture support it?** Yes.
5. **One simple call?** No call changes.

- **A turn on another account keeps the line `nothing up to the view's mark changed`.** That is true, as each account has its own cache and the program does not see which one answered.
- **What it costs:** nothing anyone waits on.
- **Decisions:** none added.
- **Undo:** revert the commit and release.

## The totalrecall program, `cli/`

### Capabilities

No line changes:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.
- A person or an agent can bring in what is new since the last import.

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

none

## Overlaps

none

## Verification

In `cli/tests/diagnostics.test.ts`, one test with two turns that read less than their start's share, with nothing before the view changed:

- The view of the first one folded. Its line gives both facts.
- The view of the second one is the same. Its line stays `nothing before the view changed`.

## Done when

- `bun run check` passes with this test, and the test fails on today's `main`.

## Revisions

1. The first design.
