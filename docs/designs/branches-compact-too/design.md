# A branch with recall compacts too

## Request

None from the maintainer. A check of the pool's logs, one hour after the last fix for this, found it: the sessions that still wait longest at each step are branches.

## Related requests

none

## Problem

A post to an agent that runs branches is answered in one, and each step of that answer can start seconds late. Claude Code sends the pool the branch's whole conversation at each step, so the longer the conversation, the longer the upload.

A session with recall compacts past 80% of its window. A branch never does. These are the four slowest branches between 02:00 and 03:35 UTC on 25 December. The window is 1,000,000 tokens, and the size is counted as the mod counts it, over the messages cmod stores:

| Branch | Its context began | Size | Median wait outside Anthropic |
| --- | --- | --- | --- |
| The first | 24 December 01:05 | 4,911,623 tokens | 4.2 to 4.7 seconds |
| The second | 23 December 14:31 | 1,565,015 tokens | 1.2 seconds |
| The third | 23 December 15:52 | 759,794 tokens | 1.1 seconds |
| The fourth | 23 December 15:52 | 643,099 tokens | 0.8 seconds |

An agent's own session that compacted at 02:33 went from 4.9 seconds to between 0.1 and 0.4.

### Cause

`onTurnEnd` in `src/mod.tsx` returns early in a branch, before it measures the conversation. That was right while a branch closed at the end of each turn, because a closed session can compact nothing. A branch now stays open for 10 minutes after its last turn, and the early return stayed.

## Why

An agent's answer to a post starts sooner, and no branch grows past what the model takes.

## Goal

none

## Current state

At the end of a turn, a session with recall is measured and asks for a compaction. A branch only restarts its 10 minutes.

## Solution

A branch is measured at the end of each turn like every other session with recall. The early return goes. A branch closes by the status cmod gives its process, no longer by whether a turn is open.

## User's perspective

- They post as today. A long conversation's answers start sooner once its branch has compacted.
- They give up nothing. A compaction with recall runs no model, and the next context starts from the chat's view.

## UX

None changes.

## Architecture

```
a session with recall, at the end of a turn
├── a branch
│   ├── restarts its 10 minutes                 as today
│   ├── past 80% of the window                + asks cmod to compact it
│   └── 10 minutes after its last turn        ~ closes once cmod says it is ready, with no work
└── any other session                           asks past 80%, as today
```

1. **One Precedent?** Yes, UniiChat, whose turn always starts from the view. The compaction is how Claude Code gets there.
2. **Does it still hold?** Yes. A branch leaves UniiChat's way only where answering several conversations at once needs it, and this does not.
3. **From first principles:** a branch is a session with recall, and its conversation grows the same way.
4. **Does today's Architecture support it?** Yes. The change deletes a line and a second check of whether a branch works.
5. **One call per action?** Yes, `compact()`.

### How the mod does it

- The line of `onTurnEnd` that returns in a branch goes. Nothing replaces it.
- The lines after it that give back a session's conversations do nothing in a branch, because only a session that hands out mail reads them.
- The compaction starts right after the turn, and the 10 minutes start at the end of the last turn, so the branch is open while it compacts.
- The time between two requests stays 11 minutes, as in every session.
- Claude Code opens a turn for `/compact` and never ends it. `endUnused` counted an open turn as work, so a branch that compacted after its last message would never have closed. It now asks `isIdle`, the check the Board threads use: the process is ready and has no background work. `hasOwnTurnOpen` goes.

Rejected: a smaller limit for branches. It would be a second rule for the same thing.

### What it costs

The end of a branch's turn measures its conversation, as the end of every other session's turn does. A branch that is past the limit today compacts once, at the end of its next turn.

No data and no file moves. No Decision is added.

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

UniiChat, as today.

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

none

## Overlaps

none

## Plan

1. The test, red on today's code.
2. The line goes from `src/mod.tsx`, and `endUnused` asks `isIdle`.
3. The line of `src/CLAUDE.md` about the compaction says that a branch does it too, and `CHANGELOG.md` gets a line.

## Verification

In `tests/branch-end.test.ts`, on the test clock and with no real wait:

- A branch past 80% of its window asks for one compaction, and one below it asks for none. This is red today, with 0 requests where 1 is expected. With the line gone, it and the 185 other tests of the mod pass.
- A branch that compacted after its last turn closes 10 minutes after that turn.
- The tests there about a branch's 10 minutes still pass.

In a real branch with a small window, or one filled past the limit: its next context starts from the chat's view, and it answers the next post in the same conversation.

## Done when

- `bun run check` passes with this test, and the suite is not slower.
- After the release, over one hour of the pool's logs, the median wait outside Anthropic is under 1 second in every session with recall whose mod is the new version, branches included.

## Revisions

- 1: the first design.
- 2: a branch closes by its process's status, because the turn `/compact` opens never ends. The live check of the build found it.
