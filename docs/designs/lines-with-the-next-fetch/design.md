# A session sends its finished summaries with its next fetch

## Problem

Every message of a recall session gets a summary. The program that keeps the chat runs on one computer, and a session that can call the model runs on another. So one session at a time fetches the waiting summaries, asks the model for each, and sends each finished line back in a request of its own. Every request goes through `cmod serve` on the session's computer, and asks it for the program's address first. All day, every other session there waits in line behind them.

- In the 114 minutes to 13:54 UTC on 23 December, the session that writes the summaries on the maintainer's Mac asked the model 57,391 times, 200 to 1,300 times a minute.
- It asked `cmod serve` for the address 740 to 1,230 times in each minute cmod read. That is the most frequent call `cmod serve` gets on that Mac, by its log.
- Each finished line is one request. Each fetch is another, and it goes out as soon as the one before it brought something, so a fetch often brings a single summary.

Source: the log of `cmod serve`, and the maintainer's words on 18 December: "cmod was a massive bottleneck yesterday; we need to make sure it's hyper fast now".

## The mod, `src/`

### Capabilities

None change. This line stays true with fewer requests: "A person can work on without the session's context ever filling up."

### Precedent

UniiChat, as today. The fetch copies Kafka's consumer, as `cli/Precedent.md` already says: one loop polls, and a poll also tells the broker what is finished, as auto-commit does with what the last poll brought.

### API changes

None for people or other mods. Between the mod and its program:

```diff title="src/protocol.ts"
- POST /fold
-   { session, working }
- POST /line
-   { id, answer }
+ POST /folds
+   { session, working, lines: [{ id, answer }] }
```

### Depends on

As today: cmod, for the model call and the way to the program.

## The program, `cli/`

### Capabilities

None change.

### Precedent

```diff title="cli/Precedent.md"
 - Deviation: a session pulls the summaries to write, as a Kafka consumer fetches records. One answer
   holds up to a set size, as `fetch.max.bytes` sets, and a first summary over it still goes out
+  Each pull carries the lines finished since the last, as a Kafka poll commits what the last one brought
   <- UniiChat calls the model itself, and here a session's login does.
```

### API changes

`/fold` and `/line` go, and `/folds` takes the finished lines and hands out the next summaries.

### Depends on

As today.

## Overlaps

cmod is building a kept address, so a request no longer asks for it each time. That halves what is left here and takes nothing from this. Half of the lines come back too long and are asked for again. That stays in its own thread.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes, Kafka's consumer, for the whole exchange. The separate `/line` was the part it does not have.
2. **Does each Module's Precedent still hold?** Yes.
3. **From first principles:** the program needs the finished lines, and the session needs the next summaries. Both are one exchange between the same two sides.
4. **Does today's Architecture support that?** Yes. One loop in one session already fetches, and the program already takes a line by its id.

**The loop in the session:**

```diff title="src/mod.tsx, pullFolds"
- fetch, start the model calls, and fetch again at once
- each finished line               -> a request of its own
+ something is in work or finished -> four fetches a second at most, with every line finished since the last
+ the last answer was full          -> the next fetch at once, as today
+ nothing is                       -> one fetch that waits up to 20 s for the next summary, as today
```

- **At most 240 requests a minute while it works,** and 3 while it rests, as long as what waits fits one answer. Today each finished line costs one, and a fetch comes on top.
- **A fetch while something is in work or finished does not wait.** The program takes the lines first, which frees the summaries built on them, and then hands out what is there. So a merged summary can go out in the same answer its two parts came in with.
- **A line waits for the next fetch: up to a quarter of a second, or as long as a slow fetch takes.** Today it goes at once and then waits for `cmod serve`. Asking for the address took 1.4 s on average over 38,346 calls, and an older trace had fetches 3.3 to 13 s apart for a reason nobody found. The build measured both rates beside today's version. With one fetch a second, half of the lines took 8.7 s, against 7.3 s today. With four they took 7.4 s, against 7.9 s today, with 230 requests in the busiest minute against 682, and `cmod serve` spent 6.1 s of CPU time against 9.4 s.
- **A fetch holds up to 3 MiB, as today.** The busiest minute counted, 1,312 summaries with views of up to 128,000 bytes, needs 2.7 MiB a second before JSON escapes them. An answer says when it left summaries behind for its size, and then the next fetch goes at once. So an import or a burst is not held to four answers a second, and makes more than 240 requests in that minute.

**What happens when it fails:**

| Event | What happens |
| --- | --- |
| A fetch fails | Its lines stay in the session and go with the next one, after 1, 2, 4, 8, 16, then every 30 s, as today. A line the program already has changes nothing. |
| The session ends | Its unsent lines are lost with it, and the next session gets those summaries again, as today with calls still running. |
| The program restarts | It gives new ids, so an old line answers nothing, as today. |

**The step from today's sessions:** a session that still runs the old mod asks `/fold`, which the program no longer has, so it backs off, and a session with the new mod takes over. A summary the old session had in work goes out again. The release already ends with a reload of every session with recall. A session with the new mod that meets an old program finds no `/folds`, backs off, and keeps its lines. On one name, an old program would drop the lines and hand the same summaries out again and again.

**Undo:** revert the commit and release.

## Verification

1. `bun run check`, with these tests, each failing on today's code:
   - 64 summaries finished between two fetches reach the program in one request
   - a fetch with two lines brings the summary that merges them
   - the lines of a failed fetch go with the next one, and no model is asked again
   - a session with the old mod finds no route, and takes the summaries from nobody
   - when more waits than one answer holds, the next fetch goes at once
2. Before the release, on a test copy with its own chat on the other computer and a session on the Mac, at 2 messages a second for 3 minutes, today's version and this one: the requests to the program in each minute, how long each fetch takes, the bytes and the CPU time of `cmod serve` on the Mac, and for half of the summaries the time from message to line. The bytes say whether the size of the summaries loads `cmod serve` more than their number does.

## Done when

- In that run the session makes at most 240 requests a minute to the program.
- Half of the lines are in the chat as soon as with today's version, or sooner.
- The CPU time of `cmod serve` in that run is lower than with today's version.
- The tests above pass.

## Revisions

1. The first design.
2. A full answer is followed at once, and the run before the release also measures each fetch and what `cmod serve` spends.
3. The exchange has a route of its own, so an old mod or an old program never takes half of it.
4. Four fetches a second in place of one, because the measurement showed that one makes lines slower.
