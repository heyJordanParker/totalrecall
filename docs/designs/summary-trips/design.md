# Each summary crosses between the computers once

## Problem

Every agent with recall reads the newest messages late. I watched the real chats for 75 s at #time:2026-12-23T00:00Z, and half of the new messages in the busy ones waited 8 to 46 s for their summary. Once #th_6hznttmqtqcv ships, a turn no longer waits for them. It reads the first 512 bytes of each such message instead. Each summary that is written again also costs a model call. Source: my trace for #th_6hznttmqtqcv, in #th_r4uawt4aroan.

The session that asks the model runs on the Mac, and the program that holds the chat runs on dev-nbg-1. I traced the program for 70 s at #time:2026-12-22T23:28Z:

- **Half of the answers were too long.** 261 of 528 were over 512 bytes. Each went back to dev-nbg-1, waited for the next hand-out, and came back to the Mac before the model was asked again, up to five times. 528 model calls made 299 lines.
- **A trip takes longer than the model.** The model wrote half of the summaries in 2.7 s. From hand-out to line back took 10.6 s for half.
- **A hand-out came every 3.3 to 13 s,** though summaries were waiting each time.

What a hand-out spends its time on, in a session with up to 60 model calls running, at #time:2026-12-23T00:41Z:

| Part | Half take | 9 in 10 take |
| --- | --- | --- |
| Asking cmod where the program is | 481 ms | 783 ms |
| Reading a hand-out of up to 60 summaries, from a server on this Mac | 18 ms | 181 ms |
| Starting its model calls | 0 ms | 1 ms |

The address had not changed. The mod asks for it before every hand-out and before every line it sends, 7 to 8 times a second in the trace. So it is most of what the mod itself adds to a trip, and it grows whenever `cmod serve` is busy: jarvis measured 1.3 s on average for the same session in the minute to #time:2026-12-22T21:06Z.

One more wait is the program's own. A summary waits until another summary with the same cached start is written, even when nearly all of that start is in the cache already.

## The mod, `src/`

### Capabilities

No line changes:

- A person can turn recall on or off in one session.
- A person can keep one history for every session, for one agent, for one agent in one project, or for one agent on one computer.
- A person can set the recall an agent's sessions start with in that agent's file.
- A person can give several agents one shared history.
- A person can have each Board thread, and each other conversation with a session, answered in one branch of its own, while the session goes on.
- A person can talk to an agent as one agent, however many branches it runs.
- A person can work on without the session's context ever filling up.
- An agent can read any earlier message whole.
- An agent can read a subagent's whole conversation.
- An agent can read when a message was sent.
- A mod author can show whether a session has recall.

### Precedent

UniiChat, with no deviation added. There, the code that calls the model asks again until the line fits, five times at most, and keeps the shortest. Here the mod calls the model, so that loop belongs to the mod.

### API changes

None for people or other mods. In `src/protocol.ts`, an answer holds the finished line, and the tokens of all its tries.

### Depends on

- cmod, for the model call and the program's address.
- The program, for the summaries to write.

## The program, `cli/`

### Capabilities

No line changes:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.

### Precedent

UniiChat. Its summary waits for another only when no part of its prompt is cached. The program will do the same.

### API changes

`/line` takes a finished line, and never asks for a shorter one.

### Depends on

- cmod, for the link to the computer that holds the chat.
- The mod, for the types both share, and for each finished line.

## Overlaps

- #th_6hznttmqtqcv changes `cli/src/compactor.ts` too, where it deletes the turns' wait. This is built after it, on top of it.
- #th_ido466ezdrb7 asks a lost summary again. That stays with the program: when the model fails, the mod answers with the failure, as today.

## UX changes

None.

## Architecture

1. **Precedent:** one, UniiChat. Both changes bring the code closer to it.
2. **Does it still hold?** Yes. The tree, the 512-byte lines, the prompts, the five tries, and the order of the summaries all stay, so a line keeps the detail it has today.
3. **From first principles:** a line needs its source, the view, and the model. Only the finished line belongs in the chat, so only it needs to travel.
4. **Does today's Architecture support it?** No. The program judges a line's length, though the session that can fix it is on another computer. So the loop moves to the mod.

