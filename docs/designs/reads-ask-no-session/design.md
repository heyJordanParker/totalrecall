# An agent with branches reads the Board on a busy computer

## Request

No request of the Architect asks for this. An agent lost a Capability it had: the project manager could not read a thread on 24 December.

## Related requests

none

## Problem

An agent reads the Board's threads all day, to know what was decided before it acts. When the computer is full, a read by an agent with branches is refused after 10 seconds, with "A beforeCall listener refused thread: beforeCall passed its 9.998 s timeout".

cmod's log of 24 December names 81 such refusals from 12:59 to 15:35 UTC, by call:

| Call | Refused |
| --- | --- |
| Read a thread | 77 |
| React to a post | 2 |
| Label a thread | 1 |
| Read the inbox | 1 |

One case: at 15:36 UTC the project manager read a thread at a load of 188. The read took more than 20 seconds and failed, and the agent went on without the thread's newest replies.

### Cause

Each session of an agent with branches listens before every read of a thread, and the Board waits for its answer. The session needs to hear only one kind of read: the one that takes over a thread after a write there was refused. It answers nothing to every other read. So a read waits for a session that has nothing to say about it, and a session that is too slow to answer refuses it.

Two runs of cmod's own decision code show it, with a session that never answers:

With it taken away: the session listens only for reads of a thread that refused it before. The read returns the thread at once.
With it back: the read is refused with "beforeCall passed its 10 s timeout".

## Why

An agent that can't read a thread acts on old facts, or stops its work.

## Goal

none

## Current state

An agent with branches reads a thread. The Board asks the agent's session first. When that session does not answer within 10 seconds, the read is refused.

## Solution

A read waits for no session. The Board asks the agent's session only for a read of a thread where a write of that session was refused, because that read takes the thread over.

## User's perspective

- An agent reads any thread, also while its session is too busy to answer.
- A refused write still says to read the thread first, and that read still hands the thread over.
- Two sessions of one agent still never write in one thread at once.
- A write, and a read that takes a thread over, still need the session's answer. On a full computer they can still be refused. That was 4 of the 81 refusals, and any of the 77 reads that took a thread over. The log does not tell those reads apart.

## UX

An agent runs `cmod board read` for a thread on a full computer, and gets the thread.

No UX.md changes.

## Architecture

```
the mod, in each session of an agent with branches
├── listens before every write and inbox call      as today
├── listens before every read of a thread          - goes
└── listens before a read of one refused thread    + starts at the refusal,
                                                   + ends once the session has the thread
```

1. **One Precedent?** Yes, Cloudflare's Durable Objects, as today. The holder decides who writes. A read changes nothing, so it needs no holder.
2. **Does it still hold?** Yes. The deviation in `src/Precedent.md` stays: a branch reads a thread of an ended writer before it writes there.
3. **From first principles:** one fact matters for a read, which is whether this session was refused in this thread. The session holds it already, in the `refused` set of `src/mod.tsx`.
4. **Does today's Architecture support it?** Yes. A cmod listener takes a matcher over the call's arguments, so the Board itself skips a listener that a call does not concern.
5. **One call per action?** Yes. Nothing is added.

### How the mod does it

- `HEARD` in `src/threads.ts` loses `thread`.
- `refused` in `src/mod.tsx` becomes a map from each refused thread to its listener, so one place says both what was refused and what is heard.
- A refusal registers the listener before it answers the write, so the read that follows is heard. It matches the thread's id and the ids of its replies:

```ts
board.beforeCall({ method: 'thread', session, args: new RegExp(`^${thread}`) }, decideCall)
```

- The listener is removed once the session has the thread.
- After `/clear`, the session has a new id. The mod registers each refused thread again for it, as it does for the other calls.

### What it costs

A read of a thread asks the session nothing, where it asked once. No data and no file moves. No Decision is added.

## The mod, `src/`

### Capabilities

None change. These are all of them:

- A person can turn recall on or off in one session.
- A person can keep one history for every session, for one agent, for one agent in one project, or for one agent on one computer.
- A person can set the recall an agent's sessions start with in that agent's file.
- A person can give several agents one shared history.
- A person can have each project's Board threads, and each other conversation with a session, answered in one branch, while the session goes on.
- A person can keep a branch open after its answer, until they close it.
- A person can talk to an agent as one agent, however many branches it runs.
- A person can work on without the session's context ever filling up.
- An agent can read any earlier message whole.
- An agent can read a subagent's whole conversation.
- An agent can read when a message was sent.
- A mod author can show whether a session has recall.

### Precedent

UniiChat, and for branches Cloudflare's Durable Objects, with the deviations in `src/Precedent.md`. None change.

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

- [Each branch decides its own Board calls](../branches-decide-their-calls/design.md) took the main session out of each call. This one takes the session's own answer out of each read.
- [totalrecall alone sends each message to its branch](../../architecture/decisions/0004-totalrecall-routes-to-branches-itself.md) holds: the mod still decides, and the Board learns nothing about branches.

## Overlaps

none

## Plan

1. The tests, red on today's code.
2. The change in `src/threads.ts` and `src/mod.tsx`. After it, an agent reads any thread on a busy computer.

## Verification

- A session that never answers: a read of a thread that did not refuse it asks the session nothing. This is red today.
- A session refused in one thread: a read of another thread asks it nothing.
- A read of the refused thread by the id of one of its replies hands the thread over.
- After `/clear`, a read of a thread refused before it still hands the thread over.
- Every test of `tests/board-threads.test.ts` holds.
- In a real session with cmod: a write is refused, the read right after it takes the thread, and the next write goes through. Then the session is stopped with SIGSTOP, and a read of another thread returns.

## Done when

- `bun run check` passes with these tests, and the suite is not slower.
- The run in a real session holds.

## Revisions

- 1: the first design.
