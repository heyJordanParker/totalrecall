# A session without branches keeps its start through a /compact

## Problem

A person pays for every token a turn writes, all day, in every session with recall. A turn that finds little in the cache writes its prompt again. In the hour from 20:54Z to 21:54Z on 23 December, 26 turns did that and wrote 2,826,970 tokens. The program's log gives the reasons:

| Reason | Turns | Tokens written |
| --- | --- | --- |
| the first turn after the program started, so the log knows no reason | 14 | 1,591,265 |
| the start of a session without branches changed | 5 | 356,507 |
| the instruction files of an agent with branches changed, after two releases of cmod | 3 | 357,391 |
| the list of tools changed | 2 | 288,501 |
| the agent's own file changed | 1 | 127,378 |
| nothing before the chat changed | 1 | 105,928 |

This design takes away the second row, and makes the log give the reason for the first.

**The five turns** are pairs around a `/compact`, in the cmod, constructor, and cmod-web-ui sessions:

- **The first turn after it** opens with the message that started the turn, before the instruction files. So everything behind it is written again. The agent also reads its new message before the whole chat, and not as this turn's words.
- **A later turn** gets the list of tools. After a `/compact`, Claude Code sends its lists only behind the first reply, so the first turn has none before the chat and the next one has. The whole chat is written again.

### Cause

An agent with branches gets its start from what the program keeps: one text of the files and one of each list. `sharedBy` in `cli/src/filter.ts` gives a session without branches none of that. Its start is taken from the one request, in the order Claude Code sent it.

I ran one session through a `/compact` that a message ends, on the program's own `Filter`:

- **With the cause, as today:** the first turn after it sent the message, the files, and its notes, with no list. The second turn had the list before the chat as well. Both starts differ from the one before the `/compact`.
- **With it taken away:** all three turns sent the files, the same list, and the session's notes, in that order. Only the time in cmod's note differed after the `/compact`. The message followed the chat.

## The totalrecall program, `cli/`

### Capabilities

None change. `cli/` has no Capabilities.md, and this line of `src/Capabilities.md` costs less: "A person can work on without the session's context ever filling up."

### Precedent

```diff title="cli/Precedent.md"
- - Deviation: the instruction files and the lists of tools, agents, and Skills before the view are the
-   text an agent's branches share, and what only one session holds follows the view <- UniiChat has one
-   session, and writes its one text itself.
+ - Deviation: the instruction files and the lists of tools, agents, and Skills before the view are one
+   text the program keeps for an agent, also through a /compact. What only one branch holds follows the
+   view <- UniiChat has one session, never empties it, and writes its one text itself.
```

### API changes

None.

### Depends on

As today.

## Overlaps

none

## UX changes

none

## Architecture

1. **One Precedent?** Yes, UniiChat, whose start never changes.
2. **Does it still hold?** Yes. This comes closer to it.
3. **From first principles:** what stands before the chat may change only when its text really changed.
4. **Does today's Architecture support it?** Yes. The program already keeps this for agents with branches, so one condition goes.
5. **One simple call?** Yes, `arranged`, as today.

### Every session gets the kept files and lists

`sharedBy` gives them to a session without branches too, kept by its own id. When they change stays as it is: after 2 turns in a row for the files, and 5 for a list. Until then the difference follows the chat.

```text title="What a session without branches sends"
today    the message, the files, its own notes, the lists once they came, the chat
after    the files, the lists, its own notes, the chat, the message
```

- **Its own notes stay before the chat.** These are the git status, the text of the hooks, and each mod's note. They change only at a `/compact`, and they are read from the cache on every other turn. Behind the chat they would be written on each turn: a trial of that read 91.1% in `cli/tests/cache.test.ts`, where today reads 98.7%.
- **A message is never one of those notes.** The message that opens a turn follows the chat in that turn. Later turns have it in the chat, as every other message.
- **A list that Claude Code has not sent yet** after a `/compact` is the one from before it. The session gets no line about that. The line for a branch calls the list another session's, which is not true here. When the list comes and differs, the difference follows the chat.
- **An agent with branches** sends what it sends today.

`arranged` keeps its case for a request with no instruction files.

### The log knows the reason after a restart too

`Diagnostics` keeps what each agent sent last in memory, so each first turn after a restart is logged with no reason. Those were 14 of the 26 turns, and the largest part of what was written. It is kept in a file `<main session>.asked` beside the `.tools` file in `Sessions`, and read back at a restart. The time is kept with it, so the log also says how long ago the last turn was.

- **It holds hashes, and no text,** except the lines that `changedPiece` compares. Those lines are the instruction files and the system prompt, and the `.turn` file already holds such text.
- **It is written once a turn,** at its first step.
- **The line "no earlier turn since the program started"** becomes "no earlier turn of this agent is known".

### What it costs

- **Time:** the filter takes 7.6 ms for a request of 654 KB on the server today. The new file is written once a turn, and the build posts what it adds. It may add 2 ms at most.
- **After a real change of a file,** a session without branches writes its prompt again at the second turn that has it, where today it does so at the next `/compact`.

**Undo:** revert the commit and release. The `.asked` files are then read by nothing.

## Verification

`bun run check`, with these new tests. Each fails on today's `main`.

In `cli/tests/filter.test.ts`, for a session without branches:
- After a `/compact`, a turn that a message starts sends the same files and lists before the chat as the turn before the `/compact`, and the message follows the chat.
- The next turn, in which the lists have come, sends the same start as the first turn after the `/compact`.
- A list that differs after the `/compact` leaves the start as it was, and its difference follows the chat.

In `cli/tests/restart.test.ts`:
- The first turn after a restart that misses the cache is logged with the part that changed.

After the release, one hour of the program's log has no turn of a session without branches whose reason is a message, or a list that came late.

## Done when

- The tests above pass, and every test of `cli/` that passes today still does.
- `cli/tests/cache.test.ts` still reads 98.7%.
- The suite is not slower, measured in processor time before and after.

## Revisions

1. The first design. A trial of it passed 128 tests in 4 files of the suite as they stand, with the two pairs of turns above fixed.
