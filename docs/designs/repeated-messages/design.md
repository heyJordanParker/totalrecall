# The chat holds each message once

## Problem

Jordan and every agent with recall wait two minutes on a turn while the chat has messages without a summary, and most of today's extra messages are repeats. On 12-22 the shared chat took 19,132 messages, and 4,960 of them it already held. The project manager's took 11,600, and 3,551 were repeats. Each repeat costs a summary, and an agent that reads the chat finds the same work several times.

Source: Jarvis in #th_6hznttmqtqcv-39drpj, and the same repeat in totalrecall's own chat: messages 1002 to 1067 came again as 1068 to 1133, 4 minutes later.

What happens today, read in `cli/src/filter.ts` and reproduced in a test:

- A turn's first request waits until every earlier message has a summary. After 120 s oneclaude sends it on without the chat, and the turn goes on.
- The program still waits. When the summaries come, it logs that first request as if it were the newest. That cuts the session's record back to the start of the turn, so the next request logs the whole turn again.
- 0.11.2 stops that when the record already holds the late request's messages. It still cuts the record when the session went on without them: a recap that gave up its wait, or a rewind past a request that gave up. The turn that came after is then logged twice.
- After 0.11.3, jarvis's branches still log old messages again: 293 of the 3,230 messages the shared chat took from 17:00Z to 18:47Z on 12-22, all of them jarvis's. The record is compared as a prefix, from its first message to the first difference. Claude Code rebuilds the conversation of a branch or a resumed session, and that conversation can differ early:
  - When Claude called several tools at once, the rebuilt conversation keeps one of the calls. The record of jarvis's session has seven more calls and results before the second message that its branches carry. So each branch logs that stretch again, 17 times so far.
  - A branch can start from a point before the session's last compaction, and the compaction cut the record there. So each branch logs that stretch again, 32 times so far.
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
3. **From first principles:** the work needs the messages, each stored once, and where the turn began. The session's record knows the first, and the request knows the second.
4. **Does today's Architecture support it?** Yes. `Filter.ingest` alone logs, and `turnStart` alone finds the turn.

A turn's first request will log its message when it arrives, and only then wait for the summaries of the messages before it. Today it waits first. So no request logs late, whatever the session does during the wait:

```ts title="cli/src/filter.ts, Filter.ingest"
const turn: OpenTurn = { from: known?.from ?? this.chat.total }
this.turns.set(history, turn)
await this.logFrom(history, all, turnFrom)
await this.compactor.whenSummarized(turn.from)
const view = this.chat.rendered(turn.from)
if (this.turns.get(history) !== turn) return view
turn.view = view
```

- `Chat.rendered` will take the message where the turn began, and show the chat up to there. So a turn never reads its own message in the view.
- A late request of an older turn will no longer replace the newer turn's view.
- While the turn waits, its later requests will read the chat up to their turn, with `not summarized yet` on the lines that are missing. Today they read the view of the turn before. Once the summaries come, the rest of the turn reads them.
A message before the turn will be logged only when its session never logged it. This holds when the request differs from the record, as a branch's or a resumed session's does:

```ts title="cli/src/filter.ts, Filter.logFrom"
const isRebuilt = from < this.sessions.keys(history).length
const logged = this.sessions.logged(this.source(history))
fresh.forEach((item, index) => {
  if (!isRebuilt || from + index >= turnAt || !logged.has(item.key)) this.log(history, item)
})
```

- `Filter.source` is the main session of a branch, and the session itself for any other. So what one branch logged, the next one finds.
- A request that only adds to its record logs everything it adds, as today. Two equal prompts that arrive together are both logged.
- The turn's own messages, from `turnAt` on, are always logged, as today. So a prompt with the words of an earlier one is logged.
- **What it can lose:** in a rebuilt conversation, words before the turn that equal words the session logged earlier, and that it never logged at this place. A tool call, a tool result, and a mail each have a key of their own, so none of them can be lost.
- `logFrom` keeps the line 0.11.2 added, which logs nothing when the record already holds every message of the request. It covers two requests that name their senders at the same moment.

