# Claude Code's early summary reads the chat from the cache

## Request

> 3. high cache hit rate (97% was our last I think)
> <cite>The maintainer</cite>

A summary that Claude Code writes in the background sends the chat's view, which the cache holds, in place of the whole conversation, which it does not.

## Related requests

> make sure totalrecall is FAST & reliable
> <cite>The maintainer</cite>

## Problem

The maintainer pays for a summary nobody reads, at the full price of a whole conversation. Claude Code writes the summary of a compaction in the background before the context is full. Its settings call this `precomputeCompactionEnabled`, and it is on by default. With recall on, the compaction then takes the chat's view, so the early summary is thrown away.

On 25 December, from 07:40Z to 22:00Z, 28 requests held a whole conversation: 15.6 million tokens, 0.43% of the input, and 11% of all the cache missed.

One case: a session sent 443,000 tokens at 16:06:58Z, and the cache held none of them. Its context closed at 16:10:41Z.

### Cause

1. The session worked on, and a second request with its whole conversation went out beside it, minutes before each compaction. The request records and the times the contexts closed show it.
2. The request is Claude Code's early summary. I ran Claude Code 2.1.358 against a stand-in API until its log said `precomputed compact: started`. The request has the session's id, its tools, no agent id, and one last message, the task to summarize.
3. The filter knows that task and lets the request through as it is, in `answer` in `cli/src/filter.ts`. The cache holds only what the filter wrote.

**Root cause:** the program passes a compaction request on whole. That was decided when such a request came only after the mod had failed to answer a compaction, so it was rare. `cli/CLAUDE.md` still says so.

**Also causes:** nothing else found, in the designs and on the Board.

**Proof:** I sent the `Filter` a turn, then the request Claude Code sends. Today it goes out whole. With the cause taken away, its system prompt, tools, and first message equal the turn's.

**Decided by:** totalrecall's orchestrator

## Why

The maintainer's Claude accounts last longer.

## Goal

"high cache hit rate"

## Current state

Each long session with recall sends its whole conversation once more before most compactions.

## Solution

The filter writes a summary request as one more step of the turn it comes beside: the turn's own start and view, the turn's messages, then the task. Its answer never enters the chat.

## User's perspective

- **What gets better:** an early summary costs about what one step of a turn costs.
- **What stays:** when the program does not answer at a compaction, Claude Code still has a summary to go on with. It now covers the whole history, as the view does. A session without recall changes in nothing.
- **What they give up:** nothing.

## UX

none

UX.md: none

## Architecture

```text
Filter.answer (cli/src/filter.ts)
├─ a turn's request       -> the turn's start, view, and messages; its answer enters the chat
└─ a compaction request
   ├─ before: logs what the chat missed, and goes out whole   <- removed
   └─ after:  the same path as a turn's request               <- new
      ├─ logs only a message the session's record lacks
      └─ its answer is not logged
```

1. **One Precedent?** Yes, UniiChat, where every request to the model starts with the view.
2. **Does it still hold?** Yes, and for one more request than before.
3. **From first principles:** a request of a recall session needs the view and the open turn. The view holds the rest.
4. **Does today's Architecture support it?** Yes. The path for a turn's request does it all, and the separate path goes.
5. **One simple call?** Yes. Callers of `Filter` see no change.

- **A summary request can come after the next turn has opened.** When the record holds each of its messages already, the record stays as it is. Today it is cut back to the request's messages, and the next step logs the person's message a second time.
- **A summary request can come beside a turn's first step.** Claude Code then puts its task behind the person's words in one message, and ends those words with a line break. The program takes that line break away before it compares the words with the record, or the chat logs them twice.
- **A session that still waits for its first summaries** sends its own conversation, in a summary request as in a turn.
- **A request with no tool Claude Code runs** goes on as it is, as today. The early summary has the session's tools.
- **`precomputeCompactionEnabled` stays on.** It is one setting for every session, so turning it off takes the early summary from sessions without recall.
- **What it costs:** nobody waits longer.
- **Decisions:** none added. It carries out [Decision 2](../../architecture/decisions/0002-a-turn-reads-from-the-cache.md).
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

UniiChat, as in [Precedent.md](../../../cli/Precedent.md), with no new deviation.

The fact in `cli/CLAUDE.md` changes:

```diff title="cli/CLAUDE.md"
-- A compaction request that reaches the filter, when the mod's hook failed, is logged and
-  passed unchanged.
+- A compaction request goes out as a step of the open turn, and its answer is never logged.
+  Claude Code sends one early, beside the conversation, and one when the mod's hook failed.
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

Decisions: [a turn reads as much from the cache as recall can reach](../../architecture/decisions/0002-a-turn-reads-from-the-cache.md).

Designs: [a session whose notes change reads its chat from the cache](../changed-notes-follow-the-chat/design.md) keeps the text before the view the same, which this request then reads.

Other projects: none

## Overlaps

none

## Verification

In `cli/tests/filter.test.ts`:

- A summary request after a turn's answer has the turn's system prompt, tools, and first message, then the task. The next turn holds nothing of it. On `main` the whole conversation goes out.
- A summary request that comes after the next turn opened leaves each message logged once. On `main` the person's message is logged twice.
- The test that a compaction passes unchanged gets the new expectation for its request. What it says of the log stays.

## Done when

- `bun run check` passes, and the first two tests fail on today's `main`.
- After the release, over one working day, no request of a session with recall holds its whole conversation while the program answers, unless the session waits for its first summaries.

## Revisions

1. The first design.
2. The build found the line break before the task.
