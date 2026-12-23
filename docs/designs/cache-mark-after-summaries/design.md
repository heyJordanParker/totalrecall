# The cache mark sits after the last summarized line

## Problem

A person with recall pays for every token a turn sends, and a token read from the cache costs a tenth of a new one. The view of the chat is up to 128,000 bytes at the start of every request. A turn that finds it in the cache reads it, and any other turn writes it again.

A request marks the point up to which the cache keeps it. The view's mark sits after its last whole block of 4 lines. Since 0.12.5 a turn no longer waits for summaries, so those last lines are often messages that have none yet, shown as their first 512 bytes. When a summary arrives, its line changes, and the text up to the mark is no longer the text the cache holds. The cache looks back only 20 blocks from a mark, so the next turn often finds nothing, although most of the view is the same.

Measured on the kept chats and the request log, from 2026-12-23T01:10Z to 2026-12-23T03:01Z. The replay builds each view with the program's own code, at the time of each real turn, and marks it both ways. A view counts as cached only when an earlier turn sent it with the same instructions, the same loaded tools, the same Claude Code version, and on the same Anthropic account, as the real cache does.

| Agent | Turns | Turns that read some of the view, today → moved | Share of the view read, today → moved |
| --- | --- | --- | --- |
| The one with the second most branches | 58 | 23 → 30 | 36% → 46% |
| The one with the most branches | 145 | 28 → 40 | 19% → 23% |
| Two agents with one session | 7 and 6 | 5 → 6, and 1 → 2 | 69% → 79%, and 15% → 35% |
| Seven more agents with one session | 69 | the same | the same |

- The real requests read some of the view in 23 of the 58 turns and 31 of the 145, so the replay's totals fit the real ones. Single turns fit less well: it agrees on 40 of the 58 and 116 of the 145.
- No agent reads less with the mark moved.

### What this does not change

- **97% is out of reach.** In 2,772 requests of turns from 2026-12-23T01:10Z to 2026-12-23T02:45Z, 92.8% came from the cache. 3.7% was text the model had never seen, such as a tool's result, so 96.3% is the most a turn can reach.
- **For an agent with branches, most of the rest is that its branches start differently.** The instructions come before the view, so a branch reads another branch's view only when everything before it is the same. Each row removes one more difference in the replay, with the mark moved:

  | Share of the view read | Second most branches | Most branches |
  | --- | --- | --- |
  | The mark moved, as this design does | 46% | 23% |
  | and every branch starts with the same instructions | 65% | 44% |
  | and the same loaded tools | 81% | 52% |
  | and the same Claude Code version | 84% | 52% |
  | and one Anthropic account | 84% | 65% |

  - **Instructions.** A branch keeps the ones from its own start, and they change through the day. 45 branches of one agent held 14 different starts, and 21 of the other held 4. The CLAUDE.md files, the hooks' text, and the list of recent commits changed together, so sharing only one of them gains nothing.
  - **Loaded tools.** A tool that a branch found by search joins the tool list, which comes before everything else.
  - **Version.** Each main session still runs Claude Code 2.1.355, and its branches run 2.1.356 or later.
  - **Account.** One agent's requests went to four accounts, and each account has its own cache.
  - Not traced: some turns start 40 tokens shorter than others with the same instructions and version.

  th_4ozkn2ym2wru holds this loss and its goal. This design does not solve it.
- **For every agent, the last part is the fold.** When the chat passes 128,000 bytes, its older half is joined into fewer lines, and the view starts anew. That is UniiChat's design, and it stays. For the two agents with branches it is at most the last 16% and 35% of the view. For an agent with one session it is the main cause.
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
- In the kept chats replayed, with each branch's real start and account, the agent with the most branches reads at least 23% of the view and the one with the second most at least 46%, against 19% and 36% without the change. No agent reads less.

## Revisions

- 1: the first.
- 2: names why branches do not share views, measured with each branch's real instructions, tools, version, and account. Done when holds numbers. The mark is unchanged.
