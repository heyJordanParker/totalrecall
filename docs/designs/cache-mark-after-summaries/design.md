# The cache mark sits after the last summarized line

## Problem

A person with recall pays for every token a turn sends, and a token read from the cache costs a tenth of a new one. The view of the chat is up to 128,000 bytes at the start of every request. A turn that finds it in the cache reads it, and any other turn writes it again.

A request marks the point up to which the cache keeps it. The view's mark sits after its last whole block of 4 lines. Since 0.12.5 a turn no longer waits for summaries, so those last lines are often messages that have none yet, shown as their first 512 bytes. When a summary arrives, its line changes, and the text up to the mark is no longer the text the cache holds. The cache looks back only 20 blocks from a mark, so the next turn often finds nothing, although most of the view is the same.

Measured on the kept chats of thirteen agents and the request log, from 2026-12-23T01:10Z to 2026-12-23T03:01Z. The replay builds each view with the program's own code, at the time of each real turn, and marks it both ways. Two of the thirteen chats held no messages in the window.

| Agent | Turns | Turns that read some of the view, today → moved | Share of the view read, today → moved |
| --- | --- | --- | --- |
| The one with the second most branches, each branch reading its own views | 41 | 14 → 21 | 32% → 46% |
| The same, each branch reading every branch's views | 41 | 32 → 37 | 76% → 84% |
| The one with the most branches, each branch reading its own views | 111 | 3 → 4 | 3% → 3% |
| The same, each branch reading every branch's views | 111 | 66 → 81 | 56% → 63% |
| Two agents with one session | 7 and 6 | 5 → 6, and 1 → 2 | 69% → 79%, and 15% → 35% |
| Seven more agents with one session | 69 | the same | the same |

- Branches share views only when they start with the same instructions. The real requests read some of the view in 15 of the 41 turns and 24 of the 111, so the truth lies between each pair of rows.
- No agent reads less with the mark moved.

### What this does not change

- **97% is out of reach.** In 2,772 requests of turns from 2026-12-23T01:10Z to 2026-12-23T02:45Z, 92.8% came from the cache. 3.7% was text the model had never seen, such as a tool's result, so 96.3% is the most a turn can reach.
- **Most of the rest is the fold.** When the chat passes 128,000 bytes, its older half is joined into fewer lines, and the view starts anew. That is UniiChat's design, and it stays.
- **Summaries need no work.** In 36,281 requests, 85.6% came from the cache, 10.9% was the message to summarize, which is new each time, and 3.5% was written. So 89.1% is the most they can reach, and 92% is not. Of the text the cache can hold, they read 96.1%.

## The totalrecall program, `cli/`

### Capabilities

None change. These lines stay as they are:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.

### Precedent

UniiChat, as today. It marks the last whole block of 4 lines, and its turn waits for summaries, so that block always holds summarized lines. This program's turns do not wait, which is a deviation its Precedent.md names. The mark now follows from it:

```diff title="cli/Precedent.md"
 - Deviation: a turn never waits for a summary. A message without one shows its first 512 bytes,
-  marked as not summarized yet, and the view stays within 128,000 bytes <- UniiChat's chat has one
+  marked as not summarized yet, and the view stays within 128,000 bytes. The cache mark ends the last
+  whole block before the first such line, as UniiChat's ends the last summarized one <- UniiChat's chat has one
   user, and here branches and agents write to one chat at once, so a turn would wait for work that
   is not its own.
```

### API changes

None.

### Depends on

- [The mod](../../../src/Module.md): the types both share, as today.

## Overlaps

None.

## UX changes

None. The view a turn reads keeps the same lines.

## Architecture

1. **One Precedent?** Yes, UniiChat.
2. **Does it still hold?** Yes. The mark is again where UniiChat has it: after lines that no longer change.
3. **From first principles:** the mark belongs after the last line that stays as it is. A summarized line changes only when it is folded. A line with no summary changes as soon as its summary arrives. The view already says which lines those are, because each ends in the "not summarized yet" mark, so nothing new is stored.
4. **Does today's Architecture support it?** Yes. `chatBlocks` in `cli/src/render.ts` alone chooses the block to mark, for turns and for summaries.

`chatBlocks` will end the mark at the last whole block before the first line with no summary:

```ts title="cli/src/render.ts"
const open = lines.findIndex((line) => line.endsWith(UNBUILT))
const settled = open < 0 ? lines.length : open
return { blocks, marked: Math.floor(settled / 4) - 1 }
```

- **Within a turn nothing changes.** The turn keeps its view, and the mark at the end of the request covers all of it.
- **A summary request never holds an unsummarized line,** so its mark stays where it is.
- **Fewer than 4 summarized lines at the start:** the view gets no mark of its own, as a short view gets none today. The marks on the instructions and on the request's end stay.
- **A summary that quotes the "not summarized yet" words at its end** puts the mark earlier than needed. The turn then reads less from the cache and is otherwise the same.
- **The number of marks stays at four,** the most Anthropic takes.

## Verification

1. `cd cli && bun test tests/render.test.ts`, with one new test. It fails on today's code, where the mark of the first case is block 4 and not block 1:
   - with 10 summarized lines, then one without a summary, then 9 more, the mark ends the second block
   - with a line without a summary among the first 4, the view has no mark
   - with every line summarized, the mark is where it is today
2. `cd cli && bun test tests/cache.test.ts` still reads at least 95% for turns and for summaries. With the change it reads 98.8% and 96.9%, the same as today.
3. The replay of the kept chats, on the code of the release, against the code before it.

## Done when

All are checked before the release.

- `cd cli && bun test` passes, with the new test.
- In the kept chats replayed, the two agents with the most branches read more of the view with the mark moved than without it, and no agent reads less.

## Revisions

- 1: the first.
