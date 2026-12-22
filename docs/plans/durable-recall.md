# A session keeps the recall it was set to, through any stall

Version: 0.11.1.

## Problem

Jordan force quit cmod at about #time:2026-12-22T11:36Z and his sessions came back without their agent
settings. In jarvis's session he then ran `/totalrecall` by hand. At least 8 sessions logged a failed
recall change that hour.

The setting was saved each time. Applying it is what failed, for five reasons in `src/mod.tsx`:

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
+- Deviation: one loop compares the recall a session should have with the one oneclaude holds, and tries
+  until they match, as a Kubernetes controller does with `spec` and `status` <- cmod and oneclaude can stall
```

### API changes

None. `totalrecall/Recall`'s `state()` answers `null` while it is unknown what oneclaude holds.

### Depends on

- cmod, for the session's entry, its agent's settings, and the mod's session state.
- oneclaude, which keeps the filter with the session, through its own restart and a resume.
  - Its `addFilter` answers as added when the pool does not answer, and when an equal filter is still being
    sent. #th_bjsuxxwiy7e6 asks it to tell those apart. This release waits for that, because without it a
    confirmed filter may not be running.
- `cli/`, the program the filter reaches.

## Overlaps

- **The recall a session should have** is in cmod: the session's `totalrecall` entry over its agent's file.
  The mod works it out at each try and stores no copy.
- **The recall a session has** is oneclaude's filter. The mod's `held` is a copy, written only from
  oneclaude's answer.
- **The footer** is cmod-claude-code's. It draws `state()` and decides nothing.
- **A session that wakes with an empty entry** has lost its setting in cmod, #th_w74mtmexi23p. The Plan in
  #th_d6ejx74gt74p fixes that. This Plan needs no part of it, and can ship first.

## UX changes

```diff title="src/UX.md"
 ## Run `/totalrecall`
-Sees: a reply that says whether recall is on, and which history the session uses
+Sees: a reply that says whether recall is on, and which history the session uses. When oneclaude has not
+  answered after 10 s, a reply that the choice is saved and applies as soon as it does
```

```diff title="The footer, after a restart during a stall"
-  no recall, until the first try ends
+  the recall oneclaude last confirmed, from the start
```

10 s is Nielsen's limit for keeping a person's attention on a reply.

## Architecture

### Each fact, its store, its one writer

| Fact | Store | Writer | Changes on |
| --- | --- | --- | --- |
| the session's own choice | cmod, the session's `totalrecall` entry | `/totalrecall`; a branch's parent, at its start | the command, a branch's start |
| the agent's setting | the agent's file | its owner | an edit |
| `held`: the scope and filter oneclaude confirmed, `off`, or `unknown` | the mod's session state, in the transcript | the loop | the table below |
| the loop: `idle`, `trying`, or `waiting` | memory. `setup` starts it again | the loop | the table below |
| the footer's recall, the history `zoom` reads, whether `/compact` uses the view | nowhere. Read from `held` | none | `held` |

`held` replaces `applied`, `isBranched`, `history`, `isOn`, and `memory.recall`, which hold parts of it today.

### Every event in each state of the loop

A trigger is `setup`, SessionStart, a changed entry, a changed agent file, or `/totalrecall`.

| Event | `idle` | `trying` | `waiting` |
| --- | --- | --- | --- |
| a trigger | `trying` | stays, and one more try follows | `trying`, timer stopped |
| oneclaude confirms that the pool has it | cannot happen | `held` is what was sent, then `idle` | cannot happen |
| oneclaude or cmod refuses | cannot happen | `held` unchanged, then `waiting` 1, 2, 4, 8, 16, then 30 s | cannot happen |
| oneclaude does not answer in 30 s | cannot happen | see below, then `trying` at once | cannot happen |
| cmod does not answer in 30 s | cannot happen | `held` unchanged, then `trying` at once | cannot happen |
| the timer ends | cannot happen | cannot happen | `trying` |
| the session or mod stops | `setup` starts over from `held` | the same | the same |

- **No answer from oneclaude:** `held` stays when the filter sent equals it, because either outcome is the
  same. Otherwise it is `unknown`, and the footer shows nothing until a try is confirmed.
- **A pool that does not answer** counts as no answer from oneclaude.
- **Only one try runs at a time,** so a late answer to an old try cannot follow a newer one. oneclaude
  applies a session's changes in the order it gets them.
- **A try asks for everything it lacks at once,** and keeps what answered for the next try. It waits at
  most 30 s before oneclaude, not 90.
- **`/totalrecall` is a trigger like the others.** With no words it turns off what the session should have,
  not what it has, so running it during a stall does not flip the wrong way.
- **The first start on this version** finds no `held`, and waits for its first try, as every start does today.

### What stays as it is

While recall is not applied, turns go on with the session's own context. While oneclaude holds the filter
and totalrecall's program is down, the footer shows recall, and turns also go on with the session's own
context. The filter's `failOpen` does that, so no prompt waits on a dead program.

## Verification

1. `bun test tests/mod.test.ts`: one test for each pair of the second table that can happen, and one for
   each bullet below it.
2. A test session with `recall: project`, restarted while `cmod serve` is under SIGSTOP on a test instance:
   the footer shows `recall project` from the start. After SIGCONT, `zoom` answers from that history.
3. The same session, set from `project` to `local` during the stop: the footer shows no recall, then
   `recall local` after SIGCONT, with nobody typing anything.
4. Live, with every session Jordan has open, in the same run as check 5 of #th_d6ejx74gt74p, so his
   sessions stop once and not twice. It runs only at a time he agrees to.

## Done when

- After check 4, every session's footer shows the recall it showed before, and nobody ran `/totalrecall`.
- `cmod log totalrecall` shows no session whose last recall entry is a failed change.
