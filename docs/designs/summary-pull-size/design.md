# A turn with recall starts at once

## Problem

Jordan and every agent with recall wait up to two minutes for Claude's first word. From #time:2026-12-22T19:16Z to #time:2026-12-22T22:33Z, 84 of 504 first requests of a turn with recall took over 30 s, and 1 of 213 without recall did. Each wait that ends at 120 s also sends the session's whole context, at full price. Source: Jordan, in #th_6hznttmqtqcv.

A turn waits until every earlier message has its summary. I traced the program for 70 s at #time:2026-12-22T23:28Z, with the session that wrote the summaries busy:

- The model wrote half of the summaries in 2.7 s. From hand-out to the line coming back took 10.6 s for half, and 20 s or more for one in ten.
- 261 of 528 lines came back over 512 bytes. Each went back to the program, waited for the next hand-out, and made the whole trip again, up to five times. 528 model calls made 299 lines.
- A hand-out came every 3.3 to 13 s, though summaries were waiting each time.
- In a session with 60 model calls running, each call to the program spent about half of its time asking cmod for the program's address, which had not changed.

In a replay with those numbers, half of the turns wait 104 s, and 23 of 117 never end their wait. So these trips are enough to cause the waits.

Faster trips alone do not reach the Goal. With them, half of the turns in the replay still wait 24 s. A turn waits for the slowest summary before it, about 24 are in work when a turn opens, and Haiku takes up to 27 s for one. So a turn that starts in seconds cannot wait for summaries.

Revision 1 capped a hand-out at 3 MiB, because cmod refused larger ones. It is released, and it stays.

## The program, `cli/`

### Capabilities

No line changes. What a turn shows does, for its newest messages only, as `Architecture` says:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.

### Precedent

UniiChat, as today, with one deviation added and one ended.

```diff title="cli/Precedent.md"
+- Deviation: a turn never waits for a summary. A message without one shows its first 512 bytes
+  <- many agents write to one chat at once here, so some summary is always in work.
```

UniiChat already keeps a message's first bytes as its line when the model writes none. The deviation that ends: today a summary waits until another with the same cached start is fully written, even when nearly all of that start is already cached. UniiChat waits only when no part of it is cached. The program will do the same.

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

No screen changes. A person sees the first word come sooner.

## Architecture

1. **Precedent:** one, UniiChat. The turn that does not wait departs from it, so Jordan decides that part.
2. **Does it still hold?** Yes. The tree, the 512-byte lines, the first ask, and the five tries stay.
3. **From first principles:** a turn needs what was said before it. The message itself is stored the moment it is logged, so a turn can show it without its summary. A summary needs its source, the view, and the model, and only the finished line needs the trip.
4. **Does today's Architecture support it?** No. The filter holds each turn until the last summary is written, and the program judges a line's length though the session that can fix it is on another computer. The hold goes, and the loop moves.

**Part 1, the turn does not wait.** `cli/src/filter.ts` stops waiting for summaries when a turn opens. `Chat.rendered` in `cli/src/chat.ts` shows a message with no line as its first 512 bytes, under the same id, so `zoom` opens it whole. The turn keeps that view until it ends, and the next turn shows the summary. A session that joins with a long history still runs on its own context until that history is summarized, as today.

What a turn loses: for about 24 of the newest messages, of every agent in the chat, it reads the start of the message where today it reads a summary of all of it.

**Part 2, fewer trips.** This keeps that number small. In the replay a turn opens with 24 lines missing with these changes, and 73 without them:

- **The mod asks again itself.** A line that is too long costs one more model call and no trip.
- **The second ask cuts at 440 bytes.** On 13 real lines that were too long, 3 stayed over 512 when told 512, and none when told 440.
- **A summary starts when an earlier part of its prompt is cached,** within the 20 blocks Anthropic looks back. It waits only when none is.
- **The mod keeps the program's address until a call fails.**

A session that still runs the old mod sends a long line once, and the program keeps it, as it keeps a fifth long line today. So the release reloads every running session, the one that writes first.

Not taken: a first ask at 440. It halves the long lines, but every line in memory gets about 8% shorter.

## Verification

1. A test in `cli/tests/filter.test.ts`: with a model that never answers, a turn gets its view at once, and a message with no summary shows its first 512 bytes. It fails today.
2. A test in `tests/mod.test.ts`: a model that answers 600 bytes, then 430, sends one `/line`, with the second text. It fails today.
3. A test in `cli/tests/folds.test.ts`: with a cached start, two summaries whose starts grew by one block go out together. It fails today.
4. `bun test tests/cache.test.ts` in `cli/`: turns and summaries still read at least 95% of their input from the cache. My trial of part 2 read 98.8% and 96.8%. Part 1 is not tried yet.

## Done when

Before the release, on a test copy with its own chat, at 2 messages a second:

- No turn waits for a summary. Today half wait 104 s in the replay.
- The program answers each turn's request within 1 s.
- Half of the turns open with 25 lines missing or fewer.

## Revisions

- 1: caps a hand-out at 3 MiB. Released.
- 2: the trips, found by tracing the running program.
- 3: a turn does not wait at all, as faster trips still leave a wait of 24 s.
