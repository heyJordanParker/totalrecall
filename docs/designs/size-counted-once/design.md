# A long session compacts at its limit, also on a busy computer

## Request

No request asks for this. Sessions lost a Capability they had: "A person can work on without the session's context ever filling up."

## Related requests

none

## Problem

A person works for days in one session and waits at each of its steps. Claude Code sends the pool the session's whole conversation at every step, so a long conversation starts each step late. The mod keeps it short: past 80% of the window, 800,000 tokens here, it asks cmod to compact the session.

On 26 December Dent's orchestrator passed that limit at 01:03 UTC and did not compact. A turn ended at 01:17 with nothing waiting, and the session stood idle for 5 minutes. Three quarters of an hour later it held about 1,830,000 tokens. Its median wait outside Anthropic was 1.44 seconds in the hour to 01:48. In the two and a half hours before the limit it was between 0.67 and 1.05.

### Cause

1. Dent's orchestrator grew past its limit and did not compact at the end of a turn with nothing waiting. The contexts and turns cmod keeps show it.
2. totalrecall asks for a compaction only after it has measured the conversation. To measure it, it reads every turn of the conversation again at each turn's end, one read per turn, all at once. That was 127 reads there. cmod counted 489 such reads in this session, at 43.5 seconds each on average.
3. cmod ends a read after 30 seconds. One failed read ends the measuring, so no compaction is asked for. cmod drops that error, because the listener's 10 seconds are over by then.

**Root cause:** the mod decided to work out a conversation's size from all of it at every turn's end, though a turn that ended never changes. It stands in `keptTokens` in `src/mod.tsx`. The longer the session and the busier the computer, the surer the measuring fails, and those are the sessions that need it.

**Also causes:** one turn of the same session that ended past its limit on 25 December at 21:48 UTC, with nothing waiting for almost eight minutes, fits it. The Log no longer reaches back to prove it.

**Proof:** on a copy, a session past its limit asks for a compaction when its reads arrive, and asks for none when they pass cmod's deadline. With each turn read once, the tests about compaction pass.

**Decided by:** the totalrecall orchestrator

## Why

A person's longest sessions are the ones they use most, and each step there starts sooner.

## Goal

none

## Current state

A session past its limit compacts at the end of a turn only when 100 or more reads all arrive within 30 seconds.

## Solution

The mod keeps the size it has counted so far, and at each turn's end reads only the messages that came since.

## User's perspective

- A long session compacts after the first turn that ends past its limit, also while the computer is busy.
- Nothing else changes, and they give up nothing.

## UX

Dent's orchestrator passes 800,000 tokens in the middle of a turn. The turn ends, the session compacts, and the next step starts sooner. The person does nothing.

No `UX.md` changes.

## Architecture

```diff
  a session with recall, at the end of a turn
- ├── reads every turn of the context        one read per turn, all at once
+ ├── reads the messages since the last count   one read
+ ├── adds them to the count of this context
  ├── below 80% of the window                nothing, as today
  └── past it                                asks cmod to compact, as today
```

The fault: a fact that only grows was worked out from nothing each time. The mod owns the count, because only it compares the size with the limit. cmod owns the messages.

1. **One Precedent?** Yes, UniiChat, whose turn always starts from the view. The compaction is how Claude Code gets there.
2. **Does it still hold?** Yes.
3. **From first principles:** the work needs one number, the size of the messages since the context began. Messages are only added, so the number is the last one plus what is new.
4. **Does today's Architecture support it?** Yes. cmod's `messages({ after })` answers what follows a message.
5. **One call per action?** Yes, one read in place of one per turn.

### How the mod does it

- `keptTokens` goes. In its place stands one count: the context's number, the id of the last message counted, and the characters so far.
- With no count, or one of an earlier context, it starts at the first prompt of the context, and counts that prompt too.
- `sessions.current.messages({ after: last })` gives what is new, and its length as JSON is added. The size in tokens stays the characters divided by 4.
- A read that fails leaves the count as it was, so the next turn's end starts from the same message. The mod writes the failure to its log, where today it is lost.
- Two turns that end close together count nothing twice: the second waits for the first.
- The count is kept in memory. After a reload the first turn's end reads the context once from its beginning.

Rejected: a longer time limit for today's reads. The reads would still grow with the session, and add load to the computer each time.

Rejected: one read of the whole context at each turn's end. On the session above it took 23.7 seconds at a load of about 400, close to cmod's 30.

### What it costs

Reading what is new took 3.1 seconds on that session at the same load. The read after a reload is the whole context's, which is at most about the limit once sessions compact again. That is under half of what took 23.7 seconds.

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

UniiChat, as today. No deviation is added.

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

Decisions: [Recall knows no harness or client](../../architecture/decisions/0003-recall-knows-no-harness-or-client.md). The count uses cmod's messages only, so it holds in any harness.
Designs: [A session compacts, also when its first request was lost](../compaction-asked-again/design.md) and [A branch with recall compacts too](../branches-compact-too/design.md). Both decide when to ask, and stay as they are.
Other projects: none

## Overlaps

none

## Verification

In `tests/summaries.test.ts`, on the test clock and with no real wait:

- A session of 100 turns past 80% of its window asks for one compaction, and each message is read once. The second half is red today.
- A read that fails at one turn's end asks for nothing and is logged. The next turn's end counts what both turns added, and asks. The log is red today.
- After a new context starts, the count starts at that context's first prompt.
- The other tests about compaction, there and in `tests/branch-end.test.ts`, pass unchanged.

## Done when

- `bun run check` passes with these tests, and the suite is not slower.

## Revisions

- 1: the first design.
