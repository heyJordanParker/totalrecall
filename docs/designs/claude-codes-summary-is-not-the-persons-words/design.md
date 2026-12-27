# An agent never reads Claude Code's own summary as the person's words

## Request

> make sure totalrecall is FAST & reliable
> <cite>The maintainer</cite>

## Related requests

none

## Problem

When the program can't give Claude Code the chat's view in time, Claude Code compacts the session with a summary it writes itself. The chat logged eight of these summaries as the person's words from 23 to 27 December, among them the project manager's and totalrecall's own. Each is a text of more than 10,000 characters that an agent wrote, and agents take the person's words as orders.

After one of them, totalrecall's next turn also sent its whole conversation, 472,593 tokens, because the program took the summary for a turn it had missed.

## Why

An agent can trust that what stands under `user` is what the person said.

## Goal

none

## Current state

A summary is left out of the chat only when it is the first thing in its message.

## Root cause

1. The program tells Claude Code's summary by its first words, "This session is being continued from a previous conversation".
2. When the conversation held an Artifact with other people's text, Claude Code puts a note before those words: the tag `<artifact-content-authored-by-others/>`, and one line. All eight begin with it, and the words follow at character 208.

**Root cause:** the program holds its own, shorter form of how a summary opens. Claude Code 2.1.358 finds its summaries by a pattern in which the note may come first.

**Also causes:** the whole conversation sent after a compaction.

**Proof:** in a copy of the program, a context that opens with the note and a summary. The chat logs both as the person's words. With Claude Code's form in place it logs neither, and the 137 tests of the filter pass.

**Decided by:** the totalrecall orchestrator

## Solution

The program tells a summary by the form Claude Code itself uses: the note, when there is one, and then the opening words.

## Ways

| What has to be true | The form Claude Code uses | The opening words anywhere in a message |
| --- | --- | --- |
| A summary after the note is never the person's words | yes | yes |
| A person who quotes a summary in their message is still logged | yes | no |

- **Anywhere in a message:** a person who pastes a summary under their own question would lose the question.

## User's perspective

- What stands under `user` is the person's.
- The turn after such a compaction reads the chat's view.
- The eight summaries already in the histories stay, because a history is never rewritten.

## UX

No `UX.md` changes.

## Architecture

```diff title="cli/src/history.ts, how a summary opens"
+ the note about Artifacts, one tag and one line, when there is one
  "This session is being continued from a previous conversation"
```

1. **One Precedent?** The form is Claude Code's own, whole.
2. **Does it still hold?** Yes. UniiChat logs only what the person and Claude said.
3. **From first principles:** a request doesn't say who wrote a message, so the text is the only sign, and Claude Code decides its form.
4. **Does today's Architecture support it?** Yes. One constant holds the form, and every use reads it.
5. **One call per action?** No call changes.

No file moves, and no Decision is added.

## The program, `cli/`

### Capabilities

None change:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.
- A person or an agent can bring in what is new since the last import.

### Precedent

UniiChat, as today.

### API

None change:

- `totalrecall import [--since <day>] [--tools] [--yes] [<export>…]`: brings past chats in.
- `totalrecall import --help`: prints the flags.
- `totalrecall serve`: keeps the chat, for cmod to run.
- `totalrecall/Filter`: writes each recall turn's request, for oneclaude.
- `totalrecall/Threads`: decides who writes in a thread, and which branch gets a mail.

### Depends on

cmod and the mod, as today.

## Related work

Decisions: none.

Designs: none that this changes.

Other projects: none.

## Overlaps

none

## Verification

In `cli/tests/filter.test.ts`:

- A context that opens with the note and a summary logs neither, and logs the words after it. Red today.
- A person's message that quotes a summary under their own words is logged whole, as today.

## Done when

- `bun run check` passes with these tests.

## Revisions

- 1: the first design.
