# A session waits 30 seconds for recall, not 120

Thread: #th_5qemswxkhind. It fixes the wait that oneclaude's #th_owahuadqo5c3 brings to a session while totalrecall's program is down.

## Problem

oneclaude's next version waits for totalrecall's program while it restarts, for as long as `timeoutSeconds` allows. totalrecall sets 120. Each step of a turn sends its own request, so while the program stays down, a turn of 30 steps takes an hour longer. The person sees a session that no longer moves. Today the same turn goes on at once, without recall.

The program stayed down for 45 minutes on 18 December. Every other time in the 8 days to 23 December, the program and cmod's were back within 33 seconds.

Source: Jarvis in #th_5qemswxkhind, and the Constraint there that a session still gets an answer while the program stays down.

### Cause

`SETTLE_SECONDS` in `src/mod.tsx` is 120, oneclaude's highest limit. It was set while a turn could wait for summaries. Since 0.12.5 a turn waits for none, and nobody lowered it.

Measured on dev-nbg-1, where the pool and the chat are:

| What the limit has to cover | Measured |
| --- | --- |
| The program or cmod is down | 129 times in 8 days: 127 for at most 12.2 s, one for 32.7 s, one for 45 minutes |
| The program starts | 1 s until it holds the chat |
| The program answers | The longest answer to any call through `cmod serve`, other calls included, was under 23 s in 858 of the 865 minutes it reported since 0.12.5. The other 7 lie between 08:17 and 08:37 local time on 23 December, while `cmod serve` itself was slow. |
| An answer that took 120 s | 36 times in oneclaude's log before 0.12.5, and never since |

30 seconds covers a restart and, apart from it, the slowest answer.

## The mod, `src/`

### Capabilities

None change.

### Precedent

UniiChat, as today.

### API changes

None. The filter the mod gives oneclaude changes:

```diff title="src/mod.tsx, filterOf"
- timeoutSeconds: SETTLE_SECONDS   (120)
+ timeoutSeconds: 30
```

The answer to a compaction keeps its own 120 seconds. Without it, Claude Code summarizes the session itself.

### Depends on

As today.

## Overlaps

How oneclaude waits is oneclaude's. Whether a session that has waited once while the program is down waits again at its next step is asked there.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes, nothing is added.
2. **Does each Module's Precedent still hold?** Yes.
3. **From first principles:** the limit needs the time of a restart and of the slowest answer. Both are measured above.
4. **Does today's Architecture support that?** Yes. One constant served two waits with different reasons, so each gets its own.
5. **One call per action?** Unchanged.

**What it costs:** while the program stays down, each step waits 30 seconds, in place of 120. A request whose answer takes over 30 seconds sends the session's whole conversation. That includes one that meets both a restart and a slow answer.

**Open sessions:** oneclaude keeps the limit with each session's filter. The mod compares the whole saved filter with the one it wants, `timeoutSeconds` included, so a session gets 30 when it loads the new version. The release already reloads every session with recall.

`cli/CLAUDE.md` names the 120 seconds, so that line changes with it.

## Verification

1. `bun test tests/recall.test.ts tests/filter-states.test.ts`: the filter holds `timeoutSeconds: 30`, and a session whose saved filter differs only in its 120 adds its filter again. Both fail with the 120 of today.
2. `bun run check` passes.

## Done when

- A session with recall gives oneclaude a limit of 30 seconds, also when it saved 120 before: check 1.
- A compaction still waits up to 120 seconds for the chat's view: its tests pass in check 2.

## Revisions

1. The first design.
2. Counts the slow minutes right: 7, not 6.
