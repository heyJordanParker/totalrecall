# A test run of totalrecall leaves nothing in the computer's temporary folder

## Request

None from the maintainer on totalrecall itself. The dotfiles project found that the tests of ten projects fill the Mac's temporary folder, and asks each for its own fix.

## Related requests

The maintainer, 26 December:

> I want to time everything in processor seconds, not clock seconds. In all proejcts.

> Shit should be fast & not accumulate.

The first sets how the cost below is counted. The second is the limit this work meets: a test run leaves nothing behind.

## Problem

An agent starts a small Bun program in the Mac's temporary folder. It works for 0.32 processor seconds there, and for 0.03 in an empty folder, because Bun lists the whole folder. The folder holds 208,907 entries that tests left. About 4,400 are totalrecall's, and about 590 of those came in one day.

### Cause

1. A run of the program's tests leaves 8 folders, 6 named `histories-` and 2 named `totalrecall-`. The mod's tests leave none.
2. `cli/tests/histories.test.ts` and `cli/tests/folds.test.ts` make folders and never delete them. The other files delete theirs in an `afterEach` or `afterAll`, which a stopped run never reaches, so 159 folders named `totalrecall-cache-` stand there too.

**Root cause:** nobody decided where a test run keeps its files, so each test file uses the computer's folder and is trusted to clean up for itself.

**Also causes:** the same leftovers in the other nine projects. Each has its own ask.

**Proof:** on a copy, the program's 270 tests left 8 folders in an empty temporary folder. With the change below they left none, and all 270 passed.

**Decided by:** the totalrecall orchestrator

## Why

Programs start fast on the Mac, and its disk does not fill, however often agents run totalrecall's tests.

## Goal

none

## Current state

Each run of the check adds 8 folders to the Mac's temporary folder, and a stopped run adds more.

## Solution

Each test process gets one folder of its own, as its temporary folder. It deletes that folder when its tests end or it is stopped. The next run deletes the folder of a process that was killed.

## User's perspective

- An agent runs the check as today, and it leaves nothing.
- No test is dropped, loosened, or run less often.
- A test author makes a folder with `mkdtempSync(join(tmpdir(), ...))` as today, and deletes nothing.

## UX

1. An agent runs `bun run check`, or one test file alone.
2. It ends, or the agent stops it.
3. The Mac's temporary folder holds what it held before.

No UX.md changes.

## Architecture

```diff
  bunfig.toml, cli/bunfig.toml     name what each test file loads first
+   tests/run-folder.ts            loaded before tests/time-limit.ts
    tests/time-limit.ts
+ tests/run-folder.ts              read by the mod's tests and the program's
+   deletes each totalrecall-run-<process id>- folder whose process is gone
+   makes totalrecall-run-<its own process id>-<random>, and sets it as TMPDIR
+   deletes it after the file's tests, and on SIGINT, SIGTERM, and SIGHUP, and leaves TMPDIR on it
  cli/tests/*.ts
-   delete their own folders in afterEach and afterAll
```

- **A process that already runs inside such a folder makes none.** A test that starts Bun again then writes into the folder of its run.
- **The deletes in the single tests go**, because the run's delete does their work. They stand in the `branches`, `chat`, `filter`, `import`, `restart`, and `senders` tests, and in `replay.ts`. Each `afterEach` keeps what else it does, such as setting the clock back. A delete that is part of what a test checks stays, such as the two index files in `chat.test.ts`.
- **`TMPDIR` keeps naming the deleted folder until the process exits.** A test that ran into its time limit goes on after the delete. With `TMPDIR` set back, it writes into the computer's folder. Bun gives each test file the `TMPDIR` the run started with, so the next file in the same process still makes its own folder.
- **A process id that belongs to another user's program counts as alive**, so its folder stays.

Bun loads the file once for each test file, so 18 times in one run of the program's tests. Each time lists the temporary folder. That takes 0.24 processor seconds while the folder holds its 208,907 entries, so about 4.4 a run on top of about 27 for the whole check. It goes to nearly nothing as the projects delete their old entries, which the same request asks of each.

1. **One Precedent?** Yes, the test run folder of our project constructor, `test/support/run-folder.ts` there, which has left nothing since.
2. **Does it still hold?** Yes. No Module's Precedent speaks of tests.
3. **From first principles:** one place knows every file of a run, and one delete removes it.
4. **Does today's Architecture support it?** Yes. Both suites already load one shared file first.
5. **One call per action?** Yes, `tmpdir()`.

No Decision is added.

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

Designs: [A totalrecall test that hangs ends after 2 minutes](../a-hanging-test-ends-in-two-minutes/design.md) owns the other file both suites load first. A worker whose run was killed while its test hangs ends by that limit, and deletes its folder then.

Other projects: none

## Overlaps

none

## Verification

A trial on a copy, each run with an empty folder as `TMPDIR`, left this:

- The mod's 215 tests, the program's 270, and `histories.test.ts` alone: nothing.
- A run whose test sends SIGTERM or SIGINT, to the whole suite or to one file alone: nothing.
- One file alone that ends by SIGKILL: one folder, which the next run deleted.

A small test that keeps making folders after its limit left one folder in each of 6 runs with `TMPDIR` set back, and none in 6 runs without that. Without it, both suites again passed with 215 and 270 tests, and left nothing.

A new test, `cli/tests/run-folder.test.ts`, starts `bun test` on a small written test file with an empty `TMPDIR`, and checks four ends: a whole run, a run stopped by SIGTERM, a run after one that was killed, and a run whose test goes on making folders after its time limit. It has to give its inner run a `TMPDIR` that is no run folder.

## Done when

- `bun run check` exits 0 with the 215 and 270 tests of today and the new ones, and an empty folder given as `TMPDIR` holds no entry of a totalrecall test after it.
- The new tests fail without `tests/run-folder.ts` in `cli/bunfig.toml`.
- `git grep -n rmSync cli/tests` shows only deletes that a test checks.
- The Mac's temporary folder holds no `histories-` folder, and no `totalrecall-` folder that a test made.

## Revisions

- 1: the first design.
- 2: `TMPDIR` stays on the deleted folder, so a test that goes on after its limit leaves nothing. The dotfiles project reported it, and a trial showed it.
