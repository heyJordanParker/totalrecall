# A task's report starts a turn in an agent with branches

## Problem

An agent that works in branches starts a task and does not get its report until something else starts a turn in its main session. The project manager started the 4-hour retro, and four of its reports wait since 23 December, 17:34 UTC. The retro also posts on the Board, so nothing was lost. A task that reports only to its session has no second way.

cmod sends a task's report as a prompt. The mod turns it into a note for each branched session, and a note starts no turn. The next prompts of that session all go to its branches, so none carries the note. About 185 reports to agents without branches went as prompts, and none of them waits.

The note dates from 0.7.0, when a branch was a task of its agent, and its report only repeated what the chat already held. A branch now starts with `asAgent`, and cmod's docs say such a session "answers nobody when it ends". So each report that arrives today is from a task the agent wanted answered.

Source: cmod serve, mail 72416.

## The mod, `src/`

### Capabilities

None change. This one is held again: "A person can talk to an agent as one agent, however many branches it runs."

### Precedent

As today. A Durable Object wakes for each event it gets.

### API changes

None. The report stays as cmod sent it:

```diff title="src/mod.tsx, beforeMail"
- if (typeof mail.task === 'string') return mail.type === Prompt ? { type: Note } : undefined
+ if (typeof mail.task === 'string') return undefined
```

### Depends on

As today.

## Overlaps

None. How a prompt reaches a session that is in a turn is cmod's.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes, a special case goes.
2. **Does each Module's Precedent still hold?** Yes.
3. **From first principles:** the session that started a task needs its answer once, idle or not. A prompt does that.
4. **Does today's Architecture support that?** Yes, for every agent without branches already.
5. **One call per action?** Unchanged.

**Refused:** a note only while a turn runs. A note that arrives during the turn's last reply would wait as today.

**What it costs:** one turn in the main session for each report, as every agent without branches has.

## Verification

1. `command bun test tests/mail.test.ts`: the test that says a report reaches a branched session as a note will say it reaches it as a prompt, idle and in a turn. It fails before the change.
2. `bun run check` passes.
3. After the release, a branched throwaway session starts a task, gets no other prompt, and a turn of it reads the answer.

## Done when

- A branched agent whose main session is idle reads the answer of a task it started, with no other prompt: checks 1 and 3.

## Revisions

1. The first design.
