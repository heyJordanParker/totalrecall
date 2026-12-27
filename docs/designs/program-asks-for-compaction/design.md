# A full session compacts at the end of the turn that filled it

## Request

None from the maintainer. The review of the project found it: 7 of 19 full sessions did not compact when they had to.

## Related requests

The maintainer, 26 December:

> I do NOT want to hear any more excuses that "the mac is overloaded".

So a count that fails on a busy computer is no answer.

The maintainer, 27 December, on revision 2:

> why the f*ck would we have a window of 1M tokens? we should compact far sooner?

> also why is a uniichat context growing to such absurd side? don't we refresh the context to a fixed size every turn?

The limit goes from about 3,200,000 characters to 1,000,000, and no longer follows the window. What Claude itself reads inside a long turn is another size with another cause, so it has [its own design](../long-turn-compacts-sooner/design.md).

## Problem

A person or an agent works for days in one session. Claude Code uploads the whole conversation at every step, pictures included, so a long one starts each step late. A session with recall therefore compacts once its conversation passes 800,000 tokens.

On 26 December cmod's web UI passed that limit at 17:30 UTC, then stood idle for 23 minutes, and did not compact. From 18:20 to 18:50 its median step waited 4.1 to 4.5 seconds. After it compacted, a step waited 0.6.

From 04:00 to 22:00 UTC that day, 19 turns ended past 850,000 tokens. 12 were compacted within a minute, and 7 were not.

### Cause

1. The mod looks at the size only once a turn has ended. It reads the conversation back from cmod, adds it up, and then asks cmod to compact.
2. **Four of the 7 were asked for too late.** The next message came 2 to 67 seconds after the turn. Claude Code takes a message before a command, so the compaction waited for the next turn's end.
3. **Three of the 7 were never asked for.** Claude Code had compacted in the middle of a turn, and the mod counted only from the next turn on.

**Root cause:** the mod works out a session's size itself, after the turn, from what it reads back. The first version decided that. The program is handed the whole conversation with every request, and knows its size while the turn still runs.

**Also causes:** "A long session with recall never compacts when the Mac is busy", where the same reading back was too slow to end.

**Proof:** [evidence.md](evidence.md)

**Decided by:** the totalrecall orchestrator

## Why

The longest sessions are the ones a person uses most, and each step there starts sooner.

## Goal

none

## Current state

A session past its limit compacts only when the mod counted right, and when no message came in the seconds after the turn.

## Solution

The program measures the conversation in each request it rewrites. While that is past the limit, it asks cmod to compact the session. cmod does so when the turn ends, before the next message. The mod counts and asks nothing.

## Ways

| What has to be true | The program asks during the turn | The mod asks the program just before the turn ends | The mod counts from where the context opens |
| --- | --- | --- | --- |
| A session past the limit compacts at that turn's end | yes | yes | no |
| Also after a turn that failed | yes | no | yes |
| Also on a busy computer | yes | no | no |
| A turn the person stopped is followed by no compaction | yes | yes | yes |
| A lost compaction is asked for again | yes | yes | yes |
| No step and no turn's end waits for it | yes | no | yes |

- **The mod asks just before the end:** every turn's end waits for the program, and cmod's `beforeTurnEnd` never runs for a failed turn.
- **The mod counts from where the context opens:** it still asks after the turn, which lost 4 of the 7.

## User's perspective

- A long session compacts at the end of the turn that filled it, also when the next message comes at once.
- A message they typed into Claude Code while it wrote its answer still goes first, as today. The session compacts after that one turn, because Claude Code refuses a compaction while such a message waits. Messages that come through cmod wait for the compaction.
- A session compacts about three times as often as at 800,000 tokens. Its view and its history stay the same, so the next turn reads what it reads today.

## UX

An agent's turn reads ten pictures and passes the limit. Its answer comes, the session compacts, and the message sent right after the answer starts the next turn in the new context. The person does nothing.

No `UX.md` changes.

## Architecture

```diff
  a session with recall, at each step of a turn
  ├── oneclaude hands the program the request     as today
  ├── the program rewrites it                     as today
+ └── past 1,000,000 characters                   the program asks cmod to compact the session
  at the end of the turn
- ├── the mod reads the new messages back, and adds them to its count
- ├── past 80% of the window, and not asked in the last 11 minutes, it asks cmod to compact
  ├── cmod compacts, before the next message      as today
  └── the mod hands over the chat's view          as today
```

- **The program** holds the limit, and nothing about any session. Each request says how large it is now.
- **cmod** holds the one fact that a session has to compact after its turn.
- **The mod** gives the new context its opening, the chat's view, as today.

The fault: a fact the program is handed at each step was worked out a second time in another process, after the moment it was needed.

1. **One Precedent?** Yes, UniiChat, whose turn always starts from the view. The compaction is how Claude Code gets there. Without recall, Claude Code takes the size from its requests too, while the turn runs.
2. **Does it still hold?** Yes.
3. **From first principles:** the work needs one number, the size of what is uploaded, at the time of the upload. The request is that number.
4. **Does today's Architecture support it?** Yes. The program already calls cmod's sessions on every computer.
5. **One call per action?** Yes, `compact`.