| State | Key | Its one writer | What a restart of the program leaves |
| --- | --- | --- | --- |
| `Sessions`, the keys of the messages already logged, in order. No change. | the session id in the request. A branch is a Claude Code session with an id of its own, so two branches never share a record. | `Filter`, as it logs | All of it, one file per session. A request that waited when the program was killed is already in it, so nothing logs its message again. |
| `Sessions`, the set of every key a session ever logged, in `<session id>.logged`. New. | the id of the main session for a branch, else the session's own id | `Filter.log`, for each message. Its first use fills it from the keys above. | All of it. Each line is appended right after its message is logged, so a kill between the two can log that one message once more. |
| `turns`, where the open turn began, and its view. It replaces `turnViews`, which holds only the view. | the same session id | `Filter.ingest`, at a turn's first request | Nothing, as with `turnViews` today. The session's next request starts it again from the chat. |

`turnStart` in `cli/src/history.ts` will pass over a message that holds only a loaded Skill's text. A Skill the person typed still opens a turn, because its command is in the same message.

The repeats already in the chat stay. Its log is never rewritten, as in UniiChat, and their summaries merge into fewer lines as the chat grows.

It is only in the program, so one install on the computer that holds the chat fixes every open session.

## Verification

1. `bun test tests/filter.test.ts` in `cli/`: a request that gave up its wait logs nothing when the summary comes, and the next request adds only its own two messages. On today's code it adds three more. A Skill loaded in the middle of a turn leaves the tool result before it whole. On today's code it is gone.
2. `bun test tests/branches.test.ts` in `cli/`: two branches of one session wait at once, one gives up its wait, and every message of both is logged once.
3. `bun test tests/filter.test.ts` in `cli/`: the program is killed while a request waits, and the chat holds that request's message once, before and after the session's next request.
4. `bun test tests/filter.test.ts` in `cli/`, after a request gave up its wait: a compaction logs nothing twice, a rewind past that request loses no message, and the later requests of its turn read the summaries once they come.
5. `bun test tests/filter.test.ts` in `cli/`, the three tests named `LATE`: a recap gives up its wait and the person goes on, and a rewind passes a request that gave up and then does work. Each message is logged once. Both fail on 0.11.2 at b8489ed. The third, a recap that finishes in time, passes on both.
6. `bun test tests/filter.test.ts` in `cli/`, four tests. The first three fail on 0.12.1:
   - A branch whose conversation lost one of two parallel calls logs only what is new.
   - A resumed session whose conversation lost one of them does the same.
   - Two branches that start before a compaction, with a restart of the program between them, log only their own words.
   - Two equal prompts that arrive together are both logged. This one passes on both.
7. After the install: a count over every chat of messages over 150 bytes that the chat already held that day, by hour. A Skill's text is left out, because each load of a Skill is a message of its own.

## Done when

- For a full day after the install of this revision, not of 0.11.2, under 1% of the messages each chat takes are repeats, by the count in Verification 7. Today it was 26% in the shared chat.
- In that day, no turn opens at a Skill's text that Claude loaded.
- In that day, under 0.2% of model requests wait 115 to 145 s for their first word, by `ttft_ms` in cmod's telemetry on Jordan's Mac, Haiku requests left out. On 12-22 it was 370 of 5,189 (7.1%) from 13:00Z to 16:00Z, and 6 of 7,253 (0.08%) from 06:00Z to 13:00Z. While this line fails the thread stays open, whatever the count of repeats says.

## Revisions

- 1: the first.
- 2: the table of what keys the newest request, two branches and a killed program in Verification, and the wait itself in Done when.
- 3: the session's record on disk decides, in place of a new record of the newest request. The builder showed that the newest request lost a message on a rewind and kept the old view for the rest of the turn. The count leaves out Skill texts.
- 4: one unchecked sentence is out of Verification 2.
- 5: a turn logs its message before it waits, because 0.11.2 still repeats a turn after a recap or a rewind. The day's count starts at this revision's install, and each session that 0.11.1 damaged repeats once more, at its next request.
- 6: a rebuilt conversation is compared with everything its session ever logged, because jarvis's branches logged two old stretches again, 17 and 32 times, after 0.11.3. A stretch whose record is already cut repeats once more after the install. The day's count starts at this revision's install.
