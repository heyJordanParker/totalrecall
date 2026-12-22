# A turn stops waiting on trips between two computers

## Problem

Jordan and every agent with recall wait up to two minutes for Claude's first word. From #time:2026-12-22T19:16Z to #time:2026-12-22T22:33Z, 84 of 504 first requests of a turn with recall took over 30 s, and 1 of 213 without recall did. Each wait that ends at 120 s also sends the session's whole context, at full price. Source: Jordan, in #th_6hznttmqtqcv.

A turn waits until every earlier message has its summary. I traced the program for 70 s at #time:2026-12-22T23:28Z, with the session that wrote the summaries busy:

- The model wrote half of the summaries in 2.7 s. From hand-out to the line coming back took 10.6 s for half, and 20 s or more for one in ten.
- 261 of 528 lines came back over 512 bytes. Each went back to the program, waited for the next hand-out, and made the whole trip again, up to five times. 528 model calls made 299 lines.
- A hand-out came every 3.3 to 13 s, though summaries were waiting each time.
- In a session with 60 model calls running, each call to the program spent about half of its time asking cmod for the program's address, which had not changed.

In a replay with those numbers, half of the turns wait 104 s, and 23 of 117 never end their wait. So these trips are enough to cause the waits.

Revision 1 capped a hand-out at 3 MiB, because cmod refused larger ones. It is released, and it stays.

## The program, `cli/`

### Capabilities

No change:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.

### Precedent

UniiChat, as today. One deviation ends: today a summary waits until another with the same cached start is fully written, even when nearly all of that start is already cached. UniiChat waits only when no part of it is cached. The program will do the same.

### API changes

`/line` takes the finished line. The program no longer asks for a shorter one.

### Depends on

- cmod, for the link to the computer that holds the chat.
- The mod, for the types both share, and for each finished line.

## The mod, `src/`

### Capabilities

No change:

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

UniiChat: the caller of the model asks again until the line fits, five times at most, and keeps the shortest. The mod calls the model, so this loop moves to the mod.

```diff title="src/Precedent.md"
+- Deviation: a line over 512 bytes is asked again with a cut at 440 <- Haiku overshoots the
+  number it is told, so a second line told 512 is often too long too.
```

### API changes

None for people or other mods. In `src/protocol.ts`, a summary's answer holds its finished line and the tokens of all its tries.

### Depends on

- cmod, for the model call and the program's address.
- The program, for the summaries to write.

## Overlaps

The length limit and its second ask are the program's today. The mod owns them once this ships.

## UX changes

None.

## Architecture

1. **Precedent:** one, UniiChat. Both changes to the order of work bring the code closer to it.
2. **Does it still hold?** Yes. The tree, the 512-byte lines, the first ask, and the five tries stay.
3. **From first principles:** a line needs its source, the view, and the model. Only the finished line belongs in the chat, so only it needs the trip.
4. **Does today's Architecture support it?** No. The program judged a line's length, though the session that can fix it is on another computer. So the loop moves.

The changes, by what each saves:

- **The mod asks again itself.** A line that is too long costs one more model call and no trip.
- **The second ask cuts at 440 bytes.** On 13 real lines that were too long, 3 stayed over 512 when told 512, and none when told 440.
- **A summary starts when an earlier part of its prompt is cached,** within the 20 blocks Anthropic looks back. It waits only when none is.
- **The mod keeps the program's address until a call fails.**

A session that still runs the old mod sends a long line once, and the program keeps it, as it keeps a fifth long line today. So the release reloads every running session, the one that writes first.

Not taken: a first ask at 440. It halves the long lines, but every line in memory gets about 8% shorter.

## Verification

1. A test in `tests/mod.test.ts`: a model that answers 600 bytes, then 430, sends one `/line`, with the second text. It fails today.
2. A test in `cli/tests/folds.test.ts`: with a cached start, two summaries whose starts grew by one block go out together. It fails today.
3. `bun test tests/cache.test.ts` in `cli/`: summaries still read at least 95% of their input from the cache. My trial read 96.8%.
4. A second trace of a busy session, as in the Problem: no `/line` over 512 bytes comes twice for one summary.

## Done when

Before the release, on a test copy with its own chat:

- The replay with the measured numbers has no turn that reaches the 120 s limit, and 9 in 10 wait under 31 s. Today half wait 104 s. In my trial half waited 24 s, 9 in 10 waited 30.4 s or less, and the longest waited 36.5 s.
- A session with 60 summaries in work gets the next hand-out within 2 s.

What stays: a turn waits for the slowest summary before it, and Haiku took up to 27 s for one.

## Revisions

- 1: caps a hand-out at 3 MiB. Released.
- 2: the trips, found by tracing the running program.
