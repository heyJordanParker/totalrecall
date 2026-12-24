# An agent reads its chat from the cache after a busy stretch, and the log says why a turn wrote it again

## Request

> 3. high cache hit rate (97% was our last I think)
> <cite>The maintainer</cite>

The larger blocks end the largest loss in the view that is no fold. The log gives every other loss its cause.

## Related requests

The Decision [A turn reads as much from the cache as recall can reach](../../architecture/decisions/0002-a-turn-reads-from-the-cache.md): "a turn that reads less than its unchanged start is a bug."

## Problem

A person pays for each token a turn writes to the cache. The view of the chat is up to 128,000 bytes of each turn. On 24 December, between 05:30 and 21:42 UTC, 231 turns read their instructions from the cache and wrote the whole view again, 16.9 million tokens. The program's log names none of them.

I replayed each chat's view at the time of each real turn, with the program's own `view.ts`. Over 760 turns the replay writes 35.6 million bytes of view and finds 335 turns that read none of it:

| Cause | Turns that read no view | What to do |
| --- | --- | --- |
| The view folded, or no turn ran on that account and model in the hour before | 286 | None. The fold is UniiChat's, and it stays |
| More than 80 new lines came since the last turn | 49 | This design |

The real requests fit it. Of 52 turns after a stretch like that, 38 read only their instructions or nothing. Of 372 turns whose mark moved less, 82 did, and nothing names their cause.

One case: an agent ran at 06:22 with 160 settled lines, and again at 06:27 with 260. Nothing in the first 160 lines had changed. It read 67,607 tokens, which is its instructions, and wrote the other 69,000.

### Cause

Anthropic looks for an earlier cache entry at a mark and at the 19 blocks before it. The view has a block for each 4 lines. After 80 new lines the last turn's mark is 20 blocks back, so it is not found.

With it taken away: the same replay without the limit leaves 286 turns that read no view.

With it back: 335.

## Why

The person's Claude accounts last longer, and an agent's first answer after a busy stretch starts sooner.

## Goal

none

## Current state

The person's agent answers one post, its other branches log 80 lines, and its next turn writes the whole chat again. The log says nothing.

## Solution

A turn's view gets a block for each 8 lines, so a turn finds the last mark after up to 159 new lines. Each turn that writes the view again gets a line in the program's log, with its tokens and its cause.

## User's perspective

- **What gets better:** 47 of the 49 turns read the chat from the cache.
- **What stays:** every line of the view, its fold, and the summaries' own requests.
- **What they give up:** up to 7 settled lines stand behind the mark, where up to 3 did. The replay counts that: 32.5 million bytes written against 35.6 million, 9% less.

This is about 0.04% of all input tokens, so it does not reach 97% by itself. Folds are the larger part, and the log will show what the 82 unexplained turns are.

## UX

An agent answers a post. Its branches then write 100 lines. Its next turn reads the chat up to the last mark from the cache, and writes only the new lines.

UX.md: none

## Architecture

```text
Filter (cli/src/filter.ts)
├─ chatBlocks(lines, 8) (cli/src/render.ts)      <- changed: takes the lines a block holds, was always 4
├─ Diagnostics (cli/src/diagnostics.ts)
│  ├─ keeps of the last turn: settings, tools, system prompt, start
│  ├─ keeps of the last turn: a name and a hash for each line of the view, and its mark   <- new
│  └─ a turn that read its start but under half of its marked view gets a line            <- new
Compactor (cli/src/compactor.ts)
└─ chatBlocks(lines, 4)                          <- same blocks as today
```

1. **One Precedent?** Yes, UniiChat, with one number changed for turns.
2. **Does it still hold?** Yes. UniiChat has one user, so 80 lines rarely come between two turns. Here branches write to one chat at once.
3. **From first principles:** a turn reads the view when its last mark is within 20 blocks. So a block has to hold a twentieth of what is logged between two turns. Fewer lines miss the mark, and more lines stay behind it.
4. **Does today's Architecture support it?** Yes. `chatBlocks` alone cuts the blocks and chooses the mark.
5. **One simple call?** Yes. No User's call changes.

The replay chose 8:

| Lines in a block | Turns that read no view | Bytes of view written |
| --- | --- | --- |
| 4, today | 335 | 35.6 million |
| **8** | **288** | **32.5 million** |
| 12 | 286 | 32.7 million |
| 16 | 286 | 33.0 million |
| 20 | 286 | 33.4 million |

**Summaries keep 4 lines.** Their requests move the mark by a few lines each time. With 8 lines, both import tests fall under their 95%.

**What the log says** when nothing before the view changed, the first that holds:

1. The view folded: `the view folded at line 12288+32`, the first line that now covers other messages.
2. A line before the last mark has another text: `line 12288+32 of the view changed`.
3. The last mark is 20 blocks back or more: `the view's mark moved 23 blocks`.
4. Neither the start nor the view changed: `nothing up to the view's mark changed`. Then the account or the time explains it.

The line opens as today's do, with the tokens read, the total, and the minutes since the last turn. A turn that missed its start keeps the reason it gets today.

- **The data:** the kept record of the last turn, `<main session>.<model>.asked`, gains the lines' names and hashes, about 10 KB. A record without them compares as today.
- **What it costs:** at most 320 hashes of 512 bytes for each turn. No one waits on the log.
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

### Precedent

UniiChat, as in [Precedent.md](../../../cli/Precedent.md), with one deviation more:

```diff title="cli/Precedent.md"
+- Deviation: a turn's view has a block for each 8 lines, where UniiChat has 4 <- the cache finds the
+  last mark only within 20 blocks, and here branches log more than 80 lines between two turns.
```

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

- [The program says why a turn missed the cache](../why-a-turn-missed-the-cache/design.md) added the log line. It left the view out, "because the view moves by design". This adds it.
- [The cache mark sits after the last summarized line](../cache-mark-after-summaries/design.md) chose the block that holds the mark. That stays.

## Overlaps

none

## Plan

1. Write the tests below, and see them fail.
2. Give `chatBlocks` the lines a block holds: 8 for a turn, 4 for a summary.
3. Keep the view's lines in the record of the last turn, and write the new log lines.
4. Add the line to `cli/Precedent.md`.

## Verification

- `cli/tests/filter.test.ts`: a turn runs, 100 short messages are logged, and the next turn's mark stands less than 20 blocks after the block that held the last one, with every block up to that one unchanged. It fails on `main`.
- `cli/tests/diagnostics.test.ts`: one case for each of the four reasons, and none for a turn that read its marked view. A record saved without view lines names no view. They fail on `main`.
- `cd cli && bun test tests/cache.test.ts tests/cache-import.test.ts tests/cache-after-import.test.ts tests/cache-branch.test.ts` passes. I ran it with 8 and 4 lines: turns read 98.5% and an import's summaries 95.5%.
- Three tests in `filter.test.ts` name the 4-line block or its position. They follow the new size.

After the release, one hour of the program's log against oneclaude's request log: each turn that read its start and wrote the whole view has its line.

## Done when

- `bun run check` passes with these tests, and the new ones fail on today's `main`.

## Revisions

1. The first design.
