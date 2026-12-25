# A session with recall compacts, also when its first request for it was lost

## Request

None from the maintainer. A check of the pool's logs found it: in a long session with recall, each step waits 4 to 12 seconds before Claude starts on it.

## Related requests

none

## Problem

A person or an agent in a long session waits several extra seconds at every step. With recall, Claude reads 80,000 to 180,000 tokens, but Claude Code sends the pool the session's whole conversation each time. The bigger the conversation, the longer the upload: 20 MB from the maintainer's Mac took 5.6 seconds, and one session's request held 46.7 MB.

The mod is there to keep that conversation small. Past 80% of the window it asks cmod to compact the session, and the next context starts from the chat's view. In four agents' sessions that did not happen for hours:

| Session | Context | Past the limit from | Compacted at | Times it stood idle for over a minute meanwhile |
| --- | --- | --- | --- | --- |
| cmod's orchestrator | 614 | 24 December 05:09 UTC | not by 25 December 02:26 | 46 |
| Constructor's orchestrator | 171 | 24 December 16:21 | 25 December 00:17 | 24 |
| cmod-web-ui's orchestrator | 80 | 24 December 06:46 | 24 December 21:27 | 16 |
| cmod-claude-code's orchestrator | 27 | 24 December 08:15 | 24 December 17:12, by Claude Code itself | 12 |

cmod-claude-code's orchestrator had compacted soon after the limit in the context before, and so had cmod's in its contexts 611 and 613.

### Cause

The mod asks once per context. `onTurnEnd` in `src/mod.tsx` keeps the number of the context it asked in, and returns early while that number is the newest. `compact()` answers as soon as cmod has noted the request, before anything is compacted. A request that fails after that is written to cmod's log, and the mod never hears of it. So one lost request leaves the session growing until its plugins reload.

cmod's log holds such a loss. On 25 December at 01:56 UTC the php# orchestrator's request ended with "Could not compact the conversation", because it got no answer within 630 seconds. The log keeps only its last 100 lines, so the losses of 24 December are not in it.

A test shows the rest: a request that brings no new context is never made again, however many turns end.

## Why

Each step of a long session starts sooner, and no request grows past what the model takes.

## Goal

none

## Current state

A session with recall is measured at the end of each turn, and asks for one compaction per context.

## Solution

The mod asks again at the end of a later turn when 11 minutes have passed since its last request and no new context has started.

## User's perspective

- A long session goes on as today. Its steps start sooner once it has compacted.
- They give up nothing. A compaction with recall runs no model.

## UX

None changes.

## Architecture

```
a session with recall, at the end of a turn
├── below 80% of the window                       nothing, as today
├── past it, not asked in this context            asks cmod to compact it, as today
├── past it, asked less than 11 minutes ago       nothing, as the request may still run
└── past it, asked 11 minutes ago or more       + asks again
cmod
└── compact()                                     answers at once, and gives up after 630 seconds, as today
```

1. **One Precedent?** Yes, UniiChat, whose turn always starts from the view. The compaction is how Claude Code gets there.
2. **Does it still hold?** Yes.
3. **From first principles:** the truth is whether a new context started. The mod kept a second fact, that it had asked, and trusted it for ever.
4. **Does today's Architecture support it?** Yes.
5. **One call per action?** Yes, `compact()`.

### How the mod does it

- `compactedAt`, a context's number, becomes `asked`, the number and the time of the request.
- The early return holds while the number is the newest and the time is less than `ASK_AGAIN_MS` ago, which is 11 minutes.
- 11 minutes is longer than the 630 seconds after which cmod gives up a request, so two requests never wait at once.
- The end of the `/compact` turn, which comes before the new context starts, still asks for nothing, because it comes seconds after the request.

Rejected: asking at the end of every turn until a context starts. Claude Code queues `/compact` until the session is idle, so a busy session would queue several, and each later one compacts a context that has just begun.

Rejected: a `compact()` in cmod that answers only when the context has ended. It changes the Public API of another project, and a lost answer would still need a second request.

### What it costs

A turn's end does one comparison more. The size is measured as today.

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
2. The change in `src/mod.tsx`, and the line of `src/CLAUDE.md` about the compaction.

## Verification

In `tests/summaries.test.ts`, on the test clock and with no real wait:

- A session past 80% whose request brought no new context asks again at the first turn that ends 11 minutes later. This is red today.
- A turn that ends before those 11 minutes asks for nothing.
- The three tests there about the compaction still pass, the one about the `/compact` turn included.

## Done when

- `bun run check` passes with these tests, and the suite is not slower.
- After the release, over one hour of the pool's logs, the median wait outside Anthropic is under 1 second in every session with recall whose mod is the new version.

## Revisions

- 1: the first design.
