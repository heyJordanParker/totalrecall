# A totalrecall test that hangs ends after 2 minutes

## Request

None from the maintainer. A review of how the check is timed found it, and the shared way to make checks fast, `/optimize`, asks for it: a test that waits for what never comes ends after 2 minutes, and a correct test on a busy computer still passes.

## Related requests

The maintainer, 26 December:

> I do NOT want to hear any more excuses that "the mac is overloaded". Shit should be fast & not accumulate.

## Problem

An agent changes totalrecall, and one test now waits for something that never comes. `bun run check` says so only after 10 minutes. On 26 December a trial of such a test ran into the time limit of the agent's own command first, so the agent never saw which test hung.

### Cause

1. The check stays silent while a test hangs, because each test may run for 10 minutes.
2. `tests/time-limit.ts` sets those 10 minutes for the mod and the program. They came with the check of 23 December, in place of Bun's 5 seconds, so that a busy computer stops no correct test.

**Root cause:** the limit was picked to be far above any real test, and nobody measured how long the slowest one takes.

**Also causes:** nothing else here. No test of the mod or the program sets a limit of its own.

**Proof:** on a copy with 2 minutes and one test in each suite that never ends, `bun run check` fails after 138 seconds and names both. All 485 other tests pass in that run, at a load of 260.

**Decided by:** the totalrecall orchestrator

## Why

An agent learns in one command which test its change made hang.

## Goal

none

## Current state

A hanging test holds `bun run check` for 10 minutes.

## Solution

Each test may run for 2 minutes.

## User's perspective

- An agent whose change makes a test hang sees its name about 2 minutes after it starts the check.
- A correct test on a busy Mac passes, as today.
- The check runs every test it runs today, once.

## UX

1. An agent makes a change, and runs `bun run check`.
2. After about 2 minutes the check fails, with "this test timed out after 120000ms" under the name of the test.

No UX.md changes.

## Architecture

```diff
  tests/time-limit.ts     read by the mod's tests and the program's
-   a test ends after 10 minutes
+   a test ends after 2 minutes
```

**There is no short first limit with a second run.** `/optimize` describes that way for a runner that stops tests after a few seconds. Here 5 correct tests of the program took from 8.6 to 39.2 clock seconds at a load of 350, because they replay thousands of messages. A limit of 5 seconds would stop them in every such run, and run their files twice. The second run would end a hanging test after the same 2 minutes.

1. **One Precedent?** Yes, Bun's own time limit for a test.
2. **Does it still hold?** Yes. No Module's Precedent speaks of tests.
3. **From first principles:** a limit has to stand above the slowest correct test, and below what an agent's command waits for. The slowest took 39.2 seconds, and a whole check by hand has 2 minutes.
4. **Does today's Architecture support it?** Yes. One file holds the limit of both suites.
5. **One call per action?** Yes, `bun run check`.

No time or load is added. No data and no file moves. No Decision is added.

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

- cmod
- oneclaude
- `cli/`, the `totalrecall` program

## The program, `cli/`

### Capabilities

None change. These are all of them:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.
- A person or an agent can bring in what is new since the last import.

### Precedent

UniiChat, with the deviations in `cli/Precedent.md`. None change.

### API

None change. These are all of them:

- `totalrecall import [--since <day>] [--tools] [--yes] [<export>…]`: brings past chats in.
- `totalrecall import --help`: prints the flags.
- `totalrecall serve`: keeps the chat, for cmod to run.
- `totalrecall/Filter`: writes each recall turn's request, for oneclaude.

### Depends on

- cmod
- the mod, `src/`

## Related work

Decisions: none

Designs: [totalrecall's tests give the same answer on a busy Mac](../a-busy-mac-fails-no-test/design.md) names the 10 minutes as the limit that ends a hanging test. This design makes them 2.

Other projects: none

## Overlaps

none

## Verification

- On a copy with one test in `tests/` and one in `cli/tests/` that never end, `bun run check` exits 1 in under 3 minutes and names both.
- On the change alone, `bun run check` exits 0 with 215 and 270 tests, at a load of 200 or more.

## Done when

- The checks above hold.

## Revisions

- 1: the first design.