### How the program does it

- `Filter` adds up the JSON length of a request's messages, and stops as soon as it passes the limit. It does so for each main request to `/v1/messages`, a branch's too, and not for a compaction's own.
- Past the limit it calls `cmod/Sessions` `compact` for the session the request names, as `app+totalrecall`. The request goes on at once. A call that fails is logged.
- It keeps no record of having asked. cmod holds one wish to compact for each session, so ten steps past the limit make one compaction. After a lost one, the next step asks again, and the wait of 11 minutes goes.
- A turn the person stopped leaves the wish for the next turn that ends. A call that lands just after Esc compacts nothing, because Claude Code refuses it, and the next step asks again.
- An answer that itself passes the limit counts from the next turn's first step.

### Why the limit is one number

The limit is for Claude Code's copy. Claude never reads its earlier turns, so the model's window, which the old limit followed, is no measure for it. The characters are. A compaction after every turn would need no limit, but each one holds the next message for 2 to 6 seconds and misses more of the cache.

What Claude reads inside a turn is no part of this design. [evidence.md](evidence.md) has the numbers.

No data and no file moves. No Decision is added.

## The program, `cli/`

### Capabilities

```diff
  - A person or an agent can bring past Claude Code and Codex chats into the history.
  - A person or an agent can bring a Claude.ai or ChatGPT export into the history.
  - A person or an agent can see what an import will bring in before it runs.
  - A person or an agent can leave out chats from before a day.
  - A person or an agent can bring in what Claude's tools did, beside what was said.
  - A person or an agent can bring in what is new since the last import.
+ - A person can work on without the session's context ever filling up.
```

### Precedent

UniiChat, as today.

### API

None change:

- `totalrecall import [--since <day>] [--tools] [--yes] [<export>…]`: brings past chats in.
- `totalrecall import --help`: prints the flags.
- `totalrecall serve`: keeps the chat, for cmod to run.
- `totalrecall/Filter`: writes each recall turn's request, for oneclaude.
- `totalrecall/Threads`: decides who writes in a thread, and which branch gets a mail.
  - `decide(call)`: the Board's answer, for cmod.
  - `route(mail, newBranch)`: the session that gets it, for the mod.
  - `release(session)`: gives up its names, for the mod.

### Depends on

cmod, now also to compact a session, and the mod's types

## The mod, `src/`

### Capabilities

One line moves to the program:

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
- - A person can work on without the session's context ever filling up.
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
```

### Precedent

UniiChat, as today.

### API

None change:

- `/totalrecall`: turns recall on or off in a session, and sets where its history lives.
- An agent file's recall settings: the recall that agent's sessions start with.
- `totalrecall/Recall`: whether a session has recall, its scope, and whether it is branched, for other mods.
- `src/protocol.ts`: the types the mod and the `totalrecall` program share.

### Depends on

cmod, oneclaude, and `cli/`, now also for when a session compacts

### What goes

`COMPACT_AT`, `ASK_AGAIN_MS`, `Counted`, `countFrom`, `countNow`, and the part of the turn-end listener that asks. The listener still restarts a branch's 10 minutes.

## Related work

Decisions: [Recall knows no harness or client](../../architecture/decisions/0003-recall-knows-no-harness-or-client.md). The program asks cmod, and cmod asks the harness.

Designs:

- [The count of each message once](../size-counted-once/design.md), and [the second request after 11 minutes](../compaction-asked-again/design.md), are replaced.
- [A stopped turn compacts nothing](../stopped-turn-compacts-nothing/design.md) keeps its outcome, which cmod and Claude Code now provide.
- [A long turn compacts sooner](../long-turn-compacts-sooner/design.md) limits what Claude reads inside a turn. Each works without the other.
- [A branch compacts too](../branches-compact-too/design.md) stays.

Other projects: none

## Overlaps

The size of a conversation stood in the mod and in each request. The request owns it now.

## Verification

In `cli/tests/filter.test.ts`, with a fake in place of cmod:

- A request whose messages pass the limit asks to compact its session before the turn's last reply. A smaller one asks for nothing. Red today.
- A context that opens in the middle of a turn, and that this turn fills, asks. Red today.
- A branch's request names the branch. A subagent's request, a compaction's own, and a token count ask for nothing.
- An ask that fails is logged, the request still goes out, and the next step asks again.

In `tests/`, the mod's tests about counting go. One says that the end of a turn reads no message and asks for no compaction. The test of a branch's 10 minutes stays.

## Done when

- `bun run check` passes with these tests, and the suite is not slower.
- Before the release, a throwaway session with recall is filled past the limit with pictures. A message sent right after the answer gets its answer in the new context.

## Revisions

- 1: the first design.
- 2: a message typed while Claude answers, tried in Claude Code. The Solution is the same.
- 3: the limit is 1,000,000 characters, and what grows inside a turn is told apart from the copy.
- 4: the size inside a turn has its own design.
