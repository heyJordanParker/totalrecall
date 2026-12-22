# A session keeps the recall it was set to, through any stall

Version: 0.12.2.

## Problem

Jordan force quit cmod at about #time:2026-12-22T11:36Z and his sessions came back without their agent
settings. In jarvis's session he then ran `/totalrecall` by hand. At least 8 sessions failed
that hour.

The setting was saved each time. Applying it failed, in `src/mod.tsx`:

- **The footer starts empty.** A session that had recall shows none until its first try ends, though
  oneclaude still holds its filter. Claude has no `zoom` or `date`, and `/compact` skips the chat's view.
- **A try waits up to four times in a row:** for the agent's file, cmod's record, the chat's computer, and
  oneclaude. Each wait can last cmod's 30 s limit.
- **A try that already waited 30 s waits again,** up to 30 s more, before the next one.
- **A try that got no answer counts as refused.** cmod holds a call until oneclaude has started. The call can fail
  at 30 s and still run later, so the footer can show a
  recall the session no longer has.
- **`/totalrecall` runs beside a retry.** Its own failure is never tried again.

- **`zoom` and `date` fail while oneclaude is silent.** After a reload the mod learns which history is its own only
  from the filter oneclaude reports. The program that answers both tools is up, the session's setting is known, and
  the tools stay listed in the session, yet every call fails. It happened at #time:2026-12-22T18:14Z.

Source: Jordan, 12-22, in #th_lbfr2qplimr6.

## The totalrecall mod, src/

### Capabilities

None change. These hold again after a stall:

- A person can turn recall on or off in one session.
- A person can set the recall an agent's sessions start with in that agent's file.

### Precedent

```diff title="src/Precedent.md"
 The mod copies UniiChat: https://github.com/VictorTaelin/uniichat.
+- Deviation: one loop compares the recall a session should have with the filter oneclaude saved, and acts
+  until they match, as a Kubernetes controller does <- cmod and oneclaude can stall
```

anyhost's placement does the same: its `reconcileNow` runs one pass at a time.

### API changes

None. `totalrecall/Recall`'s `state()` answers the recall in the filter the pool last took, and `null` when it
took none.

### Depends on

- cmod, for the session's entry and agent.
- oneclaude 0.15.0, for the filter and for `oneclaude/Filters`, in revision 4 of #th_vm3yva5zq2be:
  - `saved`: the filters it keeps for this session and brings to the pool itself. A refused filter leaves it
  - `taken`: the filters in the last record of this session the pool answered with 200
  - `Change`, each time either list changes
- `cli/`, the program the filter reaches.

## Overlaps

- **The recall a session should have** is in cmod: the session's `totalrecall` entry over its agent's file.
  The mod works it out at each pass.
- **Bringing a saved filter to the pool, and the recall a session has,** are oneclaude's `saved` and `taken`. The
  mod's own `applied`, `isBranched`, `history`, `isOn`, `hasTools`, and `memory.recall` go.
- **The footer** is cmod-claude-code's, and draws `state()`.

## UX changes

```diff title="src/UX.md"
 ## Run `/totalrecall`
-Sees: a reply that says whether recall is on, and which history the session uses
+Sees: a reply that says whether recall is on, and which history the session uses. When the pool does not
+  have the change after 1 s, a reply that the choice is saved and applies as soon as it does
```

```diff title="/totalrecall with no words, while the footer shows no recall and the session is set to project"
-  sets the recall of the agent's file, or global when it has none, and can lose the recall the person set
+  keeps project, and replies that it is set and applies as soon as the pool has it
```

```diff title="The footer"
-  shows the last recall the session confirmed, also when the pool may have taken another since
+  shows the recall in the filter the pool last took, also after a quit, with nothing typed. A new session
+  shows none until the pool took its first
```

The pool answers within 26 ms, so 1 s is a stall. `/totalrecall` with no words always asks for the opposite of what the footer shows:

| The session is set to | The footer shows | `/totalrecall` with no words |
| --- | --- | --- |
| project | project | sets it to off |
| project | nothing yet | keeps project, and says it is on its way |
| off | project still | keeps off, and says it is on its way |
| off | nothing | sets the recall of the agent's file, or global |

```diff title="zoom and date in a session set to have recall"
-  missing, or on the wrong history, until the pool answers the first change
+  there once cmod has given the session's setting, whether or not oneclaude or the pool answers
```

```diff title="/compact in a session set to have recall"
-  skips the chat's view until the pool answers the first change
+  starts from the chat's view once oneclaude has saved the filter, whether or not the pool answers
```

## Architecture

### Each fact, its store, its one writer

| Fact | Store | Writer | After a kill of cmod | After a wipe of the Mac |
| --- | --- | --- | --- | --- |
| the session's own choice | cmod, the session's `totalrecall` entry | `/totalrecall`, or a branch's parent at its start | stays | comes back with cmod's record, #th_d6ejx74gt74p |
| the agent's setting | the agent's file, in git | its owner | stays | comes back with the repository |
| the filter the session asked for, `saved` | oneclaude's session state | oneclaude, on `addFilter`, `removeFilter`, and a refusal | stays | the loop adds it again |
| the filter the pool last took, `taken`, which the footer shows | oneclaude's session state, with the session's id | oneclaude, on the pool's 200 | stays, and the post at oneclaude's `setup` confirms it | empty until the 200 of the filter the loop adds again |
| the recall the session should have, `chosen` | memory, worked out from the two rows above | the loop, at each pass, without waiting for oneclaude | the first pass works it out | the same |
| the history `zoom` and `date` read | none: the one in `saved`, else in `taken`, else in `chosen`, and they fail as off when none has one | nobody | the first pass has `chosen` | the same |
| whether `/compact` starts from the chat's view | none: it does while `saved` holds this mod's filter | nobody | `setup` reads `saved` | it does when the loop adds the filter |
| the loop: `idle`, `trying`, `waiting` | memory | the loop | `setup` starts it | `setup` starts it |

