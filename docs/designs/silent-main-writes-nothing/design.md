# A session that answers too late writes in no thread another session of its agent holds

## Request

None. A builder saw it in a real session on 24 December.

## Related requests

The maintainer, about branches: to everyone else, an agent with branches is one agent.

## Problem

An agent with branches answers a thread from one session at a time. totalrecall refuses a write in a thread another session of the agent holds. When the main session does not answer cmod within 10 seconds, cmod lets that session's write through undecided. So on a full computer the main session and a branch can both answer one thread.

A builder stopped a main session and wrote in a thread from it. The write went through after 10.3 seconds. On 25 December the Log on the maintainer's Mac holds writes that waited the whole 10 seconds with no decision: a label, a reaction, and a block. It does not say whether a main session or a branch made them. Nobody has reported a double answer.

### Cause

The mod registers its `board.beforeCall` listener with no `onFailure`, so cmod treats a late answer as a yes. cmod then asks that listener nothing for 30 seconds, so every write in that time goes through too. In a branch cmod refuses a late call by itself, a read as well as a write, so on 25 December a branch on a full Mac could not open its inbox three times. cmod will let `onFailure` decide in a branch too, which opens the inbox. A branch's writes are registered with `'pass'` today, so from that cmod on they would go through late.

I ran cmod's own decision code with a main session that never answers, and wrote twice:

With it taken away, `onFailure: 'refuse'`: both writes are refused, and nothing is written.
With it back, as today: both writes go through, and the listener is asked once.

## Why

People read one answer of an agent in a thread, also while the computer is full.

## Goal

none

## Current state

A late main session's write is refused since revision 1 was built. A branch's is refused only because cmod refuses every late call of a branch.

## Solution

Each session of an agent with branches, the main session and every branch, registers its listener for writes with `onFailure: 'refuse'`. A session of an agent with no branches registers it with `'pass'`. Until the mod knows which of the two it is, it registers with `'refuse'`.

## User's perspective

- An agent never answers one thread from two sessions because its main session was slow.
- A write of a slow main session is refused after 10 seconds, also in a free thread, and the agent runs it again. A branch's late write stays refused, also once cmod no longer refuses it by itself.
- A session with no branches keeps writing when its listener is late. Only while it starts, before the mod has read its settings, is a late write refused, as cmod itself refuses a write of a session that is starting.

## UX

1. A branch works in a thread, and the computer is full.
2. The main session replies in that thread, and does not answer cmod in time. The Board answers: "A beforeCall listener refused reply: beforeCall passed its 10 s timeout".
3. The agent runs the reply again. The main session answers now, and the refusal names the branch that works there.

No UX.md changes.

## Architecture

```
cmod asks a session's mod about a Board write
├── it answers                               → the mod's decision   as today
├── it is late, no branches                  → written              as today
├── it is late, main session with branches   → refused              as today
-├── it is late, a branch                    → refused by cmod's own rule for branches
+├── it is late, a branch                    → refused by the mod's `onFailure`
+└── it is late, settings not read yet       → refused
```

1. **One Precedent?** Yes, Cloudflare's Durable Objects. A call to an instance that does not answer fails, and nothing is written for it.
2. **Does it still hold?** Yes.
3. **From first principles:** one fact, whether the agent has branches. `memoryOf` reads it from the session's metadata and its agent's file.
4. **Does today's Architecture support it?** Yes. `onFailure` is cmod's option for a gate that must hold when it breaks.
5. **One call per action?** Yes. Nothing is added.

### How the mod does it

- `hearBoard` still registers in `setup` before any read, now with `onFailure: 'refuse'`, because the mod does not know yet whether the agent has branches, and the session can be a branch.
- `readyBoard` picks `'refuse'` when the agent has branches, else `'pass'`. It no longer asks whether the session is the main one for that choice, only for reading the names it holds.
- Once the mod knows, it registers the listener again with the `onFailure` that fits. The new one is registered before the old one is removed, so no call finds none. It does so again when the session's metadata or its agent's file turns branches on or off, and after `/clear`.
- `inbox.items` keeps passing when it is late, in a registration of its own. It writes nothing.
- A read that takes a thread over keeps its own listener as it is. A late one leaves the thread where it was.

### What it costs

Two registrations in place of one, and one more in a session with no branches, once the mod has read its settings. An agent with branches no longer needs that one. No call waits longer than today.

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

UniiChat, and for branches Cloudflare's Durable Objects. No deviation changes.

`src/CLAUDE.md` says in its Fact about `board.beforeCall` that a late write of a session of an agent with branches is refused, and so is one before the mod has read the settings.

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

- [A busy branch gives way](../busy-branch-gives-way/design.md) decides which session holds a thread. This design makes that decision hold when it comes late.
- [totalrecall alone sends each message to its branch](../../architecture/decisions/0004-totalrecall-routes-to-branches-itself.md) holds.

## Overlaps

What happens to a late listener is cmod's rule, and the mod picks it with cmod's option. Neither changes.

## Plan

1. The tests, red on today's code.
2. The registrations in `hearBoard`.
3. The line in `src/CLAUDE.md`.

## Verification

In `tests/board-threads.test.ts`:

- A main session with branches whose mod does not answer: a write in a thread a branch holds is refused, and a second write right after it too. Red today.
- The same session with no branches: the write goes through.
- Branches turned on in a running session: its late write is refused from then on. Turned off: it goes through.
- After `/clear`, a late write of a session with branches is refused.
- A late `inbox.items` goes through in both.
- A branch's listener for writes is registered with `onFailure: 'refuse'`, and its listener for `inbox.items` with none. The test reads the registration itself, because today's cmod refuses every late call of a branch. Red today.
- A write before the mod has read the session's settings is refused when it is late. Red today.

In a real session with cmod: stop the main session's Claude Code as the builder did on 24 December, and write from its shell in a thread its branch holds, twice. Both are refused, and the thread holds neither.

## Done when

- `bun run check` passes with these tests, and the suite is not slower.
- The run in a real session holds.

## Revisions

- 1: the first design.
- 2: a branch registers its writes with `'refuse'` too, because cmod will let `onFailure` decide there. Every session starts with `'refuse'` until its settings are read.
