# A person's agent knows which of its branches stands at a question without reading them again

## Request

No request asks for this. The totalrecall orchestrator found it while it looked for why the Board refused agents' posts on a full Mac.

## Related requests

The maintainer, about branches: to everyone else, an agent with branches is one agent.

## Problem

A person writes to an agent, and the message must not go to a branch that stands at a question. So the agent's main session follows itself and each branch that holds a conversation. After each change of their status it reads that session from cmod again.

The status changes with every tool call. The busier the branches are, the more the main session asks a `cmod serve` that is already late, and everyone who waits on `cmod serve` waits longer.

In one hour on this Mac, `cmod serve` answered 7,470 session reads. At least 2,151 of them were these, up to 49 in a minute.

### Cause

1. The main session of an agent with branches followed them while they worked, and `cmod serve` logged up to 49 reads a minute from it.
2. A change event of cmod named only the part that changed. The mod had to read the session to learn its new status.

**Root cause:** the mod decided to read a followed session after each change of its status. It stands in `follow` in `src/mod.tsx`. cmod's event did not carry the status then. Since `@cmodjs/core` 37.0.0 it does, so the read has no reason left.

**Also causes:** nothing else found, in the designs and on the Board of totalrecall and cmod.

**Proof:** a test changes a followed branch's status 20 times. Today's code reads the branch 20 times. With the status taken from the event it reads the branch 0 times, and the next message still goes past the branch at a question.

**Decided by:** the totalrecall orchestrator

## Why

`cmod serve` answers the reads and posts that people and agents wait for sooner, because it answers fewer that nobody needs.

## Goal

none

## Current state

A message to an agent goes past a branch that stands at a question. Knowing that costs one session read for each change of status.

## Solution

The mod takes the new status from cmod's event. It reads the session only for a change that carries no status.

## User's perspective

- A person who writes to an agent sees no difference: a message still never goes to a branch that stands at a question.
- The Mac does less work while agents run.
- Nothing goes away.

## UX

1. An agent's branch works on a project, and its status changes with each tool call.
2. The branch stops at a question.
3. A person writes in that project's channel. A new branch gets the message and answers, as today.

No UX.md changes.

## Architecture

```diff
  the mod, in the main session of an agent with branches
  └── follows itself and each branch that holds a conversation
        the first snapshot            → keeps whether it stands at a question
-       a change of its status        → reads the session from cmod
+       a change with its new status  → takes it from the event
+       a change it caught up on, with none → reads the session from cmod
        it started, ended, or opened  → reads the session from cmod
```

The fault today is that the mod asks for a fact the event already brings. cmod owns a session's status, and the mod keeps only which followed sessions wait, in memory.

1. **One Precedent?** Yes. The mod's own is Cloudflare's Durable Objects, and following is cmod's `subscribe`, which copies T3 Code's `subscribeThread`.
2. **Does it still hold?** Yes. An instance that waits at a question gives way to a new one, as `src/Precedent.md` says.
3. **From first principles:** one fact is needed, which is whether a session's process waits. cmod stores it and sends it with each change.
4. **Does today's Architecture support it?** Yes, since `@cmodjs/core` 37.0.0.
5. **One call per action?** Yes. No call is added.

### How the mod does it

- `listen` in `follow` handles each event in order, one after the other:

```ts
if (event.kind === 'snapshot') hear(isWaiting(event.session.process))
else if (event.status !== undefined) hear(isWaiting(event.status.process))
else if (event.part === 'status' || event.part === 'running')
  hear((await statusOf(session)) === 'waits')
```

- `readAgain`, `reading`, and `isStale` go. They kept one read running at a time, and `for await` does that by itself. An old read can no longer overwrite a newer status.
- `package.json` and `cli/package.json` name `@cmodjs/core` `^37.0.0`, with both `bun.lock` files.
- The cmod dependency in `.claude-plugin/plugin.json` stays at `>=36.0.0`. The library a release bundles hands on the status, and `cmod serve` sent it before 37.0.0 already.
- In the tests, the fake `subscribe` of `tests/mail.test.ts` sends the status with a `status` change, as cmod does. One case keeps a `status` change without it, so the read for a change it caught up on stays tested.

I ran a throwaway mod on `@cmodjs/core` 37.0.0 beside the real sessions of this Mac, at a load of about 350, and followed three busy sessions for 80 seconds. Every status change after the first snapshot's catch-up brought its status. The changes cmod caught up on while the following started, one for each of two sessions, brought none.

### What it costs

No wait is added. A followed session costs its reads at the start, one more for a change it catches up on, and one each time it starts, ends, or opens.

No data and no file moves. No Decision is added.

## The mod, `src/`

### Capabilities

None change. These are all of them:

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

UniiChat, and for branches Cloudflare's Durable Objects, with the deviations in `src/Precedent.md`. None change.

### API

None change. These are all of them:

- `/totalrecall`: turns recall on or off in a session, and sets where its history lives.
- An agent file's recall settings: the recall that agent's sessions start with.
- `totalrecall/Recall`: whether a session has recall, its scope, and whether it is branched, for other mods.
- `src/protocol.ts`: the types the mod and the `totalrecall` program share.

### Depends on

- cmod, from `@cmodjs/core` 37.0.0
- oneclaude
- `cli/`, the `totalrecall` program

## Related work

Decisions: [totalrecall alone sends each message to its branch](../../architecture/decisions/0004-totalrecall-routes-to-branches-itself.md) holds. The mod still decides, from what cmod tells it.

Designs: [An agent goes on answering while one of its branches stands at a question](../waiting-branch-gives-way/design.md) added the following. This one replaces its read after each status change, and keeps the rest.

Other projects: cmod hands a followed session's new status with each change, released in 37.0.0.

## Overlaps

none

## Verification

- `bun test tests/mail.test.ts`: a followed branch whose status changes 20 times is read 0 times after its start, and the next message goes past it while it stands at a question. Red today, with 20 reads.
- `bun test tests/mail.test.ts tests/board-threads.test.ts`: every test of a waiting branch passes, with only the fake `subscribe` changed.
- In a real session of an agent with a branch that runs commands, cmod's log shows no session read by the main session for those commands.

## Done when

- `bun run check` passes with the new test, and the suite is not slower.
- The run in a real session holds.

## Revisions

- 1: the first design.
