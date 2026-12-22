# The chat holds each message once

## Problem

Jordan and every agent with recall wait two minutes on a turn while the chat has messages without a summary, and most of today's extra messages are repeats. On 12-22 the shared chat took 19,132 messages, and 4,960 of them it already held. The project manager's took 11,600, and 3,551 were repeats. Each repeat costs a summary, and an agent that reads the chat finds the same work several times.

Source: Jarvis in #th_6hznttmqtqcv-39drpj, and the same repeat in totalrecall's own chat: messages 1002 to 1067 came again as 1068 to 1133, 4 minutes later.

What happens today, read in `cli/src/filter.ts` and reproduced in a test:

- A turn's first request waits until every earlier message has a summary. After 120 s oneclaude sends it on without the chat, and the turn goes on.
- The program still waits. When the summaries come, it logs that first request as if it were the newest. That cuts the session's record back to the start of the turn, so the next request logs the whole turn again.
- A Skill that Claude loads arrives as a message of the person, so the filter opens a new turn there. That turn waits again, and what the real turn did before it shrinks to summary lines. 410 of the 2,019 messages logged as the person's on 12-22 are Skill texts.

## The program, `cli/`

### Capabilities

No change. "A person can work on without the session's context ever filling up" works again without repeats.

### Precedent

No change. UniiChat logs each message once, and its turn begins at the person's message.

### API changes

None.

### Depends on

Nothing new.

## Overlaps

None.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes, UniiChat, for the chat and its turns.
2. **Does it still hold?** Yes. Both faults departed from it.
3. **From first principles:** the work needs the messages, each stored once, and where the turn began. Only a session's newest request knows both.
4. **Does today's Architecture support it?** Yes. `Filter.ingest` alone logs, and `turnStart` alone finds the turn.

`Filter.ingest` will drop a request that is no longer its session's newest when its wait ends:

```ts title="cli/src/filter.ts"
await this.compactor.whenSummarized(this.chat.total)
if (this.latest.get(history) !== asked) return undefined
```

`turnStart` in `cli/src/history.ts` will pass over a message that holds only a loaded Skill's text. A Skill the person typed still opens a turn, because its command is in the same message.

The repeats already in the chat stay. Its log is never rewritten, as in UniiChat, and their summaries merge into fewer lines as the chat grows.

It is only in the program, so one install on the computer that holds the chat fixes every open session.

## Verification

1. `bun test tests/filter.test.ts` in `cli/`: a request that gave up its wait logs nothing when the summary comes, and the next request adds only its own two messages. On today's code it adds three more. A Skill loaded in the middle of a turn leaves the tool result before it whole. On today's code it is gone.
2. After the install: a count over every chat of messages over 150 bytes that the chat already held that day, by hour.

## Done when

- For a full day after the install, under 1% of the messages each chat takes are repeats. Today it was 26% in the shared chat.
- In that day, no turn opens at a Skill's text that Claude loaded.

## Revisions

- 1: the first.
