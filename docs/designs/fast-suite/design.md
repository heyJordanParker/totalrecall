# The full test suite ends in under 90 seconds on a busy Mac

## Problem

An agent that changes totalrecall runs every check after a change and before each push. Run one after another, the three commands take 288 s on the maintainer's Mac: `cmod check` 125 s, `tsc` 4 s, and `bun test` in `cli/` 159 s. The limit is 90 s, until the suite is faster still. How many runs a day that is, is unknown.

What makes it slow, measured at a load average of 210 to 350 on 12 cores:

- **Each process waits for a core.** A loop that needs 24 ms of processor time took 383 ms, so one process got a sixteenth of a core. Waits cost little beside that: a 1 ms sleep took 2.6 ms, and a synced write 0.06 ms. So the time of a run is the processor time of its longest process, times that wait.
- **Everything runs in one process, one command after another.** All 335 tests in one process took 181 s.
- **One test is 68 s of those 181 s, and another 33 s.** Both replay a chat through a fake Anthropic cache. The first needs 13.3 s of processor time in one piece, so no number of processes makes it shorter.
- **A quarter of that test is the fake cache itself.** For every request it writes out and hashes the whole conversation again.
- **`cmod check` runs its steps one after another, and its 132 tests in one process.** It needs 7.8 s of processor time and took 142 s, as every step waits for a core anew.
- **Tests fail because the Mac is slow.** Bun stops a test after 5 s. In two trials at a load of 400 to 540, 4 tests in each run failed on that limit alone, and one failed on its own limit of 30 s in a third.

## The totalrecall program, `cli/`

### Capabilities

None change. These lines stay as they are:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.

### Precedent

UniiChat, as today. The tests run as cmod's own do, with `bun test --parallel`.

### API changes

None.

### Depends on

As today.

## The totalrecall mod, `src/`

### Capabilities

None change. Its eleven lines stay as they are, as this design touches only its tests.

### Precedent

UniiChat, as today.

### API changes

None.

### Depends on

- cmod: `cmod check`, which will run a mod's test files side by side, and will run at the same time the steps that do not need each other. A task in cmod's channel asks for both.

## Overlaps

`cmod check` runs the mod's tests, and cmod owns it. This design changes nothing in cmod, and does not go around it.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes. Bun's own parallel test runner, as cmod and cmod-claude-code use it.
2. **Does each Module's Precedent still hold?** Yes. No product code changes.
3. **From first principles:** every test has to run, each needs its processor time, and one process gets a small share of a busy Mac. So the work has to be split into pieces of like size, and no piece may do work that proves nothing.
4. **Does today's Architecture support that?** No. The tests sit in one file for the mod and one for the cache, and Bun splits work only between files.

**One command runs the whole suite.** `bun run check` in the repository's root runs two parts side by side with `bun run --parallel`, and fails when either fails:

```diff lang="json" title="package.json"
+    "check": "bun run --parallel check:mod check:program",
+    "check:mod": "cmod check && bun run --cwd cli check",
+    "check:program": "bun run --cwd cli test",
     "test": "bun test"
```

```diff lang="json" title="cli/package.json"
     "check": "tsc --noEmit",
-    "test": "bun test"
+    "test": "bun test --parallel=4"
```

`tsc` for `cli/` runs after `cmod check`, because it reads the types `cmod check` writes.

**The mod's one test file is split by what it covers,** into 6 files, with the helpers they share in `tests/kit.ts`: recall and its settings, summaries and compaction, how mail and posts reach a branch, which branch holds a thread, how a branch ends, and the filter's states. No test changes. Each file calls the kit's `cleanUp` after each of its tests, because Bun runs a hook set in a shared file only for the first test file of a process.

**The fake cache keeps a prefix tree.** Each block is a branch under the block before it, as Anthropic's cache is a cache of prefixes. A block the tree holds is found by its text, so it is not written out and hashed again. It reports the same numbers as today's in both long tests, to the tenth of a percent it prints.

**The cache tests get a file each,** with the fake cache and the replay in `cli/tests/replay.ts`.

**The one long replay becomes two shorter ones.** Today one conversation runs over 3,000 messages. Each request reads the whole conversation again, so its cost grows with the square of its length.

| | Today | Will be |
| --- | --- | --- |
| Turns | one replay of 3,000 messages | two replays of 1,500 messages |
| The chat under them | empty at the start | empty in one, 750 imported messages in the other |
| Processor time of each | 13.3 s | 4.0 s and 4.5 s |

