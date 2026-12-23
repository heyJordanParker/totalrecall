# A message that arrives during a tool call is in the chat

## Problem

An agent gets Board posts and other sessions' messages while it works, and needs them in later turns. Its own running turn reads each one. No later turn and no other branch does, because the chat never logs it. From 2026-12-22T12:00Z to 2026-12-23T07:08Z, 169 sessions with recall got 1,832 of these messages, and the chats hold none of them. The transcripts of the recall sessions that ran in the last 24 hours also hold 392 messages, in 38 sessions, that another session's SendMessage brought while they worked. The program logs none of those in the kept real requests.

cmod adds such a message as context after a tool call. Claude Code sends that context in one of two forms:

- inside a `<system-reminder>`, in the tool's result, which the chat logs
- as a message with the role `system` and no tag, `tool.call hook additional context: <cmod-message …>`, which it does not log

The program looks for messages only in text that starts with a context tag, so it skips the second form. Claude Code sends another session's SendMessage in that same second form, as `Another Claude session sent a message while you were working:` and a `<cross-session-message …>`. The program reads that tag only in a message that starts a turn.

Source: kept real requests, whose messages from tool calls the chat did not hold.

## The totalrecall program, `cli/`

### Capabilities

None change. These lines stay as they are:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.

### Precedent

UniiChat, as today, with no new deviation. Its chat logs every message forever.

### API changes

None.

### Depends on

- [The mod](../../../src/Module.md), as today.
- cmod's form of a message, `<cmod-message …>`, a new line, the words, a new line, `</cmod-message>`. All 7,147 of the last day have it.
- Claude Code's form of another session's message, `<cross-session-message …>`, with the same lines.

## Overlaps

None.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes, UniiChat.
2. **Does it still hold?** Yes. This brings back what it promises.
3. **From first principles:** a message is worth logging because someone sent it, whatever Claude Code puts around it. Claude Code alone writes messages with the role `system`, so all their text is context, and needs no tag to say so.
4. **Does today's Architecture support it?** Yes. `itemsOf` in `cli/src/history.ts` already treats a `system` message apart.

Three changes in `cli/src/history.ts`, and two in `cli/src/filter.ts`:

- **In a `system` message, every text block is read for messages.** In a `user` message only the tagged context is read, as today, so a person's words or a tool's output that quotes a message adds nothing.
- **A message's opening tag ends its line.** A rule that names the tag inside a sentence, such as "A `<cmod-message>` is a message from another session", can stand in the same block as a real message. Without this the text between them would be logged as the message.
- **A `<cross-session-message>` in a `system` message is a message too.** It is logged as `work` under its sender's name, found as today from the process in its `from`. Claude Code's words before and after it stay out.
- **A message the chat gets late says so**, as the next section shows.
- **A running turn is never logged twice.** Today, when a conversation differs from its record inside the running turn, the program logs everything after the difference again. It will leave out what the record already holds there.

The key stays the hash of the whole message, so one that Claude Code first sends in one form and later in the other is logged once.

### What a running session does when it loads this

Its conversation still holds the messages it missed since its last compaction. At its next request the program logs them, by the rule it already has for a conversation that differs from its record. They go at the end of the chat, with that time. For the 18 running sessions with recall that is 283 messages: 170 Board posts, 64 mails, and 49 from SendMessage. Only a Board post says when it was sent.

So a note goes before them, as one goes before a branch's turn today:

```text
note: These messages reached this session earlier, and the chat logged them only now. What followed them is above, so check there before you act on one:
```

The rule is general: a message is late when something the chat already holds follows it in the conversation, and every late message stands under that note, from an earlier turn or from the running one. A reader who asks for the time of such a message gets the time it was logged, and the note beside it says that it came earlier.

An update replaces the program at once, so it also reaches sessions in the middle of a turn. The next request of such a turn holds a missed message among tool calls the chat has. Today's rule would log each of those tool calls a second time. So for a later request of a turn, the program compares what follows the difference with what its record holds from there on, one for one, and logs only the rest:

```text
0 user: say hi
1 tool: t1
2 echo: out t1
3 tool: t2
4 echo: out t2
5 tool: t3
6 echo: out t3
7 note: These messages reached this session earlier, …
8 work: [pm] please do X
9 tool: t4
10 echo: out t4
```

That is a trial's log of the case. It compares one for one, so a person's second "yes" in a new turn is still logged. A turn's first request keeps today's rule, as the record holds nothing of that turn yet. When Claude Code sends that first request again to a replaced program, with a missed message in an earlier turn, the person's words are logged a second time. Nobody has hit it, so nothing handles it.

Messages from before a session's last compaction stay lost to the chat. The Board has its posts. Mails and SendMessage words are in the session's own transcript.

### What was ruled out

- **Skip the missed ones.** It takes a second rule that marks a message as logged when it is not.
- **Match `tool.call hook additional context:`.** Those are Claude Code's words, and they changed once already.

## Verification

`cd cli && bun test tests/filter.test.ts`, with new tests that fail on today's code:

- a message in a `system` message with no tag is logged once, as `work`, without the words Claude Code puts before it
- two messages in one `system` message are two entries
- the same message in the other form in a later request adds nothing
- another session's message in a `system` message is logged once, as `work` under its sender's name, without Claude Code's words around it
- two of those in one turn are two entries
- late messages stand under one note, and a message that arrives now stands under none
- a turn whose first requests an older program logged, with a missed message among its tool calls: the next request logs the note, the message, and the new tool call, and nothing twice
- the same with the missed message in an earlier turn, and with the same words said by the person in both turns: each is logged once, and the new words too
- a rule that names the tag, before a real message in the same block, leaves only the real message in the log

And tests that hold what must not change: a tool's output or a person's words that quote a message add nothing, and a tagged one is logged once.

## Done when

Checked before the release:

- `cd cli && bun test` passes, with the new tests.
- The 5 kept real requests, run through the built `Filter`, log both of their mid-tool messages, each once. Four of the five log neither today. A trial of this change logs both in all 5.
- The 156 other kept real requests log the 5 cmod messages and the 2 messages of another session they miss today, each once, and lose no entry they log today. The trial does.
- One conversation goes from a `Filter` built from 0.12.10 to the new one in the middle of a turn, on the same chat folder: no entry is in the chat twice.

## Revisions

- 1: the first.
- 2: another session's SendMessage is logged too, and messages logged late stand under a note.
- 3: a turn that is running when the program is replaced is not logged twice, and the note covers it too.
