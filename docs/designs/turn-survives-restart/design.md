# A running turn keeps its view when the program restarts

## Problem

The person pays for it on every restart of the program. On 23 December the program was back after 10 seconds, and 8 sessions that were in the middle of a turn wrote 1,459,974 tokens to the cache again on their next step, between 93,352 and 307,569 each. The program started 25 times from 22 to 23 December.

The filter keeps the view a running turn started with in memory only. After a restart, the turn's next step finds none and builds a new one from the chat as it stands then. A script that restarts the filter between two steps of one turn shows it:

- **Without a restart**, the second step sends the same first message as the first step.
- **With one**, the view before the turn also holds the turn's own prompt, tool call, and result. So everything from the view on misses the cache, and the agent reads its own turn twice.

Source: the restart for release 0.12.13, read for the 97% cache goal.

## The program, `cli/`

### Capabilities

None change.

### Precedent

UniiChat, as today. It runs its turns itself, in one process, so a restart ends its turn. Here Claude Code runs the turn, and the turn outlives the program. That difference is the mod's first deviation today.

### API changes

None. `Sessions`, which already keeps each session's `.keys` and `.logged` files, gets the running turn as a third:

```diff title="cli/src/sessions.ts"
  keys(history)            keep(history, keys, from)
  logged(history)          log(history, key)
+ turn(history)            the running turn it saved, or undefined
+ keepTurn(history, turn)  saves it, or removes it when turn is undefined
```

### Depends on

As today.

## Overlaps

None. The view of a turn stays the filter's. `Sessions` only stores it.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes. The file is one more of the kind `Sessions` holds.
2. **Does each Module's Precedent still hold?** Yes.
3. **From first principles:** the later steps of a turn need what its first step placed before the turn: the view's lines as they were written, the instructions and lists its branches share, the line on open branches, and the notes added since. All of it is text that was sent once and has to be sent again unchanged. Only the lines' ids would not do, because a line without a summary changes once it gets one.
4. **Does today's Architecture support that?** Yes. The filter holds these in `turns`, `turnBranches`, and `turnOpened`. They become one record of one turn, which it saves and reads back whole.
5. **One call per action?** Yes, one to save and one to read.

**When it is saved:** after the request is built and before it is answered, when the turn is new or gained a note. So a request that went out always has its record.

**When it is read:** when a step finds no turn in memory.

**When it is removed:** when a reply without a tool call ends the turn. The next turn overwrites one that was interrupted.

**What it costs:** one write at the start of a turn, of at most 128,000 bytes of view plus the shared instructions and lists. A step that adds no note writes nothing.

**Left as it is:** a session that gets its own conversation because its past is not summarized yet has no view, so nothing is saved for it.

## Verification

1. `cd cli && command bun test tests/restart.test.ts`: a filter opened again on the same folder in the middle of a turn sends the same system, tools, and first message as before. It covers a session with a shared start, one with open branches and a note, and a message without a summary that gets one during the restart. A turn that ended leaves no saved turn. Each fails before the change, except the last.
2. `bun run check` passes, in under 90 seconds.
3. After the release, the restart it makes is read in oneclaude's request log.

## Done when

- A restart in the middle of a turn changes nothing before the turn's own steps: check 1.
- The agent does not read its own turn twice: check 1.
- Sessions at work read their conversation from the cache on the first step after a restart: check 3.

## Revisions

1. The first design.
