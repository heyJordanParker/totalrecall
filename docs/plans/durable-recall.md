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
- **A filter lost later is never noticed.** Nothing tells the mod when the pool no longer runs it.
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
+- Deviation: one loop compares the recall a session should have with the one the pool runs, on each change
+  of either, and acts until they match, as a Kubernetes controller does <- cmod and oneclaude can stall
```

In our projects, anyhost's placement does the same: `anyhost/Precedent.md` copies Kubernetes' desired state,
and `reconcileNow` in its `cli/src/serve.ts` runs one pass at a time. A search of our repositories for
"reconcil" and "desired state" found no other. The code is not shared, because anyhost compares claims
between computers.

### API changes

None. `totalrecall/Recall`'s `state()` answers `null` unless the pool runs the session's filter.

### Depends on

- cmod, for the session's entry and its agent's settings.
- oneclaude 0.15.0, for the filter and for `oneclaude/Filters`, planned in #th_vm3yva5zq2be:
  - `state()` answers the filters the pool has for this session now
  - `Change` comes each time that answer changes
  - `addFilter` saves the filter at the call, so the filter reaches the pool when a stall ends
- `cli/`, the program the filter reaches.

This release waits for 0.15.0. Without it the footer can only repeat an old answer.

## Overlaps

- **The recall a session should have** is in cmod: the session's `totalrecall` entry over its agent's file.
  The mod works it out at each pass and stores no copy.
- **The recall a session has** is oneclaude's. The mod reads it and stores no copy, so its own `applied`,
  `isBranched`, `history`, `isOn`, and `memory.recall` go.
- **The footer** is cmod-claude-code's. It draws `state()` and decides nothing.

## UX changes

```diff title="src/UX.md"
 ## Run `/totalrecall`
-Sees: a reply that says whether recall is on, and which history the session uses
+Sees: a reply that says whether recall is on, and which history the session uses. When the pool does not
+  have the change after 10 s, a reply that the choice is saved and applies as soon as it does
```

```diff title="/totalrecall with no words, while a change has not applied yet"
-  flips the recall the session has: a session set to project, still without it, is set to project again
+  flips the recall the session is set to: that session is set to off
```

```diff title="The footer"
-  shows the last recall that was confirmed, also after the pool lost it
+  shows recall only while the pool runs it, and no recall while oneclaude has not said
```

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
| the filter the session asked for | oneclaude's session state | oneclaude, on `addFilter` and `removeFilter` | stays | the loop adds it again |
| the filter the pool runs, which the footer shows | the pool | oneclaude | stays, as the pool is no part of cmod | the loop adds it again |
| the loop: `idle`, `trying`, `waiting` | memory | the loop | `setup` starts it | `setup` starts it |

Only the first two have to survive, because the loop makes the rest from them. The first depends on
#th_d6ejx74gt74p: today a session can wake with an empty entry, #th_w74mtmexi23p. This Plan can ship before
it, and the wipe check runs once both have shipped.

### Every event in each state of the loop

Each pass reads both sides. When they match it ends in `idle`. When they differ it adds or removes the filter.

| Event | `idle` | `trying` | `waiting` |
| --- | --- | --- | --- |
| the wanted recall may have changed: `setup`, SessionStart, entry, agent file, `/totalrecall` | `trying` | one more pass follows | `trying`, timer stopped |
| oneclaude's `Change` | `trying` | one more pass follows | `trying`, timer stopped |
| the pool has the filter | | `idle` | |
| oneclaude saved the change, and the pool does not have it yet | | `idle`, and `Change` starts the next pass | |
| a refusal | | `waiting` 1, 2, 4, 8, 16, then 30 s | |
| no answer in cmod's 30 s | | `trying` at once, as it waited already | |
| the timer ends | | | `trying` |
| the session or mod stops | gone, `setup` starts it | the same | the same |

An empty cell cannot happen: only a pass gets an answer, and only `waiting` has a timer.

- **The footer follows the pool, not the loop.** Each change oneclaude reports redraws it, in every state.
- **Only one pass runs at a time,** and oneclaude applies a session's changes in the order it gets them.
- **A pass asks for everything it lacks at once,** and keeps what answered for the next pass. It waits at
  most 30 s before oneclaude, not 90.

### What stays as it is

While the pool lacks the filter, turns go on with the session's own context. While the pool has it and
totalrecall's program is down, turns also do, by the filter's `failOpen`. No prompt waits on a dead program.

## Verification

1. `bun test tests/mod.test.ts`: one test for each filled cell of the second table.
2. **The failure Jordan hit:** in the same file, a fake oneclaude takes `addFilter` and never answers. The
   footer shows no recall past the 30 s, and shows it when the fake answers, with nothing typed.
3. **oneclaude stalled, live:** a test instance with its own pool, the pool under SIGSTOP. A session with
   `recall: project` starts: no recall in the footer. After SIGCONT it shows `recall project`.
4. **cmod stalled, live:** the same with that instance's `cmod serve` under SIGSTOP.
5. **Recall lost while idle, live:** restart that pool with its saved sessions removed. The footer drops
   recall, then shows it again. In checks 3 to 5, each time the footer shows recall, the program's log has
   the session's next request, so the footer is compared with what ran.
6. **Every session Jordan has open:** kill cmod, in the same run as check 5 of #th_d6ejx74gt74p, so his
   sessions stop once and not twice, at a time he agrees to.
7. **The wipe:** check 3 of #th_d6ejx74gt74p, comparing each session's recall too.

## Done when

- A session that starts while oneclaude or cmod is stalled has its recall once they answer, with nobody
  setting it again: checks 3 and 4.
- The footer never shows a recall that is not applied: checks 2 to 5 find no request that skipped the
  program while the footer showed recall.
- After check 6, every session's footer shows the recall it showed before, and nobody ran `/totalrecall`.
- After check 7, the same sessions show the same recall on the wiped computer.
