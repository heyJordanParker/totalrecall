# totalrecall compacts and imports through cmod's own calls

This follows the decision that recall knows no harness and no client. It covers only what cmod already answers. The parts of a request wait for cmod's design.

## Problem

In a harness other than Claude Code, a long session with recall would never compact, because the mod types Claude Code's `/compact`. An import would record each session as one of Claude Code's. Both are read from the code, because no second harness exists yet.

## The mod, `src/`

### Capabilities

None change. "A person can work on without the session's context ever filling up" then holds in any harness.

### Precedent

UniiChat, as today.

### API changes

None. The call at the end of a turn changes:

```diff title="src/mod.tsx, onTurnEnd"
- await commands.run('compact')
+ await sessions.current.compact()
```

### Depends on

As today. cmod answers `compact` through the adapter of the session's harness.

## The program, `cli/`

### Capabilities

None change.

### Precedent

UniiChat, as today.

### API changes

None. The key of an imported session takes its harness from cmod's list of sessions:

```diff title="cli/src/import.ts"
- key: `claude-code:${session.id}`
+ key: `${session.harness}:${session.id}`
```

`Imports.has` and the two places that skip a session the chat already logged compare the session's id alone, because an id belongs to one session whatever harness runs it.

### Depends on

As today.

## Overlaps

None.

## UX changes

None. The list still says `Claude Code` for its sessions. A session of another harness stands under that harness's id.

## Architecture

1. **One Precedent?** Yes, nothing is added.
2. **Does each Module's Precedent still hold?** Yes.
3. **From first principles:** the harness runs a session, so it knows how to compact it and what it is called.
4. **Does today's Architecture support that?** Yes. cmod has both.
5. **One call per action?** Yes.

A session of Claude Code keeps the key it has, `claude-code:<id>`, so nothing is imported twice.

**What it costs:** nothing in time. `compact` runs the same command in Claude Code.

## Verification

1. `bun test tests/summaries.test.ts`: a session past 80% of its window calls `sessions.current.compact()` once, and runs no command. It fails before the change.
2. `cd cli && command bun test tests/import.test.ts`: a session of another harness gets that harness in its key, and one imported before under `claude-code:` is not imported again. The first fails before the change.
3. A throwaway session with recall, with a window made small, compacts and goes on from the chat's view.
4. `bun run check` passes.

## Done when

- A long session with recall compacts through cmod: checks 1 and 3.
- An import records the harness of each session: check 2.

## Revisions

1. The first version.
