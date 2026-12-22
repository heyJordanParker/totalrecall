# A session keeps the recall it was set to, through any stall

Version: 0.11.1.

## Problem

Jordan force quit cmod at about #time:2026-12-22T11:36Z and his sessions came back without their agent
settings. In jarvis's session he then ran `/totalrecall` by hand. At least 8 sessions logged a failed
recall change that hour.

The setting was saved each time. Applying it is what failed, for these reasons in `src/mod.tsx`:

- **The footer starts empty.** A session that had recall shows none until its first try ends, though
  oneclaude still holds its filter. Claude has no `zoom` or `date`, and `/compact` skips the chat's view.
- **A try waits up to four times in a row:** for the agent's file, cmod's record, the chat's computer, and
  oneclaude. Each wait can last cmod's 30 s limit.
- **A try that already waited 30 s waits again,** up to 30 s more, before the next one.
- **A try that got no answer counts as refused.** oneclaude may still take it, so the footer can show a
  recall the session no longer has.
- **`/totalrecall` runs beside a retry.** Its own failure is never tried again.

Source: Jordan, 12-22, quoted in #th_lbfr2qplimr6.

## The totalrecall mod, src/

### Capabilities

No line changes. These two hold again after a stall:

- A person can turn recall on or off in one session.
- A person can set the recall an agent's sessions start with in that agent's file.

### Precedent

```diff title="src/Precedent.md"
 The mod copies UniiChat: https://github.com/VictorTaelin/uniichat.
+- Deviation: one loop compares the recall a session should have with the filter oneclaude saved, and acts
+  until they match, as a Kubernetes controller does <- cmod and oneclaude can stall
```

In our projects, anyhost's placement does the same: its `Precedent.md` copies Kubernetes' desired state, and
its `reconcileNow` runs one pass at a time. The code is not shared, because anyhost compares claims between
computers.

### API changes

None. `totalrecall/Recall`'s `state()` answers the recall in the filter the pool last took, and `null` when it
took none.

### Depends on

- cmod, for the session's entry and its agent's settings.
- oneclaude 0.15.0, for the filter and for `oneclaude/Filters`, planned in #th_vm3yva5zq2be. It has to answer
  two lists, which its revision 2 does not do yet:
  - `saved`: the filters oneclaude keeps for this session and brings to the pool itself
  - `taken`: the filters in the last record the pool answered with 200. A status ask that fails leaves it as it is
  - `Change` comes each time either list changes. A refused filter leaves `saved`
- `cli/`, the program the filter reaches.

This release waits for 0.15.0. `saved` tells the loop a filter is on its way, and `taken` keeps the footer true.

## Overlaps

- **The recall a session should have** is in cmod: the session's `totalrecall` entry over its agent's file.
  The mod works it out at each pass and stores no copy.
- **Bringing a saved filter to the pool** is oneclaude's.
- **The recall a session has** is oneclaude's `taken`. The mod reads it and stores no copy, so its own `applied`,
  `isBranched`, `history`, `isOn`, and `memory.recall` go.
- **The footer** is cmod-claude-code's. It draws `state()` and decides nothing.

## UX changes

```diff title="src/UX.md"
 ## Run `/totalrecall`
-Sees: a reply that says whether recall is on, and which history the session uses
+Sees: a reply that says whether recall is on, and which history the session uses. When the pool does not
+  have the change after 10 s, a reply that the choice is saved and applies as soon as it does
```

```diff title="/totalrecall with no words, while the footer shows no recall and the session is set to project"
-  sets the recall of the agent's file, or global when it has none, and can lose the recall the person set
+  keeps project, and replies that it is set and applies as soon as the pool has it
```

```diff title="The footer"
-  shows the last recall the session confirmed, also when the pool may have taken another since
+  shows the recall in the filter the pool last took, and none until the pool took one
```

The footer and the command stay together. `/totalrecall` with no words always asks for the opposite of what
the footer shows:

| The session is set to | The footer shows | `/totalrecall` with no words |
| --- | --- | --- |
| project | project | sets it to off |
| project | nothing yet | keeps project, and says it is on its way |
| off | project still | keeps off, and says it is on its way |
| off | nothing | sets the recall of the agent's file, or global |

```diff title="zoom, date, and /compact in a session set to have recall"
-  missing, or on the wrong history, until the first change applies
+  work from the start, on the history the session is set to
```

10 s is Nielsen's limit for keeping a person's attention on a reply.

## Architecture

### Each fact, its store, its one writer

