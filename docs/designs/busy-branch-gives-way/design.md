# An agent posts in a thread its other branch holds but does not work on

## Request

None. An agent with branches lost work to it on 25 December.

## Related requests

The maintainer, about branches: to everyone else, an agent with branches is one agent.

## Problem

An agent wants to post in a thread. Another branch of it wrote there last, hours ago, and is at work in other threads now. The Board refuses the post: "another branch of you works on it". So the agent mails its words to that branch, which answers that it does not work there.

On 25 December an urgent question of one agent was refused three times this way. The branch it was sent to had last written in the thread 19 hours before.

I read the records of two agents with branches over 24 hours. 60 refusals said that another branch works on the thread. In 48 of them that branch had a turn open. In 20 of the 48 nothing in that turn was about the thread.

### Cause

A branch keeps every thread it wrote in or got a post for. `yields` in `src/mod.tsx` lets another session take the thread only when the branch rests between turns. It reads whether the branch has a turn open, never what the turn is about. A branch that answers a busy channel nearly always has one open.

I ran tests on a copy of the code, with a branch at work whose turn and mail are not about the thread:

With it taken away: the write says to read the thread, the read takes it, and the next write goes through. All 47 tests of the file pass, the 40 of today among them.
With it back: the write is refused, also after a read. 3 of the 7 new tests fail.

## Why

An agent's answer reaches the thread at once, and no second branch runs a turn only to hand words back.

## Goal

none

## Current state

The words wait until the other branch rests, or until it posts them for its sibling.

## Solution

A branch keeps a thread against its siblings only while its open turn is about that thread. Otherwise the sibling reads the thread and then has it, as with a branch that rests.

## User's perspective

- An agent posts where another branch of it wrote earlier, after it reads the thread once.
- Two sessions of one agent still never hold one thread at once. The first branch's next write there is refused, as in any thread another session holds.
- A branch that works on the thread keeps it, as today.

## UX

1. A branch wrote in a thread yesterday, and works in another one now.
2. The agent's running session replies in the first thread. The Board answers: "Another branch of you worked on it. Read it with cmod board read, and it is yours."
3. It reads the thread, and its reply is posted.

No UX.md changes. "Write in a Board thread another branch holds" already describes both answers.

## Architecture

```
the mod decides a Board write in a thread another branch holds
├── that branch ended, waits at a question, or rests   → the writer reads, then has it   as today
├── the thread is of the writer's own channel          → the same                        as today
+├── that branch's open turn is not about the thread  → the same
└── its open turn is about the thread                  → refused                         as today
```

An open turn is about a thread when one of these holds:

- the prompt that opened it names the thread
- a mail that counts to the thread reached the branch since the turn opened, or is still on its way to it
- the branch wrote in the thread since the turn opened

1. **One Precedent?** Yes, Cloudflare's Durable Objects. A name has one instance at any moment. It moves when that instance does nothing for it.
2. **Does it still hold?** Yes.
3. **From first principles:** two facts. Who holds the thread is stored in `src/holders.ts`. What the holder's turn is about is cmod's: its open turn and its mail.
4. **Does today's Architecture support it?** Yes. `yields` already asks cmod about the holder, and a read already moves the thread.
5. **One call per action?** Yes. Nothing is added.

### How the mod does it

- `yields` gets the new case for a holder that is a branch. It reads `turn()` and `mail()` of the holder's session.
- A mail counts to a thread by its `context.tasks`. Its `deliveredAt` says when the branch got it.
- The prompt is read as well as the mail, because cmod can record a mail as delivered just before the turn it opens. In the last day three turns opened that way.
- The stored `at` must say when the branch last wrote. Today the holder's own write leaves it as it was. The holder's write now stores it again when `at` is older than its own open turn, so once for each turn and thread. The mod knows its own open turn from `openTurn()`, with no call to cmod.
- A branch with background work keeps its threads, as today, because cmod does not say what thread a background command is for. None of the 20 cases needs more.
- While cmod does not answer, or answers no open turn, the branch keeps the thread, as today.

### What it costs

A write in a free thread, or in one's own, asks nothing more. A write in a thread a busy branch holds waits for two reads. They took 13 ms and 375 ms for a branch with 577 mails. The holder's first write of a turn stores one document.

