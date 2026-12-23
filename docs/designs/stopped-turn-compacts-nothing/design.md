# A stopped turn starts no compaction

## Problem

A person presses Esc to stop a turn and type something else. cmod tells no mod about such a stop today, and its next fix does. total recall would then take the stop for a finished turn, and compact a session past 80% of its context while the person types.

The cause is one listener. It runs at each end of a turn and never reads why the turn ended.

## The totalrecall mod, `src/`

### Capabilities

none

### Precedent

UniiChat, as today. Claude Code's own automatic compaction also runs as part of a turn that goes on, never after a stop.

### API changes

None.

### Depends on

cmod, as today. `Turn.reason` is in the version total recall already needs.

## Overlaps

The copy that stays open after its answer changes the same listener, in its part for branches. That part stays as that design has it: a stopped branch is released too, and stays while a person has it open.

## UX changes

none

## Architecture

1. **One Precedent?** Yes, as today.
2. **Does it still hold?** Yes.
3. **From first principles:** a stop hands the session back to the person, so nothing starts by itself after it.
4. **Does today's Architecture support it?** Yes. The turn carries its `reason`.
5. **One simple call?** Yes, one condition.

```diff title="src/mod.tsx, the listener that compacts"
       release(isMain)
-      if (chat() === null) return
+      if (turn.reason === 'stopped' || chat() === null) return
```

- **A failed turn still compacts,** because a full context can be why it failed.
- **The next answered turn compacts the session,** so its context still never fills up.
- **A stopped turn still gives up what it held,** because `release(isMain)` runs first.

**Undo:** revert the commit and release.

## Verification

`bun run check`, with one new test in `tests/summaries.test.ts`: a session past 80% whose turn is stopped is not compacted, and is compacted once after its next answered turn. It fails on today's `main`.

## Done when

- The test above passes.

## Revisions

1. The first design.
