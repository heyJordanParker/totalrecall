# A message to an agent with branches asks cmod nothing about the running turn

## Problem

A person writes to an agent with branches, and totalrecall decides which of its sessions gets the message. For a message about a thread the main session works on, it asks cmod up to twice whether that session has a turn open. On this Mac those calls took 0.1 to 9 seconds on average, by session, since each session last loaded its plugins. A person expects a message to be sent within 0.25 seconds.

This is the only question left that is asked again for a post in a Board thread. What recall the agent has, and whether this session is a branch, are each asked once and kept.

It is the smaller part of the wait. In 229 messages to agents without branches, where totalrecall asks nothing for a message, 19% still took it over 0.25 seconds. cmod-claude-code's listener, which only reads the message's text, took over 0.25 seconds for 18% of the same messages. That part is the wait for the session itself, and is not part of this work.

## The mod, `src/`

### Capabilities

None change.

### Precedent

UniiChat, as today. It knows whether its own turn runs, and asks nobody.

### API changes

None. In `src/mod.tsx`, `openTurn` answers from what the session's own events said:

- `sessions.current.onTurnStart` keeps the turn, and `onTurnEnd` drops it.
- After a load in the middle of a turn no event has come yet, so the first message asks cmod once, and the answer is kept.

### Depends on

As today.

## Overlaps

None.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes, nothing is added.
2. **Does each Module's Precedent still hold?** Yes.
3. **From first principles:** the session's own events already tell each start and end of its turn, so a question repeats them.
4. **Does today's Architecture support that?** Yes. cmod sends both events to the mod.
5. **One call per action?** Yes.

**What it costs:** nothing. It removes up to two calls for each message.

## Verification

1. `bun test tests/mail.test.ts`: with a `turns` call that never answers, a message about a thread the main session works on joins its running turn as a note. It fails before the change.
2. A test loads the mod in the middle of a turn. The first such message joins the turn, and the second one asks cmod nothing.
3. `bun run check` passes.

## Done when

- A message about a thread the main session works on is decided with no call to cmod: check 1.
- A plugin reload in the middle of a turn changes no decision: check 2.