This can ship before #th_d6ejx74gt74p. Until then a session can wake with an empty entry (#th_w74mtmexi23p).

**After a force quit, an idle session shows its recall with nobody typing.** Once oneclaude has started, the mod
reads `taken` and the footer draws it. oneclaude's `setup` posts the record, as `start` in its `src/mod.tsx` does today, and the
pool's 200 confirms it. If that gets no answer, the next status brings it again.

**Off** after recall saves this mod's filter in the form that strips the tools from each request, as today. That
form counts as no recall in the footer, the tools, and `/compact`.

**`zoom` and `date` need no filter.** The program answers them from the history's name alone. `saved` and `taken` come
first, because the view in Claude's requests numbers the messages of that history.

**`/compact` still needs it.** The filter is what logs a turn into the chat. Without it, the chat's view would replace
turns the chat never got.

### Every event in each state of the loop

Each pass compares the filter the session should have with `saved`. When they differ, it calls `addFilter` or
`removeFilter`, and compares again when the call ends, however it ends.

| Event | `idle` | `trying` | `waiting` |
| --- | --- | --- | --- |
| the wanted recall may have changed: `setup`, SessionStart, entry, agent file, `/totalrecall` | `trying` | one more pass follows | `trying`, timer stopped |
| oneclaude's `Change` | `trying` | nothing, as the pass compares at its end | nothing, as the timer brings the next pass |
| the pass ends, and `saved` matches | | `idle` | |
| the pass ends, and `saved` does not match: a refusal, or no answer from cmod or oneclaude | | `waiting` 1, 2, 4, 8, 16, then 30 s | |
| the timer ends | | | `trying` |
| the session or mod stops | gone, `setup` starts it | the same | the same |

- **oneclaude alone delivers.** A call that passes 30 s with the filter in `saved` ends in `idle`, and `taken`
  changes when the stall ends. The loop calls again only for a filter oneclaude lacks, after a rest.
  A call that failed before oneclaude started saved nothing, so it comes again.
- **A refusal cannot spin.** It takes the filter out of `saved`, and its `Change` does not shorten the wait.
- **The footer follows `taken`, and `/compact` follows `saved`.** `Change` updates both, in every state.
- **A pass asks for everything it lacks at once,** so it waits at most 30 s before oneclaude, not 90.

### What stays as it is

While the pool lacks the filter, or has it and totalrecall's program is down (`failOpen`), turns go on with the
session's own context. A session that already had recall keeps the chat's view, as the pool still has its filter. A new
session that starts in the stall has no view until the stall ends, and its `zoom` works.

## Verification

1. `bun test tests/mod.test.ts`: one test for each filled cell of the loop's table, and one for each row of the
   table of `/totalrecall` with no words.
2. **The failure Jordan hit:** in the same file, a fake oneclaude takes `addFilter` and never answers, once with
   the filter in `saved` and once without.
   - With it, the mod makes no second call, and the footer shows recall when `taken` has it.
   - Without it, the next call comes after the rest.
   - In both, `zoom` and `date` answer during the wait, on the history the session is set to.
   - They answer too while oneclaude's `state()` never answers, and while it fails, and the footer shows no recall.
   - `/compact` in that wait leaves the compaction to Claude Code.
   - A session set to off gets neither tool.
   - In both, `/totalrecall` typed during the wait replies after 1 s and keeps project.
   - The mod restarts at each state of the loop, with `taken` set and nothing typed: the footer shows it, and
     the tools read the history in `saved`, else in `taken`.
3. **oneclaude stalled, live:** a test instance with its own pool, the pool under SIGSTOP.
   - A session with `recall: project` starts, and its footer shows no recall. After SIGCONT it shows `recall project`.
   - A session that showed `recall project` before the stall shows it throughout.
   - A `zoom` call answers in both sessions during the stall, also after a reload of the second one.
4. **cmod stalled, live:** the same with that instance's `cmod serve` under SIGSTOP.
5. **A force quit with as many sessions as Jordan runs:** the check starts them all in the test instance of checks 3 and 4,
   kills that instance's cmod, and types in none of them. It never touches a session it did not start.
6. **The wipe:** check 3 of #th_d6ejx74gt74p, comparing each session's recall too.

In checks 3 and 4, the program's log has to hold a request for each time the footer shows recall.

## Done when

- A session that starts during a stall has its recall once it ends, with nothing typed: checks 3 and 4.
- The footer never shows a recall the pool did not take: checks 2 to 4.
- `zoom` answers while oneclaude is silent, in a session set to have recall: checks 2 and 3.
- `/totalrecall` typed at an empty footer never turns recall off: checks 1 and 2.
- After check 5, every test session's footer shows the recall it showed before, idle ones too, with nothing typed.
- After check 6, the same sessions show the same recall on the wiped computer.