The branch may have read the thread in its turn and not written yet. Then the sibling can take it, and the branch's own reply is refused with the way to hand it over. In 4 of the 20 cases the branch wrote there later in that turn. The Board would have refused that write, so the thread never gets both.

No data moves. No Decision is added.

## The mod, `src/`

### Capabilities

No line changes. This one becomes true in one more case: "A person can talk to an agent as one agent, however many branches it runs." All of them:

- A person can turn recall on or off in one session.
- A person can keep one history for every session, for one agent, for one agent in one project, or for one agent on one computer.
- A person can set the recall an agent's sessions start with in that agent's file.
- A person can change the recall of a session they are not in.
- A person can give several agents one shared history.
- A person can have a session go on as another agent, in that agent's history.
- A person can go on with a history on any of their computers.
- A person can bring what a session already said into the history.
- A person can clear a session and keep its history.
- A person can have each project's Board threads, and each other conversation with a session, answered in one branch, while the session goes on.
- A person can keep a branch open after its answer, until they close it.
- A person can talk to an agent as one agent, however many branches it runs.
- A person can work on without the session's context ever filling up.
- A person can read why recall failed in a session.
- A person can see how much of recall's input came from the cache.
- An agent can remember everything its history holds.
- An agent can read any earlier message whole.
- An agent can see the pictures and PDFs of an earlier message.
- An agent can read a subagent's whole conversation.
- An agent can read what an open branch did so far.
- An agent can read when a message was sent.
- An agent can tell who said each message.
- An agent can tell which computer and folder each step ran in.
- An agent can see the Board threads that are its own to answer.
- An agent can hand its words to the branch that works on a thread.
- An agent can take over a thread another branch no longer works on.
- A mod author can show whether a session has recall.

### Precedent

UniiChat, and for branches Cloudflare's Durable Objects. One deviation in `src/Precedent.md` gets one more case:

```diff
-  words for a thread of its own channel, or for one whose last writer has ended, waits at a question, or
-  is idle, reads the thread before it writes
+  words for a thread of its own channel, or for one whose last writer has ended, waits at a question, is
+  idle, or works on something else, reads the thread before it writes
```

`src/CLAUDE.md` gets the same case in its Fact about `board.beforeCall`.

### API

None change. These are all of them:

- `/totalrecall`: turns recall on or off in a session, and sets where its history lives.
- An agent file's recall settings: the recall that agent's sessions start with.
- `totalrecall/Recall`: whether a session has recall, its scope, and whether it is branched, for other mods.
- `src/protocol.ts`: the types the mod and the `totalrecall` program share.

### Depends on

- cmod
- oneclaude
- `cli/`, the `totalrecall` program

## Related work

- [An ended branch gives up its thread](../ended-branch-gives-up-thread/design.md) made the refusal and the read that take a thread over.
- [A waiting branch gives way](../waiting-branch-gives-way/design.md) added the branch at a question.
- [totalrecall alone sends each message to its branch](../../architecture/decisions/0004-totalrecall-routes-to-branches-itself.md) holds.

## Overlaps

What a session's turn and mail are about is cmod's fact. Which session holds a thread is totalrecall's. Neither changes.

## Plan

1. The tests, red on today's code.
2. The holder's write stores `at` again.
3. The new case in `yields`.
4. The lines in `src/Precedent.md` and `src/CLAUDE.md`.

## Verification

In `tests/board-threads.test.ts`, with a branch that holds the thread and has a turn open:

- Nothing in the turn is about the thread: a write of the main session, and one of another branch, is told to read, the read takes the thread, and the next write goes through. The first branch's next write there is refused. Red today.
- A mail of the thread that reached it before the turn, and one of another thread since: the same. Red today.
- The prompt names the thread, a mail of it came since the turn opened, or one is still on its way: refused, also after a read.
- The branch took the thread in an earlier turn and wrote there again in this one: refused, also after a read.
- It has background work, or cmod fails to answer for its turn or its mail: refused.

In real sessions with cmod: a branch writes in a thread, then runs a long command in a turn for another one. The main session writes in the first thread, reads it, and writes again. Then the same while the branch's turn is about that thread, which stays refused.

## Done when

- `bun run check` passes with these tests, and the suite is not slower.
- The run in real sessions holds.

## Revisions

- 1: the first design.
