# A post to an agent finds the branch that answered the last one still open

## Request

None from the maintainer. cmod asks for it: a post to an agent waits for a whole session start, because its branch ended minutes before.

## Related requests

The maintainer, on 23 December, about branches a person has open: "OR THEY AUTO FUCKING CLOSE". That design stays: a branch a person has open is never closed.

## Problem

A person posts in a thread, and an agent with branches answers it in the branch of that project. The next post in the project needs that branch again. The branch closed right after its answer, so the post waits until it has started anew.

I counted the posts to the two agents with the most posts, on the maintainer's Mac, from 24 December 01:45 to 25 December 01:45 UTC:

| | The reviewer | The project manager |
| --- | --- | --- |
| Posts to a branch | 575 | 365 |
| Posts that had to open the branch again | 292 | 146 |
| Median wait of those posts | 69 s | 67 s |
| One in ten waited at least | 143 s | 133 s |
| Median time the branch had been closed or idle | 14 min | 15 min |

A post that found its branch open and idle was rare, because a branch closes at once. There were 9 in the day, all within 30 seconds of the branch's last turn. Their median wait was about 15 seconds.

### Cause

At the end of its turn a branch asks cmod to release it, and cmod closes it once it is ready for a prompt. This is `onTurnEnd` in `src/mod.tsx`.

The logs show it: each of the 438 posts above has cmod's line `starting <the branch>` in its record, and each of those branches had ended a turn before.

## Why

The agent answers a conversation that is going on about a minute sooner.

## Goal

none

## Current state

A branch closes when its turn ends. A branch that misses that moment closes at a look it takes every 10 minutes from its start.

## Solution

A branch closes 10 minutes after its last turn ended, and not at the end of the turn. A post within those 10 minutes finds it open.

## User's perspective

- A post that follows the last one within 10 minutes starts its turn in the open branch.
- A later post waits for a start, as today.
- A branch a person has open stays until they close it, as today.
- Another session of the agent can still post in a thread the branch answered, once it reads the thread, as it can today after the branch closed.
- They give up some memory: see "What it costs".

## UX

1. The maintainer posts in a thread, and the reviewer answers it.
2. Six minutes later the maintainer answers back. The branch is still open, and its turn starts without a session start.

No UX.md changes.

## Architecture

```
a branch, in its own session
├── its turn ends, no background work    - asks cmod to release it
│                                        + starts its 10 minutes anew
├── 10 minutes with no turn              asks cmod to release it, as today
├── a new turn, or background work       keeps it open, as today
└── mail on its way to it                keeps it open, as today
another session of the agent, decides a Board write in a thread that branch holds
├── the branch works, starts, or has background work   refused, as today
└── the branch is open with none of these              the writer reads, then has the thread
cmod
└── release                              waits while a person has it open, as today
```

1. **One Precedent?** Yes, Cloudflare's Durable Objects, as today. An idle object there stays in memory for a while after its last event, and then it is evicted. Today's close at the end of a turn is what departed from it.
2. **Does it still hold?** Yes, and better than before.
3. **From first principles:** one fact, the time the branch's last turn ended. Claude Code's turn record holds it.
4. **Does today's Architecture support it?** Yes. The look that closes a branch after 10 minutes exists. It counts from the start of the branch, and will count from its last turn.
5. **One call per action?** Yes, `release()`.

### How the mod does it

- `onTurnEnd` no longer calls `endBranch` in a branch. It cancels the look that waits and sets a new one, 10 minutes on.
- `lookAgain` keeps its timer, so one look waits at a time.
- `endUnused` stays the only place that releases a branch. It decides as today: no turn open, no background work, no mail on its way.
- When the mods reload, the first look counts from the last turn's end, or from the start of the process when the process ran no turn. So a reload neither closes a branch early nor adds 10 minutes.
- `yields` also gives way for a branch whose process is `ready` with no background work. Such a branch closed at once before and gave way as an ended one, so without this its threads would be locked for 10 minutes more. An idle branch that a person has open gives way too. A session at work never does, and the main session gives up its threads at the end of its turn, as today.
- `REDIRECT_WAITS_MS` keeps its value and its other use, in `statusOf`. The branch's 10 minutes get a name of their own, `IDLE_MS`.

### What it costs

Replayed on the day's 438 openings, for both agents together:

| A branch stays | Openings it saves | Branches open, on average | In all but 5% of the day, at most | Most at once |
| --- | --- | --- | --- | --- |
| 0 min, today | 0 | 2.4 | 6 | 12 |
| 10 min | 189 (43%) | 4.7 | 9 | 12 |
| 15 min | 221 (50%) | 5.5 | 9 | 13 |
| 30 min | 288 (66%) | 7.3 | 12 | 15 |

A branch held 220 to 460 MB on that Mac. So 10 minutes adds 0.5 to 1 GB on average, beside the 16 GB that its 90 Claude Code processes hold, and nothing at the fullest moment of the day. It saves 189 session starts a day, which are what the Mac's processors are short of.

I chose 10 minutes because it saves two of three openings that come within 30 minutes, and because a branch no message reaches already closes after 10. The next 20 minutes save 99 more and cost more memory than the first 10.

Rejected: cmod's own release of idle sessions. It holds one time for every session, 24 hours, and a person's sessions need that.

Rejected: a time in the agent's file. Nobody asked for one.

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

UniiChat, and for branches Cloudflare's Durable Objects, with the deviations in `src/Precedent.md`. The one about words for a thread names one more case, a last writer that is idle.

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

- [A copy of an agent stays open while a person has it open](../copy-stays-open/design.md) made the branch ask for its release, and cmod wait while a person has it open. Both stay.
- [An agent goes on answering while one of its branches stands at a question](../waiting-branch-gives-way/design.md) holds: an open branch at a question still gives way. Its line that a branch at rest keeps its threads is replaced by this design.

## Overlaps

none

## Plan

1. The tests, red on today's code.
2. The change in `src/mod.tsx`, and the line of `src/CLAUDE.md` that says when a branch is released. After it, a post within 10 minutes finds its branch open.
3. An idle branch gives its threads away, with its test first, and the lines of `src/CLAUDE.md` and `src/Precedent.md` that say when a holder gives way.

## Verification

In `tests/branch-end.test.ts`, with the test clock and no real wait:

- A branch whose turn ended is not released, and is released 10 minutes later. This is red today.
- A branch that ran a second turn 6 minutes after its first is released 10 minutes after the second, and not before. This is red today.
- A branch whose mods reload 4 minutes after its turn is released 6 minutes later. This is red today.
- A branch that never got a message is still released 10 minutes after its start.
- A branch with background work, with mail on its way, or with a turn open is still not released.
- A label and a reply in the thread of an idle branch are refused until the writer reads the thread, and go through after it. This is red after step 2. In the thread of a branch with background work they stay refused after the read.
- Each test there that expects a release at the end of a turn expects it 10 minutes later.

## Done when

- `bun run check` passes with these tests, and the suite is not slower.
- In a throwaway agent with branches on a real cmod, a second message within 10 minutes reaches the process that answered the first, with no start in its mail record.
- There, another branch's reply in a thread the idle branch holds goes through after one read, and the first branch's next reply there is refused, because the thread is no longer its own.

## Revisions

- 1: the first design.
- 2: an idle branch gives its threads to a session that reads them. Revision 1 locked them for the 10 minutes.
