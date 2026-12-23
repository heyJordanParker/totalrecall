# The full test suite ends in under 90 seconds on a busy Mac

## Problem

> TESTS TAKE LESS THAN 2 F*CKING MINUTES. THE FULL F*CKING SUITES. TESTS ARE HOW AGENTS ITERATE ON F*CKING SHIT. NOT A F*CKING ONE-HOUR CHECK TO RUN ON DEPLOY.
>
> FIX THE ROOT F*CKING PROBLEMS.
> <cite>Jordan, 12-23</cite>

An agent that changes totalrecall runs every check after a change and before each push. Run one after another, the three commands take 288 s on Jordan's Mac: `cmod check` 125 s, `tsc` 4 s, and `bun test` in `cli/` 159 s. The limit is 90 s, until the suite is faster still. How many runs a day that is, is unknown.

What makes it slow, measured at a load average of 210 to 350 on 12 cores:

- **Each process waits for a core.** A loop that needs 24 ms of processor time took 383 ms, so one process got a sixteenth of a core. Waits cost little beside that: a 1 ms sleep took 2.6 ms, and a synced write 0.06 ms. So the time of a run is the processor time of its longest process, times that wait.
- **Everything runs in one process, one command after another.** All 335 tests in one process took 181 s.
- **One test is 68 s of those 181 s, and another 33 s.** Both replay a chat through a fake Anthropic cache. The first needs 13.3 s of processor time in one piece, so no number of processes makes it shorter.
- **A quarter of that test is the fake cache itself.** For every request it writes out and hashes the whole conversation again.
- **`cmod check` runs its 132 tests in one process too,** for 84 s of 138 s.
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

- cmod: `cmod check`, which will run a mod's test files side by side. cmod's thread #th_z4khtlh3ew6o holds that.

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
-    "test": "bun test"
+    "check": "bun run --parallel check:mod check:program",
+    "check:mod": "cmod check && tsc --noEmit -p cli",
+    "check:program": "cd cli && bun test --parallel=4"
```

`tsc` for `cli/` runs after `cmod check`, because it reads the types `cmod check` writes.

**The mod's one test file is split by what it covers,** into 6 files, with the helpers they share in `tests/kit.ts`: recall and its settings, summaries and compaction, how mail and posts reach a branch, which branch holds a thread, how a branch ends, and the filter's states. No test changes.

**The fake cache keeps a prefix tree.** Each block is a branch under the block before it, as Anthropic's cache is a cache of prefixes. A block the tree holds is found by its text, so it is not written out and hashed again. It reports the same numbers as today's in both long tests, to the tenth of a percent it prints.

**The cache tests get a file each,** with the fake cache and the replay in `cli/tests/replay.ts`.

**The one long replay becomes two shorter ones.** Today one conversation runs over 3,000 messages. Each request reads the whole conversation again, so its cost grows with the square of its length.

| | Today | Will be |
| --- | --- | --- |
| Turns | one replay of 3,000 messages | two replays of 1,500 messages |
| The chat under them | empty at the start | empty in one, 750 imported messages in the other |
| Processor time of each | 13.3 s | 4.0 s and 4.5 s |

The import test stays at its 6,000 messages. At 5.5 s it is then the longest piece.

The shorter replays prove what the long one proves. I broke the program in four ways, and ran each size on it:

| The fault | One replay of 3,000 | A replay of 1,500 | 1,500 after an import | The import test |
| --- | --- | --- | --- | --- |
| A summary's cache mark sits on its last block, which changes | fails, 61.8% read | fails, 62.9% | fails, 68.8% | not run |
| Summaries with one prefix do not wait for the first to write it | passes, 96.6% | passes, 96.7% | fails, 91.6% | fails, 80.5% |
| A turn's cache mark ignores messages with no summary | passes | passes | passes | not run |
| A turn asks for a cache of 5 minutes | passes | passes | not run | not run |

So the suite loses no fault it finds today. No size of the replay finds the last two, and this design leaves that as it is.

**No test has a time limit.** A preload file sets Bun's limit to none, for both folders, and the limits in the test files go. A slow Mac then makes a run longer, and never red.

**What it costs:** up to 8 test processes at once for about a minute, in place of 1 for five minutes. The two long tests together need 14.0 s of processor time in place of 19.6 s.

**What stays:**

- The time still depends on the Mac's load. At a load of 340 the whole suite took 77 s. In a trial at 360 to 430, before the second replay became smaller, it took 205 s. #th_ludvlnqeag7f holds the load itself.
- `cmod check` is then the longest part, and 30 s of it builds the release and loads it into Claude Code. Those steps are cmod's.

**Undo:** revert the commit. Nothing outside the tests changes.

## Verification

One trial of this whole design in a scratch copy, with a scratch copy of cmod that runs a mod's tests in 4 processes, at a load of 313 to 341:

| Part | Ends after | Result |
| --- | --- | --- |
| the program's tests | 45 s | 204 pass, 0 fail |
| `cmod check`, with the mod's 132 tests | 69 s | 14 passed, 0 failed, 4 skipped |
| `tsc` for `cli/` | 77 s | no error |

The build checks:

1. `bun run check`, three times in a row, each with its load average.
2. The count of tests that pass, and a list of today's test names against the new one: only the long replay's name is gone, and two take its place.
3. The first two faults of the table, each put into the program for one run: the suite fails.
4. A test that sleeps 6 s passes in both folders, and is then deleted.

## Done when

- `bun run check` ends in under 90 s on Jordan's Mac while the other agents work, three times in a row. This needs a cmod with #th_z4khtlh3ew6o.
- At least 336 tests pass: the 335 of today, where two replays take the place of one.
- The suite fails on the first two faults of the table.
- A slow Mac fails no test: a test that takes 6 s passes.

## Revisions

1. The first design.
