# A message that arrives during a tool call is in the chat

## Problem

An agent gets Board posts and other sessions' messages while it works, and needs them in later turns. Its own running turn reads each one. No later turn and no other branch does, because the chat never logs it. From 2026-12-22T12:00Z to 2026-12-23T07:08Z, 169 sessions with recall got 1,832 of these messages, and the chats hold none of them.

cmod adds such a message as context after a tool call. Claude Code sends that context in one of two forms:

- inside a `<system-reminder>`, in the tool's result, which the chat logs
- as a message with the role `system` and no tag, `tool.call hook additional context: <cmod-message …>`, which it does not log

The program looks for messages only in text that starts with a context tag, so it skips the second form.

Source: #th_rf4qodgcfh5c. The builder of #th_4ozkn2ym2wru found it in kept real requests.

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

## Overlaps

None.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes, UniiChat.
2. **Does it still hold?** Yes. This brings back what it promises.
3. **From first principles:** a message is worth logging because cmod sent it, whatever Claude Code puts around it. Claude Code alone writes messages with the role `system`, so all their text is context, and needs no tag to say so.
4. **Does today's Architecture support it?** Yes. `itemsOf` in `cli/src/history.ts` already treats a `system` message apart.

Two changes in `cli/src/history.ts`:

- **In a `system` message, every text block is read for messages.** In a `user` message only the tagged context is read, as today, so a person's words or a tool's output that quotes a message adds nothing.
- **A message's opening tag ends its line.** A rule that names the tag inside a sentence, such as "A `<cmod-message>` is a message from another session", can stand in the same block as a real message. Without this the text between them would be logged as the message.

The key stays the hash of the whole message, so one that Claude Code first sends in one form and later in the other is logged once.

### What a running session does when it loads this

Its conversation still holds the messages it missed since its last compaction. At its next turn the program logs them, by the rule it already has for a conversation that differs from its record. They go at the end of the chat, with that time. For the 17 running sessions with recall that is 202 messages, 101 of them in one session. Each says when it was posted, so a reader sees that it is old. Messages from before a session's last compaction stay lost to the chat, and the Board has them.

### What was ruled out

- **Skip the missed ones.** It takes a second rule that marks a message as logged when it is not.
- **Match `tool.call hook additional context:`.** Those are Claude Code's words, and they changed once already.

## Verification

`cd cli && bun test tests/filter.test.ts`, with new tests that fail on today's code:

- a message in a `system` message with no tag is logged once, as `work`, without the words Claude Code puts before it
- two messages in one `system` message are two entries
- the same message in the other form in a later request adds nothing
- a rule that names the tag, before a real message in the same block, leaves only the real message in the log

And tests that hold what must not change: a tool's output or a person's words that quote a message add nothing, and a tagged one is logged once.

## Done when

Checked before the release:

- `cd cli && bun test` passes, with the new tests.
- The 5 kept real requests, run through the built `Filter`, log both of their mid-tool messages, each once. Four of the five log neither today. A trial of this change logs both in all 5.

## Revisions

- 1: the first.
