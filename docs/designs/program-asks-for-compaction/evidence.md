# What the design was checked on

All of it is from 26 December, with cmod 38.0.1.

## The seven turns

- **Three were never asked for.** Claude Code had compacted in the middle of a turn, and the mod counts a context from the first turn that began in it. It counted 0 of 1,461,000 tokens, 132,000 of 1,594,000, and 692,000 of 862,000. On a copy, a turn that a compaction interrupts and that then fills the context asks for none.
- **Four were asked for too late.** The next message came 2, 8, 13, and 67 seconds after the turn. The late requests ran together at a later end: 2 in a row, 3, and 2. That is one for each end past 850,000.

## What a request made during the turn does

- In throwaway sessions a message that came just before a request went first. A compaction requested during the turn started 1.2 seconds after the answer, and a message sent after that answer waited for it.
- On the computer that holds the chat, a script called `compact` three times during a turn of a throwaway session on the Mac, as the program will. Each call took 0.2 to 0.4 seconds. The session compacted once, 0.9 seconds after its answer.
- When a person stops a turn, cmod runs nothing that was asked for its end, and keeps it for the next turn that ends (`endTurn` in cmod's `core/src/runtime/conversations.ts`).
- **A request just after Esc compacts nothing.** In a hidden throwaway session I pressed Esc while Claude answered, and then asked. Claude Code refused `/compact` with "the session was stopped and nobody has sent input since", and cmod logged it. After `cmod sessions stop`, which is no key press, the late `/compact` ran.

- **A message typed into Claude Code while it answers goes before the compaction.** In two hidden throwaway sessions on Claude Code 2.1.358 a plugin asked for the compaction itself, at the two places that come before the typed message's turn. At the end of the turn, Claude Code answered "a turn is in flight; the conversation compacts between turns". When it took the typed message, it answered "it would compact under the turn this hook is holding". None of the 7 turns had such a message.

## The size

- **The upload holds the pictures.** At 18:49 UTC the session of cmod's web UI held 5,799,000 tokens since its context's first turn, and 344,000 without its pictures. Its median step waited 4.1 to 4.5 seconds from 18:20 to 18:50, and 0.6 in the ten minutes after it compacted.
- **The new count is 2% to 8% lower than the mod's.** In 8 running sessions the messages' own content was 92% to 98% of what the mod counts, because cmod adds an id and a time to each. So a session compacts slightly later.
- **All 16 sessions with recall that ran had a window of 1,000,000 tokens,** so none gets another limit.
- **Adding it up takes under 2 milliseconds a step,** on 0.5, 3, and 20 MB, because it stops at the limit.

## What Claude reads, and what a compaction costs

From oneclaude's records of 16 sessions with recall, from 25 December 16:28 UTC to 27 December 00:38 UTC, 21,850 requests:

- **A turn starts near one size:** the median first request held 120,000 to 150,000 tokens in 15 of the sessions, and 181,000 in cmod's web UI.
- **It grows while the turn runs:** the median request held 235,000 tokens, and 15% held more than 400,000. The largest turn went from 172,000 to 734,000. Turns are told apart here by a drop of 15% or more in the request's size.
- **A compaction writes about 22,000 tokens more than an ordinary turn:** the first request after 128 compactions missed 75,700 tokens on average, and after 409 ordinary turn starts 53,200.
- **The upload runs at about 5 to 6 million characters a second:** 23 million took 4.1 to 4.5 seconds. The 0.2 and 0.6 seconds in the design come from that, and were not timed.
- **Compacting at 1,000,000 characters misses about 0.15% more of the input.** This is an estimate: about 400 compactions of 22,000 tokens, in 5,795 million tokens read.
