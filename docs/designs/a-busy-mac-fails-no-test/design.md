# totalrecall's tests give the same answer on a busy Mac

## Request

Jordan, 26 December:

> I want to time everything in processor seconds, not clock seconds. In all proejcts.

- "processor seconds": the time a program works on a processor. "clock seconds" also count each other program that ran meanwhile.
- "time everything": in totalrecall, two places of the tests hold a limit in clock seconds. This design removes both.
- The time that `bun run check` prints is the other part. It has its own work, which waits for the shared way to time.

> Get all agents to see where they time various things in actual seconds (particularly for development feedback) & get them to traige & start threads for approval on how to fix those.

- "development feedback": what an agent waits for before it pushes, so the tests.

> I do NOT want to hear any more excuses that "the mac is overloaded". Shit should be fast & not accumulate.

- A test that fails only because the Mac is busy gives an agent that excuse. After this one, neither place can.

## Related requests

none

## Problem

An agent changes totalrecall and runs its tests. On a busy Mac some fail while the code is right, so the agent runs them again or looks for a fault that is not there.

On 26 December `bun run test` in the project's root ran 3 times on the same good code. 5, 7, and 8 of the 485 tests failed. Two of the runs worked for 16 and 17 processor seconds, where the mod's own tests need 2.5.

### Cause

1. A test that passes alone fails in a run on a busy Mac, and the failures name 5,000 ms.
2. The root's test settings name no folder, so Bun takes every test file below it. The project's own limit of 10 minutes does not reach the program's tests there.
3. The test of a cmod call that never answers proves that the call ends by timing it with the clock. Its result says already that the call ended.

**Root cause:** the tests use the clock to decide that something hangs. On a computer that many agents share, waiting for a processor looks the same as hanging.

**Also causes:** nothing else here. Every test of the mod and the program was searched for a comparison with a time.

**Proof:** on a copy with both changes, `bun run test` passes with 215 tests in 2.5 processor seconds, and the program's 270 tests pass.

**Decided by:** the totalrecall orchestrator

## Why

An agent trusts the first run of the tests, and looks for a fault only when there is one.

## Goal

none

## Current state

`bun run check` runs each suite in its own folder and passes. `bun run test` in the root runs both suites in one process, and some tests fail. One test of the program fails when its small program needs more than 4 clock seconds to start and end.

## Solution

The root's tests are the mod's own. The test of a call that never answers checks that the call ends, and no longer how soon.

## User's perspective

- An agent runs `bun run test` in the root and gets the answer for the mod, on a quiet Mac and on a busy one.
- It runs the program's tests in `cli/`, as `bun run check` does today.
- A test that hangs still ends, at the project's limit of 10 minutes.
- `bun run check` keeps every test it runs today.

## UX

1. An agent changes the mod on a Mac where many other agents work.
2. It runs `bun run test`. 215 tests pass.
3. It breaks something. The test for it fails, and no other one does.

No UX.md changes.

## Architecture

```diff
  the root
  └── bunfig.toml
+       the tests are in tests/
        a test ends after 10 minutes             as today
  cli/
  ├── bunfig.toml                                as today
  └── tests/senders.test.ts
        a call that never answers fails, and its program ends
-       within 4 clock seconds
```

The fault today is that the root claims tests that belong to the program. Each package has its own test folder and its own settings, so each runs its own tests.

1. **One Precedent?** Yes, Bun's own test settings, whose `root` names the folder of a package's tests.
2. **Does it still hold?** Yes. No Module's Precedent speaks of tests.
3. **From first principles:** a test needs to know whether something ended, and a limit far above any real wait to stop what never ends. The 10 minutes are that limit.
4. **Does today's Architecture support it?** Yes. The mod and the program are two packages already.
5. **One call per action?** Yes. `bun run test` runs the tests of the package it stands in, and `bun run check` runs all.

### How the tests do it

- `bunfig.toml` in the root gets `root = "tests"` under `[test]`. `cmod check` reads the same line to find the mod's tests.
- `cli/tests/senders.test.ts` loses its start time and the comparison with 4,000 ms. The test reads the program's output to its end, so a call that never ends still holds the test until its limit. A run with the call's limit taken out showed that: the test did not pass.

### What it costs

`bun run test` in the root works for 2.5 processor seconds, where it worked for 16 to 17. `bun run check` costs what it cost.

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

Designs: none

Other projects: dotfiles decides how all projects time their work. This design needs nothing from it.

## Overlaps

none

## Verification

- `bun run test` in the root: 215 tests pass, and none of the program's run. Today it runs 485, and some fail.
- `bun run --cwd cli test`: 270 tests pass.
- With the time limit of the cmod call taken out of `cli/src/senders.ts`, the test of a call that never answers does not pass.
- `bun run check` runs the same number of tests as before.

## Done when

- The checks above hold, and `bun run test` passes 3 times in a row on a busy Mac.

## Revisions

- 1: the first design.