| Fact | Store | Writer | After a kill of cmod | After a wipe of the Mac |
| --- | --- | --- | --- | --- |
| the session's own choice | cmod, the session's `totalrecall` entry | `/totalrecall`, or a branch's parent at its start | stays | comes back with cmod's record, #th_d6ejx74gt74p |
| the agent's setting | the agent's file, in git | its owner | stays | comes back with the repository |
| the filter the session asked for, `saved` | oneclaude's session state | oneclaude, on `addFilter`, `removeFilter`, and a refusal | stays | the loop adds it again |
| the filter the pool last took, `taken`, which the footer shows | oneclaude's memory | oneclaude, on the pool's 200 | empty until the pool's first 200 | the loop adds it again |
| the loop: `idle`, `trying`, `waiting` | memory | the loop | `setup` starts it | `setup` starts it |

Only the first two have to survive: the loop makes the rest. The first depends on
#th_d6ejx74gt74p: today a session can wake with an empty entry, #th_w74mtmexi23p. This Plan can ship before
it, and the wipe check runs once both have shipped.

### Every event in each state of the loop

Each pass works out the filter the session should have, and compares it with `saved`. When they match, the pass
ends in `idle` and calls nothing. When they differ, it calls `addFilter` or `removeFilter`, and compares again
when the call ends, however it ends.

| Event | `idle` | `trying` | `waiting` |
| --- | --- | --- | --- |
| the wanted recall may have changed: `setup`, SessionStart, entry, agent file, `/totalrecall` | `trying` | one more pass follows | `trying`, timer stopped |
| oneclaude's `Change` | `trying` | nothing, as the pass compares at its end | nothing, as the timer brings the next pass |
| the pass ends, and `saved` matches | | `idle` | |
| the pass ends, and `saved` does not match: a refusal, or no answer from cmod or oneclaude | | `waiting` 1, 2, 4, 8, 16, then 30 s | |
| the timer ends | | | `trying` |
| the session or mod stops | gone, `setup` starts it | the same | the same |

An empty cell cannot happen: only `trying` has a pass that ends, and only `waiting` has a timer.

- **oneclaude alone delivers.** A call that passes 30 s with the filter in `saved` ends in `idle`, and `taken`
  changes when the stall ends. The loop calls again only for a filter oneclaude lacks, after a rest.
- **A refusal cannot spin.** It takes the filter out of `saved`, and its `Change` does not shorten the wait.
- **The footer follows `taken`, not the loop.** `Change` redraws it, in every state.
- **Only one pass runs at a time.**
- **A pass asks for everything it lacks at once,** and keeps what answered for the next pass. It waits at
  most 30 s before oneclaude, not 90.

### What stays as it is

While the pool lacks the filter, turns go on with the session's own context. While the pool has it and
totalrecall's program is down, turns also do, by the filter's `failOpen`. No prompt waits on a dead program.

## Verification

1. `bun test tests/mod.test.ts`: one test for each filled cell of the loop's table, and one for each row of the
   table of `/totalrecall` with no words.
2. **The failure Jordan hit:** in the same file, a fake oneclaude takes `addFilter` and never answers, once with
   the filter in `saved` and once without.
   - With it, the mod makes no second call, and the footer shows recall when `taken` has it.
   - Without it, the next call comes after the rest, and the footer shows nothing until `taken` has it.
   - In both, `/totalrecall` typed during the wait leaves the session set to project.
3. **oneclaude stalled, live:** a test instance with its own pool, the pool under SIGSTOP.
   - A session with `recall: project` starts, and its footer shows no recall. After SIGCONT it shows `recall project`.
   - A session that showed `recall project` before the stall shows it throughout.
4. **cmod stalled, live:** the same with that instance's `cmod serve` under SIGSTOP.
5. **Every session Jordan has open:** kill cmod, in the same run as check 5 of #th_d6ejx74gt74p, so his
   sessions stop once and not twice, at a time he agrees to.
6. **The wipe:** check 3 of #th_d6ejx74gt74p, comparing each session's recall too.

In checks 3 and 4, each time the footer shows recall, the program's log has the session's next request, so the
footer is compared with what ran.

## Done when

- A session that starts while oneclaude or cmod is stalled has its recall once they answer, with nobody
  setting it again: checks 3 and 4.
- The footer never shows a recall the pool did not take: checks 2 to 4 find no request that skipped the
  program while the footer showed recall.
- `/totalrecall` typed at an empty footer never turns recall off: checks 1 and 2.
- After check 5, every session's footer shows the recall it showed before, and nobody ran `/totalrecall`.
- After check 6, the same sessions show the same recall on the wiped computer.
