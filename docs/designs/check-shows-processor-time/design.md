# totalrecall's check shows how long it worked, in processor seconds

## Request

The maintainer, 26 December:

> I want to time everything in processor seconds, not clock seconds. In all proejcts.

- "processor seconds": the time a program works on a processor. "clock seconds" also count each other program that ran meanwhile.
- "time everything": `bun run check` prints only clock seconds. This design adds the processor seconds of each of its two parts.
- `/benchmark` holds the shared way: `bash -c 'time -p <command>'`, where `user` plus `sys` is the work.

> Get all agents to see where they time various things in actual seconds (particularly for development feedback) & get them to traige & start threads for approval on how to fix those.

- "development feedback": what an agent waits for before it pushes, so this check.

> I do NOT want to hear any more excuses that "the mac is overloaded". Shit should be fast & not accumulate.

- With the work printed at each run, a check that got slower shows it at any load.

## Related requests

The maintainer asked how every project can time and record its checks, and that proposal waits for him. This design adds no record and no command, so it stands beside any answer to it.

## Problem

An agent that waits for `bun run check` can't tell slow tests from a busy Mac. On 26 December the program's 270 tests worked for 20 and 21 processor seconds in two runs, and the check said 52 and 66 seconds.

### Cause

1. An agent reports the check's time, and it changes with the load while the code stays the same.
2. The check prints no processor time, and the limit it was built for named no unit.

**Root cause:** totalrecall measures its check with the clock, because the shared instructions it followed named no unit.

**Also causes:** the same in every project, which the shared instructions fixed.

**Proof:** `time -p` around those runs.

**Decided by:** the totalrecall orchestrator, on the way to time that `/benchmark` names

## Why

An agent sees at once whether its change made the check slower, and removes the cause.

## Goal

none

## Current state

`bun run check` runs the mod's checks and the program's tests side by side. It ends with the clock seconds of each.

## Solution

Each part of the check runs under `time -p`, so it ends with its processor seconds.

## User's perspective

- An agent reads how long each part worked, `user` plus `sys`, with no second command.
- `real` stays beside it, because the agent waits through that time too.
- The check runs the same tests, at the same time, and fails as before.

## UX

1. An agent changes the program and runs `bun run check` on a busy Mac.
2. The program's part ends with `real 41.91`, `user 10.60`, and `sys 8.32`.
3. It adds the last two, 18.9, and compares them with the 18 to 21 of earlier runs. Its change added no work. `real` also holds the check's waits, so a jump there is checked the way `/benchmark` tells a wait from the queue for a processor.

No UX.md changes.

## Architecture

```diff
  package.json
    check            runs both parts side by side              as today
    check:mod        cmod check, then the program's types
+                    under time -p
    check:program    the program's tests
+                    under time -p
```

The fault today is that the only time printed is the clock's.

1. **One Precedent?** Yes, the `time` of POSIX, which `/benchmark` names for every project.
2. **Does it still hold?** Yes. No Module's Precedent speaks of checks.
3. **From first principles:** an agent needs the work of its own check. The system counts it for each program, so nothing is stored.
4. **Does today's Architecture support it?** Yes. The two parts are two scripts already.
5. **One call per action?** Yes. `bun run check` stays the one command.

### How the scripts do it

- `check:mod` is `bash -c 'time -p (cmod check && bun run --cwd cli check)'`.
- `check:program` is `bash -c 'time -p bun run --cwd cli test'`.

`bash -c` is the form `/benchmark` names, and it works the same on every computer: the plain `sh` of a Linux computer may have no `time`. `time -p` hands on the exit code of its command.

`cmod check` has some work done by `cmod serve`, a server that other programs use too. `time` can't count that work, so the number of `check:mod` leaves it out.

### What it costs

Nothing an agent waits for. In a run on a copy the mod's part worked for 8.8 processor seconds and the program's for 18.9.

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

Designs: [the tests that a busy Mac fails](../a-busy-mac-fails-no-test/design.md) took the clock out of the tests. This one adds the processor's time to what the check prints.

Other projects: none

## Overlaps

none

## Verification

- `bun run check` exits 0 and prints `user` and `sys` once for `check:mod` and once for `check:program`. Today it prints neither.
- With one test of the mod broken, `bun run check` exits 1, and `check:mod` prints its time all the same.
- It runs 215 mod tests, 270 program tests, and 15 checks, as today.

## Done when

- The checks above hold.

## Revisions

- 1: the first design.
