# A turn reads the chat's view also when the answer before it was lost

## Request

> make sure totalrecall is FAST & reliable
> <cite>The maintainer</cite>

## Related requests

> also why is a uniichat context growing to such absurd side? don't we refresh the context to a fixed size every turn?
> <cite>The maintainer</cite>

## Problem

An agent with recall gets its next message, and Claude reads its whole conversation instead of the chat's view. From 25 to 27 December this happened to three sessions that had recall for days: the constructor's with 80,883 tokens, cmod's with 436,901, and PHP#'s with 656,776. The cache held almost nothing of them, so the answer comes late and costs the full price.

## Why

Each release restarts the program, and then every agent that is answering loses the view for a turn.

## Goal

none

## Current state

One missing answer sends a whole conversation.

## Root cause

1. In all three, the program had not logged Claude's last answer when the next message came. The history shows that answer logged together with the next message, 17 seconds to 2 minutes after the step before it.
2. The program had restarted between the two in cmod's and in the constructor's session, so the answer reached nobody. In PHP#'s there was no restart, and the next message came one second after the answer.
3. The program logs what a request holds and the log lacks. It takes any such message for the history of a session that just turned recall on, and passes each turn whole until that history is summarized.

**Root cause:** the program tells a session that joins by a message it has not logged. The first version decided that, when each answer reached the log before the next request.

**Also causes:** nothing else found, in the designs and on the Board. A fourth turn went out whole after a compaction, because its summary was logged as the person's words. That is a fault of its own.

**Proof:** in a copy of the program, a turn, a lost answer, and the next message. The next request goes out whole. With the cause taken away it holds the chat's view.

**Decided by:** the totalrecall orchestrator

## Solution

A session joins when the chat lacks a whole turn of it, from the message that opened the turn. A turn the program saw begin is never a reason to pass the next one whole. Its missing answer and steps are logged, and stand in the view as any message without a summary does: its first 512 bytes, with a mark that `zoom` reads it.

## Ways

| What has to be true | A session joins by a whole turn the chat lacks | A session joins only at its first request | A request waits for the answer before it |
| --- | --- | --- | --- |
| The turn after a lost answer reads the view | yes | yes | no |
| The turn after a late answer reads the view | yes | yes | yes |
| Recall turned on again after turns without it reads its own conversation first | yes | no | yes |
| No turn waits | yes | yes | no |

- **Only at its first request:** the turns without recall would stand in the view as 512 bytes each. Today the session reads them whole.
- **A request waits:** an answer that a restart cut off never comes.

## User's perspective

- The turn after a restart is as fast as every other.
- A session that turns recall on, or on again after turns without it, still reads its own conversation until the summaries are there.

## UX

No `UX.md` changes.

## Architecture

```diff title="cli/src/filter.ts, ingest"
  a turn begins, and the log lacks messages before it
  ├── they are logged, as today
- └── the turn passes whole until they are summarized
+ └── only when one of them opened a turn: the turn passes whole until they are summarized
```

1. **One Precedent?** UniiChat, whose turns always start from the view.
2. **Does it still hold?** Yes, and in more cases than before.
3. **From first principles:** a session needs its own conversation only when the chat never had it. An answer the program missed is one message, and an answer that came in time is shown the same way.
4. **Does today's Architecture support it?** Yes. `opensTurn` says where a turn opens, and `.logged` holds what was logged.
5. **One call per action?** No call changes.

No file moves, and no Decision is added. The fact in `cli/CLAUDE.md` about a turn that logged its history says "a turn of its history".

## The program, `cli/`

### Capabilities

None change:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.
- A person or an agent can bring in what is new since the last import.

### Precedent

UniiChat, as today.

### API

None change:

- `totalrecall import [--since <day>] [--tools] [--yes] [<export>…]`: brings past chats in.
- `totalrecall import --help`: prints the flags.
- `totalrecall serve`: keeps the chat, for cmod to run.
- `totalrecall/Filter`: writes each recall turn's request, for oneclaude.
- `totalrecall/Threads`: decides who writes in a thread, and which branch gets a mail.

### Depends on

cmod and the mod, as today.

## Related work

Decisions: [A turn reads from the cache](../../architecture/decisions/0002-a-turn-reads-from-the-cache.md).

Designs: none that this changes.

Other projects: none.

## Overlaps

none

## Verification

In `cli/tests/filter.test.ts`, the first two red today:

- A turn whose answer never reached the program is followed by one that reads the view, with the answer logged once.
- A turn whose tool steps and answer never reached it is followed by one that reads the view.
- A session that ran a whole turn without recall passes the next one whole, as today.

## Done when

- `bun run check` passes with these tests.
- After the release's own restart, the program's log names no session with recall that "went through whole", apart from one that just turned it on.

## Revisions

- 1: the first design.