What changes:

- **The mod asks again itself.** `fold` in `src/mod.tsx` asks the model until the line fits, five times at most, and sends the shortest. `tooLong`, `headBytes`, and the 512-byte limit move to `src/`, where both sides read them. The loop in `Compactor.compact` is deleted.
- **The mod keeps the program's address,** beside the device it keeps already, and drops both when a call fails. An address lasts until `cmod serve` restarts and then answers 404, so the next try asks for the new one.
- **A summary starts when an earlier part of its prompt is cached.** `whileWriting` in `Compactor` keeps the starts it wrote in the last four minutes, one under the cache's five, and forgets older ones. A live message's summary starts when one of the last 20 blocks of its start is among them, which is how far back Anthropic looks. An import's summary still needs its whole start, because looking 20 back let its cache reads fall to 91.1%, under the 95% the project holds.

```text
Today:  program -> mod -> model (too long) -> program -> next hand-out -> mod -> model -> program
Then:   program -> mod -> model (too long) -> model -> program
```

A session that still runs the old mod sends a long line once, and the program keeps it, as it keeps a fifth long line today. So the release reloads every running session, the one that writes the summaries first.

Not taken:

- A second ask that cuts at 440 bytes. It got all 13 long lines of my sample under the limit, where today's words left 3 over. In the replay it made no summary arrive sooner, and it makes half of the lines shorter.
- More hand-outs in parallel. One hand-out already gives all that waits, up to 3 MiB.

## Trial

A replay of the program's own chat and queues, with the model times and long answers of the trace, at 2 messages a second. Two trip times, because a trip's length on the live link varies:

| Trip each way | Half of the messages have their summary in, today | With the second ask in the mod | With the cached start too |
| --- | --- | --- | --- |
| 1.2 s | 34.6 s | 19.1 s | 12.0 s |
| 2.5 s | 72.2 s | 45.2 s | not run |
| 0.3 s | not run | 13.8 s | not run |

The replay runs slower than the live chats did, so it shows which change helps, and its seconds are no promise.

The cached start left the cache as it was: live summaries read 96.8% of their input from it, where today they read 96.9%, and an import's read 95.6% before and after. All 84 filter and hand-out tests passed on it. The mod's loop is not built yet.

**Not explained:** the parts I timed add up to about a second, and the live hand-outs came 3.3 to 13 s apart. `cmod serve` was slow that day, and it answers each address. Whether that is all of it shows only in the second trace, so Done when asks for the trace.

## Verification

1. A test in `tests/mod.test.ts`: a model that answers 600 bytes, then 430, sends one `/line`, with the second text and the tokens of both. It fails today.
2. A test in `tests/mod.test.ts`: five answers over 512 bytes send one `/line`, with the shortest.
3. A test in `tests/mod.test.ts`: ten calls to the program ask cmod for its address once. After one fails, the next call asks again. It fails today.
4. A test in `cli/tests/folds.test.ts`: with a cached start, two live summaries whose starts grew by one block go out together. It fails today.
5. `bun test tests/cache.test.ts` in `cli/`: live and import summaries each read at least 95% of their input from the cache.

## Done when

Before the release, on a test copy with its own chat on dev-nbg-1, and a session on the Mac that writes the summaries of 2 messages a second for 70 s, traced as in the Problem:

- No summary travels between the computers more than once. Today half do.
- For half of the summaries, the trip adds at most 2 s to what the model took. Today it adds about 8 s.
- While summaries wait, the next hand-out comes within 2 s for 9 in 10. Today it takes 3.3 to 13 s.

## Revisions

- 1: the part taken out of revision 2 of [summary-pull-size](../summary-pull-size/design.md), with the address timed at a full hand-out, no shorter second ask, and imports kept as they are.
- 2: two numbers in the Problem corrected.
