# A session whose notes change reads its chat from the cache

## Request

> 3. high cache hit rate (97% was our last I think)
> <cite>The maintainer</cite>

A turn whose session got another git status writes that status, and reads the chat from the cache.

## Related requests

> make sure totalrecall is FAST & reliable
> <cite>The maintainer</cite>

## Problem

The maintainer pays again for a chat the cache still holds. A session's own notes are the git status, the text of the hooks, the date, and each mod's note. In a session without branches they stand before the chat. When one line of them changes, the whole view of the chat behind them is written again.

On 25 December, from 07:40Z to 22:00Z, the program's log names the git status for 54 such turns of 11 sessions. They wrote 3.6 million tokens, 0.10% of the input. It is the largest known cause after the fold of the view.

One case: a session got one new line in its git status, `?? docs/designs/accounts/`. Its next turn read 70,102 of 143,275 tokens and wrote the other 73,000.

### Cause

The text before the chat is one record the program keeps, and a turn sends what differs after the chat. Files, lists, tools, and an agent's system prompt are in that record. The notes of a session without branches are not. `arranged` in `cli/src/instructions.ts` takes them from each request.

I sent the program's `Filter` a session whose git status changed at a `/compact`:

- **With the cause taken away,** so that the record holds the notes: the text before the chat stayed the same, and the new status followed the chat. The cache tests read 98.3% and 98.4% of a turn's input.
- **With it back:** the new status stood before the chat, and nothing followed it.

## Why

The maintainer's Claude accounts last longer, and an agent's answer starts sooner.

## Goal

"high cache hit rate"

## Current state

An agent compacts after somebody added a file. Its next turn writes its whole view.

## Solution

The notes of a session without branches join the record. A turn sends the record's notes as they are, and after the chat it says which of them no longer hold and gives the new ones. The record takes in the new notes by the rule it has for everything else: once the differences have cost as much as writing the prompt again, or an hour after the last turn.

## User's perspective

- **What gets better:** a changed git status costs its own text, in place of the whole view.
- **What stays:** Claude reads every note its session has.
- **What they give up:** nothing.

## UX

none

UX.md: none

## Architecture

```text
Filter (cli/src/filter.ts)
├─ the record (cli/src/start.ts), saved as <main session>.<model>.shared
│  ├─ tools, system prompt, instruction files, lists
│  └─ the notes of a session without branches   <- new
├─ before the chat: the record's files, lists, and notes   <- the notes came from the request
└─ after the chat, when a note differs   <- new
   ├─ one line for each note of the record that this session no longer has
   └─ each note the record lacks, whole
```

```text title="After the chat"
These notes before the chat no longer hold, and what replaces them follows:
- # gitStatus
```

The line names a note by its first line. With nothing to replace them, the words end at "no longer hold".

1. **One Precedent?** Yes, UniiChat, whose text before the view never changes.
2. **Does it still hold?** Yes. The notes were the last part of that text the record did not keep.
3. **From first principles:** the text before the chat is one fact, stored once. What a session holds differently is worked out from its request.
4. **Does today's Architecture support it?** Yes. The record, its rule for a move, and its file exist.
5. **One simple call?** Yes. Callers of `Filter` see no change.

- **The notes do not all move behind the chat,** as they do in an agent with branches. Every turn would write them again. An earlier trial of that read 91.1% where the notes before the chat read 98.7%.
- **A message is never a note.** One the chat has not logged follows the chat in the turn it opens, as today.
- **An agent with branches** sends what it sends today, and its record holds no notes.
- **A turn keeps its notes to its end,** as it keeps the record's text, also through a restart.
- **The saved turn has a field named `notes` already,** for the lines about its branches. The record's field needs another name, or a restart loses those lines.
- **The data:** the `.shared` file gains the notes. One saved before takes them from the session's next turn.
- **What it costs:** a turn sends its differing notes again until the record takes them in. Nobody waits longer.
- **Decisions:** none added. It carries out [Decision 2](../../architecture/decisions/0002-a-turn-reads-from-the-cache.md).
- **Undo:** revert the commit and release. The field in the `.shared` files is then read by nothing.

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

UniiChat, as in [Precedent.md](../../../cli/Precedent.md). The deviation on the kept text gains the notes:

```diff title="cli/Precedent.md"
-- Deviation: the tools, the instruction files, and the lists before the view are one
-  text the program keeps for an agent, also through a /compact, and an agent's branches share one
-  system prompt on each model.
+- Deviation: the tools, the instruction files, the lists, and the notes of a session without
+  branches before the view are one text the program keeps for an agent, also through a /compact,
+  and an agent's branches share one system prompt on each model.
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

Designs:

- [A session without branches keeps its start through a /compact](../start-stays-after-compact/design.md) put the files and lists of these sessions into the record, and left the notes out.
- [An agent whose tools change reads its prompt from the cache](../tools-follow-the-chat/design.md) put the tools into it.

Other projects: none

## Overlaps

none

## Verification

In `cli/tests/filter.test.ts`, for a session without branches:

- A git status that differs after a `/compact` leaves the text before the chat as it was. The line that ends the old status and the new status follow the chat. On `main` the new status stands before the chat.
- A note that is gone after a `/compact` stays before the chat, and one line after it says that it no longer holds.
- Once the differences have cost as much as the prompt, the new notes stand before the chat and nothing about them follows it.
- Two tests expect that a note missing after a `/compact` leaves the text before the chat: the one that a message ends, and the one where a list differs. They get the new expectation.

In `cli/tests/restart.test.ts`: a turn that a restart interrupts goes on with the notes it began with.

The cache tests read no less than on `main`.

## Done when

- `bun run check` passes, and the first new test fails on today's `main`.
- After the release, the log of one working day names a changed git status for no turn whose view stayed the same, unless the last turn was over an hour ago or the record moved.

## Revisions

1. The first design.
