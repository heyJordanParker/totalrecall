# A turn with recall starts at once

## Problem

Jordan and every agent with recall wait up to two minutes for Claude's first word. Agents without recall start in 2 to 3 s. From #time:2026-12-22T19:16Z to #time:2026-12-22T22:33Z, 84 of 504 first requests of a turn with recall took over 30 s, and 1 of 213 without recall did. Source: Jordan, in #th_6hznttmqtqcv.

What happens today:

- `Filter` in `cli/src/filter.ts` holds a turn until every earlier message in the chat has its summary, whichever agent or branch wrote that message. oneclaude ends the hold at 120 s, and the turn goes out with the session's whole context, at full price.
- A branch's work enters its agent's chat all at once when the branch's turn ends. The next turn of any other branch then waits for all of it. So the waits fall on jarvis and the project manager, who run the most branches: 127 of 269 first requests in sessions that are mostly their branches took over 30 s.
- I watched the real chats for 75 s at #time:2026-12-23T00:00Z. Branches brought in 13, 15, and 33 messages at once. In the busy chats, half of the new messages waited 8 to 46 s for their summary.

Three fixes made summaries arrive sooner, and turns still wait. A turn that starts in seconds cannot wait for a summary, because Haiku alone takes up to 27 s for one.

## The program, `cli/`

### Capabilities

No line changes:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.

### Precedent

UniiChat, with one deviation added:

```diff title="cli/Precedent.md"
+- Deviation: a turn never waits for a summary. A message without one shows its first 512 bytes,
+  marked as not summarized yet, and the view stays within 128,000 bytes <- UniiChat's chat has one user, and here branches and agents
+  write to one chat at once, so a turn would wait for work that is not its own.
```

UniiChat already keeps a message's first bytes as its line when the model writes none, and its prompt already explains the mark.

### API changes

None.

### Depends on

Nothing new.

## Overlaps

- #th_ido466ezdrb7 asks a lost summary again, so today a turn waits for it. With this change that turn does not wait, and the summary still arrives.
- How long a summary takes stays a Problem of its own, in its own thread. It sets how many messages show their first bytes, and no longer holds a turn.

## UX changes

No screen changes. The first word comes sooner.

## Architecture

1. **Precedent:** one, UniiChat. This part departs from it, by the orchestrator's decision: Jordan asked for the waits to end.
2. **Does it still hold?** Yes, for the tree, the views, the prompts, and the order of the summaries. The turn's hold is the one part made for a chat with one writer.
3. **From first principles:** a turn needs what was said before it. Each message is stored the moment it is logged. Its summary is worked out from it later, so a turn can always read the message itself.
4. **Does today's Architecture support it?** Yes, once the hold goes. The view already lists a message that has no summary.

What changes:

- `Filter` stops calling `whenSummarized` when a turn opens, and `whenSummarized` is deleted with its list of waiting turns.
- `Chat.rendered` shows a message with no summary under the same id, so `zoom` opens it whole:

```text
278859+1|echo: <the message's first 512 bytes>… (not summarized yet: zoom it)
```

- The view stays within 128,000 bytes, however many summaries are missing. That is its limit today, counted the same way: the text of its lines, without their ids.
  - `Chat.fitViews` keeps room for the starts. It takes 512 bytes for each message with no summary, up to 32,000, off the size at which the summarized lines merge.
  - `Chat.rendered` then folds, only while the view is over the limit. It joins neighbours into the line above them, oldest first, with the `merge` that `view.ts` has. It joins only lines whose shared line has no summary, from the first unsummarized message on. The joined line holds the mark alone, and `zoom` opens it into its two halves:

```text
5984+32|(not summarized yet: zoom it)
```

The fold is worked out for each view and never saved, so each summary shows as soon as it exists.

The turn keeps that view until it ends, so its cache holds. The next turn shows the summary.

What a turn loses: until a message's summary arrives, the turn reads the start of the message, where today it waits to read a summary of all of it. In the 75 s I watched, half of the time a chat had 0 to 6 such messages, and the most was 32.

On a day like #time:2026-12-22T15:46Z, when jarvis's chat had 2,509 messages with no summary, the turn reads the starts of the newest 140 or so. Older ones are folded lines it can open. In that state each new turn folds a little differently, so it reads less from the cache.

I tried it on a chat of 6,000 summarized messages, then added long messages that no model answered, each followed by a short one:

| Messages with no summary | View in revision 4 | View now | Starts shown | Folded lines |
| --- | --- | --- | --- | --- |
| 33 | 140,295 bytes | 104,475 bytes | 33 | 0 |
| 264 | 254,469 bytes | 127,976 bytes | 121 | 132 |
| 1,000 | 776,297 bytes | 127,697 bytes | 146 | 398 |
| 2,509 | 1,942,754 bytes | 127,895 bytes | 140 | 581 |

The largest view on the way was 127,998 bytes. The view of 2,509 took 323 ms.

A session that joins with a long history still runs on its own context until that history is summarized, as today.

Not taken: summarizing a branch's work while the branch runs. It shortens the list of unsummarized messages, and a turn that waits would still wait for the last ones.

## Verification

1. A test in `cli/tests/filter.test.ts`: with a model that never answers and 264 messages just added, a turn gets its view at once, with each message's first 512 bytes and the mark. It fails today. In my trial that view took 55 ms.
2. A test in `cli/tests/chat.test.ts`: 2,509 unsummarized messages, each followed by a short one, after 6,000 summarized ones. The view stays within 128,000 bytes, covers every message once, and shows the newest messages' starts. Once the summaries exist, no line has the mark.
3. Five tests in `filter.test.ts` expect the hold today. Each changes to expect the view at once. The other 63 passed in my trial, and so did all 83 in the chat, view, branches, folds, histories, and import tests.
4. `bun test tests/cache.test.ts` in `cli/`: turns read at least 95% of their input from the cache. My trial read 98.8%.

## Done when

Before the release, on a test copy with its own chat and a session with branches:

- A branch that ends with 33 messages and a turn that opens right after it: the program answers that turn's first request within 1 s. Today it holds the request until all 33 have summaries.
- With 2,509 messages waiting for a summary, a turn's view is within 128,000 bytes, and the program answers within 1 s.
- A second turn, opened once the summaries exist, shows them.

## Revisions

- 1: caps a hand-out at 3 MiB. Released.
- 2: fewer trips for each summary. Not accepted.
- 3: a turn does not wait, with the fewer trips beside it.
- 4: only the turn that does not wait. The trips move to their own thread.
- 5: the view keeps its limit of 128,000 bytes while summaries are missing.
