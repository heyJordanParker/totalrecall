# A long turn with recall compacts near 270,000 tokens

## Request

The maintainer, 27 December:

> why the f*ck would we have a window of 1M tokens? we should compact far sooner?

> also why is a uniichat context growing to such absurd side? don't we refresh the context to a fixed size every turn? that doesn't ake sense to me

## Related requests

The maintainer, 13 December, on every session:

> we want 400k overall & 600k for opus

His newer words are about recall, so they decide for sessions with recall. The others keep 600,000.

The maintainer, 25 December, on cmod:

> We only want critical bug fixes.

This design needs one field there, so his yes has to cover it.

## Problem

An agent with recall works for an hour in one turn. The turn starts at 120,000 to 150,000 tokens, and each step adds to it. In a day and a half, 72 turns of 16 such agents passed 540,000. A step waited a median of 7 seconds below 200,000 tokens, and 10.6 above 400,000.

### Cause

1. A turn starts from the chat's view, and grows until Claude Code compacts it. Then it goes on from the view.
2. Claude Code does that near 567,000 tokens, because the person's settings say 600,000.

**Root cause:** a session with recall takes that size from a setting chosen for sessions without recall. There a compaction runs a model and loses what the summary leaves out, so it should come late. With recall no model runs, and Claude can read every message again. Nobody decided a size for that.

**Proof:** [evidence.md](evidence.md)

**Decided by:** the totalrecall orchestrator

## Why

Agents spend most of their work in long turns, and each step there comes sooner and costs less.

## Goal

none

## Current state

A turn with recall grows to about 567,000 tokens before it starts again from the view.

## Solution

Each session with recall gets a size of its own, 300,000 tokens. Claude Code compacts about 33,000 below the size it is given, so near 267,000.

## Ways

| What has to be true | A size for each session with recall | The program swaps old steps for the view | A lower number in the person's settings |
| --- | --- | --- | --- |
| A long turn stays near one size | yes | yes | yes |
| Claude Code's upload shrinks with it | yes | no | yes |
| Sessions without recall keep their detail | yes | yes | no |

- **The program swaps old steps for the view:** Claude Code would see a small turn and never compact inside it, so its upload would grow until the turn ends.
- **A lower number in the person's settings:** 251 sessions without recall went past 267,000 tokens in that time. A model would have summarized each one there.

No way gives the same size at every step. Claude has to read what its running turn just did, so a turn grows from the view up to the size, and then starts from the view again.

## User's perspective

- An agent's long turn goes on as today, with shorter waits.
- After about 130,000 tokens of work the agent holds its earlier steps as summaries, where it was after about 430,000. It reads one whole with `zoom`, as today.
- A session without recall changes nothing.

## UX

No `UX.md` changes.

## Architecture

```diff
  a session with recall
+ ├── the mod asks cmod for a size of 300,000 tokens
+ ├── cmod starts or reopens Claude Code with it
  └── a turn fills up
-     ├── Claude Code compacts it near 567,000
+     ├── Claude Code compacts it near 267,000
      └── the mod hands over the chat's view      as today
```

- **The mod** holds the number, and which sessions have recall.
- **cmod** holds each session's size beside its model and its effort, and hands it to the harness.
- **Claude Code** measures and compacts, as today.

1. **One Precedent?** UniiChat starts each turn from the view, and sets no size inside one. Claude Code is the Precedent there, and it compacts a running turn at a size of its own.
2. **Does it still hold?** Yes.
3. **From first principles:** a turn needs the view and its latest work. The size is how much latest work it may hold.
4. **Does today's Architecture support it?** Claude Code takes the size only when it starts. cmod passes it on at a session's start, and has no way to change it later.
5. **One call per action?** Yes, `update`.

### How a session gets its size

- A branch starts with cmod's `compactAt` at 300,000, which `sessions.start` takes today.
- When a session has recall and another size, the mod calls `sessions.current.update` with `compactAt`. When recall goes off, it gives the size back.
- cmod applies it as it applies a new effort: it reopens an idle session at once, and a running one after its turn. A session in a terminal the person opened takes it the next time cmod resumes it.

### Why 300,000

I replayed the requests of the 16 sessions at each size:

- **250,000:** Claude Code would stop 12 turns with an error, because they fill again too soon.
- **300,000:** it would stop none. Claude reads 28% fewer tokens, for about 11% less.
- **400,000:** Claude reads 17% fewer.

A step can still pass the size, because Claude Code looks at it after a step. One tool answer of 239,000 tokens made the largest turn, 734,000.

### What has to be fixed first

When Claude Code compacts inside a turn, the answer of the last tool never reaches the program. It is in no request, so the view doesn't hold it, and neither does the history. The agent runs the step again. That happens today near 567,000 tokens. With this size it would happen about six times as often, so the fix of that fault ships before it.

No data and no file moves. No Decision is added.

## The mod, `src/`

### Capabilities

```diff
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
+ - A person can wait less for each step of a long turn.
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
```

### Precedent

UniiChat, as today. One difference is added: a turn has a size, because agents here work for hours in one.

### API

None change:

- `/totalrecall`: turns recall on or off in a session, and sets where its history lives.
- An agent file's recall settings: the recall that agent's sessions start with.
- `totalrecall/Recall`: whether a session has recall, its scope, and whether it is branched, for other mods.
- `src/protocol.ts`: the types the mod and the `totalrecall` program share.

### Depends on

cmod, now also for a session's size, oneclaude, and `cli/`

## Related work

Decisions: [Recall knows no harness or client](../../architecture/decisions/0003-recall-knows-no-harness-or-client.md). The mod asks cmod, and cmod asks the harness.

Designs: [A full session compacts at the end of its turn](../program-asks-for-compaction/design.md) limits what Claude Code uploads. Each works without the other.

The fault of the lost answer has its own task, and this design waits for it.

Other projects: cmod's `sessions.update` takes `compactAt`, as `sessions.start` does. Its orchestrator decides how, in a task of its own.

## Overlaps

None. The person's setting stays the size of every other session.

## Verification

In `tests/`, each red today:

- A branch starts with the size.
- A session that gets recall asks cmod for it once, and gives it back when recall goes off.
- A session without recall asks for nothing.

## Done when

- `bun run check` passes with these tests.
- A throwaway session with recall passes the size inside a turn, compacts there, and finishes its task.
- The answer of the last tool before a compaction stands in the context after it.
- One working day after the release, turns with the size stop growing near 267,000 tokens, apart from their last step, and Claude Code stopped none for filling again.

## Revisions

- 1: the first design.
