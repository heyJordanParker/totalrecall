# Summaries go out in answers cmod carries

## Problem

Each agent with recall waits two minutes on many turns, then runs that turn without the chat's view. Jarvis measured 44 such waits in 599 requests from #time:2026-12-22T13:47Z to #time:2026-12-22T15:18Z, and none in 511 requests of agents without recall. Source: Jordan, in #th_6hznttmqtqcv.

What happens today:

- A turn waits until every earlier message has its summary. oneclaude ends that wait at 120 s, and the turn goes out with the session's whole context.
- One session pulls the summaries to write. Since 0.9.3 one pull hands out all that wait, up to 64. Each carries the chat's summary view, about 85 KB in a full chat.
- cmod refuses a program's answer over 4,194,304 bytes. The Log's first refusal is at #time:2026-12-22T13:13:44Z, with 4,644,567 bytes. The waits started at #time:2026-12-22T13:16Z.
- A refused pull is asked again with the same summaries, so it is refused again. The size stood at 5,438,036 bytes from #time:2026-12-22T14:05Z to #time:2026-12-22T15:20Z.

The waits also cost money. From #time:2026-12-21T22:00Z to #time:2026-12-22T15:20Z, 479 requests of Jarvis, the project manager, and their branches took 119 to 140 s. They cost $411 at API prices, because each sent the whole context. The waits before #time:2026-12-22T05:00Z came from the cause #th_55eury5jb2gj fixed.

## The program, `cli/`

### Capabilities

No change to its [Capabilities.md](../../../cli/Capabilities.md). This brings back what users had: a recall turn waits only while its summaries are written.

### Precedent

```diff title="cli/Precedent.md"
+- Deviation: a session pulls the summaries to write, as a Kafka consumer fetches records. One answer
+  holds up to a set size, as `fetch.max.bytes` sets, and a first summary over it still goes out
+  <- UniiChat calls the model itself, and here a session's login does.
```

### API changes

None. `/fold` answers `{ folds }` as today, with fewer in it. Each installed version of the mod already pulls again at once after an answer that holds summaries.

### Depends on

- cmod, for the link to the computer that holds the chat, and its 4 MiB limit on an answer.
- The mod, for the types both share.

## Overlaps

None.

## UX changes

None.

## Architecture

1. **Precedent:** the pull copies Kafka's consumer fetch, its size limit included. The part that was missing is that limit.
2. **Does the Precedent still hold?** Yes. The tree, its order, and its prompts stay UniiChat's.
3. **From first principles:** the work needs the queue of summaries, stored once, and the limit of the link. How many go out is worked out from the two at each pull.
4. **Does today's Architecture support it?** Yes. `Folds.pull` in `cli/src/folds.ts` alone decides what goes out.

`Folds.pull` will take waiting summaries, oldest first, while their JSON fits in 3 MiB, and always at least one:

```ts title="cli/src/folds.ts"
let bytes = 0
const over = this.waiting.findIndex(({ fold }, index) => (bytes += Buffer.byteLength(JSON.stringify(fold))) > PULL_BYTES && index > 0)
return over === -1 ? this.waiting.length : over
```

The other 1 MiB is room for the ids and the JSON around them. A full chat's 64 summaries go out in two pulls, with no wait between them.

Not taken: sending the shared view once and each summary's own part beside it. It needs a new version of the mod in every open session before any wait ends. This fix is only in the program, so installing it on the computer that holds the chat ends the waits in every session.

A single summary over 4 MiB, from a message with large images, would still be refused. The Log shows none.

## Verification

1. `bun test tests/folds.test.ts` in `cli/`: 64 summaries of a full chat go out in order, each answer under 4 MiB. A summary over the size goes out alone, and the next follows. Both fail on today's code.
2. After the install on the computer that holds the chat: `cmod log totalrecall` has no new `/fold refused: body of`, for an hour with recall turns in it.

## Done when

- For a full day after the install, agents with recall wait 119 to 140 s for the first word no more often than agents without it, by `ttft_ms` in cmod's telemetry.
- In that day the Log has no `/fold refused: body of`.

## Revisions

- 1: the first.