The import test goes from 6,000 messages to 3,000, and from 5.5 s of processor time to 2.6 s. Its cost grows evenly with its length.

The shorter tests prove what the long ones prove. I broke the program in four ways, and ran each size on it:

| The fault | A replay of 3,000 | A replay of 1,500 | 1,500 after an import | An import of 6,000 | An import of 3,000 |
| --- | --- | --- | --- | --- | --- |
| A summary's cache mark sits on its last block, which changes | fails, 61.8% read | fails, 62.9% | fails, 68.8% | not run | fails, 78.3% |
| Summaries with one prefix do not wait for the first to write it | passes, 96.6% | passes, 96.7% | fails, 91.6% | fails, 80.5% | fails, 79.8% |
| A turn's cache mark ignores messages with no summary | passes | passes | passes | not run | not run |
| A turn asks for a cache of 5 minutes | passes | passes | not run | not run | not run |

The suite finds the same two faults before and after. No size of the replay finds the last two, and this design leaves that as it is.

**A test has 10 minutes, in place of 5 seconds.** A preload file sets that limit for both folders, and the limits in the test files go. A test that hangs still fails with its name. Bun keeps that limit for every file only when each file runs apart, as `--parallel` does. In one plain process the later files keep 5 seconds. So all of the mod's tests get it once `cmod check` runs their files side by side. The slowest test of any trial took 163 s, at a load of 405 to 486 and at twice its new size, so a slow Mac does not reach the limit.

**Agents run the one command,** because the files they read name it:

```diff title=".agents/agents/totalrecall-orchestrator.md"
-- The gates, run from the repository root: `cmod check`, [...] then `bun test` in `cli/`.
+- The gate, run from the repository root: `bun run check`. It runs `cmod check`, the types,
+  and every test, side by side.
```

```diff title=".claude/CLAUDE.md"
-- `tsc` reads `.claude-plugin/types/`, which `cmod check` writes, so run it first.
+- `bun run check` is every check, before each push. `tsc` reads `.claude-plugin/types/`,
+  which `cmod check` writes.
```

**What it costs:** about 12 processes at once for under a minute, in place of 1 for five minutes. The long tests together need 11.1 s of processor time in place of 19.6 s.

**What stays:** the time still follows the Mac's load. The trials below ran at a load of 239 to 281. Within the same hour the load reached 543. The design before this one took 77 s at a load of 313 to 341, and 205 to 259 s at 358 to 543. This one is not measured above 281.

**Undo:** revert the commit. Nothing outside the tests changes.

## Verification

Four trials of this whole design, three of them in a row, in a scratch copy. The scratch copy of cmod runs the test files in 4 processes, and the steps after the metadata checks at the same time:

| Load average, start to end | The program's tests | `cmod check` | Whole suite |
| --- | --- | --- | --- |
| 249 to 270 | 39 s | 28 s | 39 s |
| 251 to 266 | 38 s | 38 s | 44 s |
| 266 to 281 | 40 s | 35 s | 42 s |
| 281 to 262 | 32 s | 29 s | 33 s |

Each run passed 336 tests, 204 of the program and 132 of the mod, with 14 checks passed and none failed.

The build checks:

1. `bun run check`, three times in a row, each with its load average.
2. The count of tests that pass, and a list of today's test names against the new one: every name of today is there, and the replay after an import is new.
3. The first two faults of the table, each put into the program for one run: the suite fails.
4. A test that sleeps 6 s passes in both folders. A test that never ends fails with its name, with the limit set to 1 s for that run. Both are then deleted.
5. One run at a load above 400, when the Mac has one, with its time posted whatever it is.

## Done when

- `bun run check` ends in under 90 s on the maintainer's Mac while the other agents work, three times in a row. This needs a cmod that does both things asked of it.
- At least 336 tests pass: the 335 of today, where two replays take the place of one.
- The suite fails on the first two faults of the table.
- A test that takes 6 s passes, and a test that hangs fails with its name.
- The two files agents read name `bun run check` as the one gate.

## Revisions

1. The first design.
2. No names of people and threads, as the repository is public.
3. Smaller pieces and side-by-side steps in `cmod check`, which halve the time. A hung test fails after 10 minutes. The agents' files name the one command.
4. As built: `bun test` stays a script of the root, `cli/` keeps its own two commands, each test file cleans up after itself, and the time limit needs each file apart.
