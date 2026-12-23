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
+  marked as not summarized yet <- UniiChat's chat has one user, and here branches and agents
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

1. **Precedent:** one, UniiChat. This part departs from it, so Jordan decides it.
2. **Does it still hold?** Yes, for the tree, the views, the prompts, and the order of the summaries. The turn's hold is the one part made for a chat with one writer.
3. **From first principles:** a turn needs what was said before it. Each message is stored the moment it is logged. Its summary is worked out from it later, so a turn can always read the message itself.
4. **Does today's Architecture support it?** Yes, once the hold goes. The view already lists a message that has no summary.

What changes:

- `Filter` stops calling `whenSummarized` when a turn opens, and `whenSummarized` is deleted with its list of waiting turns.
- `Chat.rendered` shows a message with no summary under the same id, so `zoom` opens it whole:

```text
278859+1|echo: <the message's first 512 bytes>… (not summarized yet: zoom it)
```

The turn keeps that view until it ends, so its cache holds. The next turn shows the summary.

What a turn loses: until a message's summary arrives, the turn reads the start of the message, where today it waits to read a summary of all of it. In the 75 s I watched, half of the time a chat had 0 to 6 such messages, and the most was 32.

A session that joins with a long history still runs on its own context until that history is summarized, as today.

Not taken: summarizing a branch's work while the branch runs. It shortens the list of unsummarized messages, and a turn that waits would still wait for the last ones.

## Verification

1. A test in `cli/tests/filter.test.ts`: with a model that never answers and 264 messages just added, a turn gets its view at once, with each message's first 512 bytes and the mark. It fails today. In my trial that view took 55 ms.
2. Five tests in that file expect the hold today. Each changes to expect the view at once. The other 63 passed in my trial.
3. `bun test tests/cache.test.ts` in `cli/`: turns read at least 95% of their input from the cache. My trial read 98.8%.

## Done when

Before the release, on a test copy with its own chat and a session with branches:

- A branch that ends with 33 messages and a turn that opens right after it: the program answers that turn's first request within 1 s. Today it holds the request until all 33 have summaries.
- A second turn, opened once the summaries exist, shows them.

## Revisions

- 1: caps a hand-out at 3 MiB. Released.
- 2: fewer trips for each summary. Not accepted.
- 3: a turn does not wait, with the fewer trips beside it.
- 4: only the turn that does not wait. The trips move to their own thread.
