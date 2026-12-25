# A turn that compacts is saved once

## Request

None from the maintainer. The builder of [A branch with recall compacts too](../branches-compact-too/design.md) saw it in a test agent. A count of the live chats found it 43 times.

## Related requests

none

## Problem

An agent with recall can read, as the person's own words, a text the person never wrote. When a session compacts before its turn is saved, its next context opens with the chat's view and that turn so far. The program saves the whole text with kind `user`, split over several messages because it is long.

The live chats hold 43 such texts in 189 messages, 5,414,420 bytes, from 17 to 24 December. 28 are in the global chat and 15 in one agent's chat for one project. Each repeats lines of the chat and the steps of a turn that is also saved by itself. The summaries above them then name the person as the source.

### Cause

`VIEW` in `cli/src/history.ts` recognizes the text that opens a context only when it ends with `</chat>`. `/view` in `cli/src/routes.ts` adds the session's open turn after that tag, from `Branches.own()` in `cli/src/branches.ts`. The rule was written for the view alone, and never met the text with an open turn.

## Why

An agent trusts the person's words most. A message that names the person must be the person's.

## Goal

none

## Current state

A view alone that opens a context is never saved. A view with an open turn is saved as the person's words.

## Solution

The program recognizes both texts it can answer `/view` with. The line that starts the open turn is written once, and the code that recognizes it reads the same constant.

## User's perspective

- An agent's memory holds each turn once, and the person's words are only theirs.
- They give up nothing. A turn that goes on after its compaction still reads its steps so far whole. A turn that a new message opens reads them in the chat, once.

## UX

None changes.

## Architecture

```
/view answers
├── the chat's view                         never saved, as today
└── the chat's view + the open turn         ~ never saved, was saved as the person's words
```

1. **One Precedent?** Yes, UniiChat, whose view is never a message of the chat.
2. **Does it still hold?** Yes.
3. **From first principles:** the program wrote the text, so it is never something a person said.
4. **Does today's Architecture support it?** Yes. The rule that skips the view gains its second form.
5. **One call per action?** Yes, `/view`.

### How the program does it

- `history.ts` exports `OWN_TURN`, the line `This session's turn so far, not yet in the chat:`. `Branches.own()` writes it, and `VIEW` accepts either the end of the text or that line after `</chat>`.
- `opensContext` and `isCompactionText` read `VIEW`, so the turn's start, its rewritten request, and the log agree.
- `history.ts` exports `opensTurn`, the one rule for which message opens a turn. `turnStart` and `rewrite` in `filter.ts` both read it.
- `history.ts` exports `openTurnIn`, the open turn inside the text `/view` answered with. When the turn goes on, `rewrite` puts it after the newest view. When a new message opens a turn, `rewrite` leaves it out, because the chat holds those steps by then.

`rewrite` drops every block that opens a context, and writes the newest view in its place. So with the wider `VIEW` alone, an agent that compacts in the middle of a turn would lose its steps so far.

Rejected: the open turn inside the `<chat>` tags. Its steps have no ids, and every line there has one.

### What it costs

Nothing at run time. The 43 texts stay, because the chat is a log that is only added to. No Decision is added.

## The totalrecall program, `cli/`

### Capabilities

None change. These are all of them:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.

### Precedent

UniiChat, as today.

### API

None change. These are all of them:

- `totalrecall import [--since <day>] [--tools] [--yes] [<export>…]`: brings past chats in.
- `totalrecall import --help`: prints the flags.
- `totalrecall serve`: keeps the chat, for cmod to run.
- `totalrecall/Filter`: writes each recall turn's request, for oneclaude.

### Depends on

- cmod
- The mod, `src/`

## Related work

- [A branch with recall compacts too](../branches-compact-too/design.md) lets branches compact, so more contexts open this way.

## Overlaps

none

## Plan

1. The test, red on today's code.
2. `OWN_TURN`, and the rule that reads it.
3. A line in `CHANGELOG.md`.

## Verification

In `cli/tests/branches.test.ts`: a session with an open turn compacts, and its next context opens with the answer of `/view` and new words. The chat then holds the first turn's words and the new words, and nothing else. Today it holds the view between them. A second test opens the next turn with a plugin's message. A third goes on with the same turn, and reads its steps whole after one view.

The rule also recognizes each of the 43 texts of the live chats, and `openTurnIn` returns the open turn of each.

## Done when

- `bun run check` passes with this test, and the suite is not slower.

## Revisions

- 1: the first design.
- 2: a turn that goes on after its compaction keeps its steps so far, which the first design lost. The count names every message the texts were split over.
