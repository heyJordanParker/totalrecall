# An agent with an older process, or one on another model, no longer writes its whole prompt again

## Request

No request asks for this. It comes from the Decision [A turn reads as much from the cache as recall can reach](../../architecture/decisions/0002-a-turn-reads-from-the-cache.md): "a turn that reads less than its unchanged start is a bug."

## Related requests

none

## Problem

A person runs an agent as several sessions at once: a main session and its branches. Each session holds the rules and the system prompt from when its process started or last read them. When one of them is older, or runs another model, the agent's sessions write their whole prompts again, about 150,000 tokens each time.

In the first hour of 0.12.22, this hit six of the 23 turns of two such agents:

| Reason in the program's log | Turns | Tokens written |
| --- | --- | --- |
| The model changed | 3 | 482,948 |
| The system prompt changed | 3 | 435,605 |

Together that is 11% of what all Opus sessions wrote in that hour.

One case: the main session of an agent had been idle for hours, with the rules of the afternoon before. It took one turn at 07:05. That turn put its old system prompt and its ten old files in front, and wrote 140,984 tokens. The agent's five open branches hold nine files that differ from those. So each of their turns now sends about 45,000 characters more, until the text moves again.

### Cause

`startAfter` in `cli/src/start.ts` keeps the text that all sessions of an agent share. It adds up what every differing turn sends, in one count. The turn that brings the count to the length of the prompt moves the text to its own. It does not matter whether the other turns hold that text too.

I ran a probe on the real `startAfter`: 60 turns of one agent, and every sixth comes from a process with older texts.

With the cause there: the text moved to the old one, back to the new one, and to the old one again.

With the cause taken away, a model of the rule with one count for each text, over 120 turns:

| Turns | Moves today | Moves with a count for each text | All characters sent for it, today | With a count for each text |
| --- | --- | --- | --- | --- |
| An older process takes one turn in six | 7 | 0 | 3,710,600 | 1,328,000 |
| An edit, and an older process takes one turn in six | 7 | 1 | 3,670,600 | 1,609,400 |
| An edit that every session follows | 1 | 1 | 495,600 | 495,600 |
| Two texts, turn by turn | 13 | 0 | 6,499,200 | 3,384,000 |

The model adds to it. Claude Code writes another system prompt for each model, and each model has its own cache. The sessions of one agent share one text over all models, so a move by a session on one model also changes the start of every session on another.

## Why

The person's Claude accounts last longer, and the first answer of a turn starts sooner, because the model reads the prompt from the cache.

## Goal

none

## Current state

A person's agent has an old main session and several newer branches. About every seventh turn that differs writes the whole prompt again, and often with the older rules in front.

## Solution

The shared text moves to another text only once that text would have saved as much as the move costs. Each model an agent runs on has its own shared text.

## User's perspective

- **What gets better:** an older session of an agent costs only its own difference, in its own turns.
- **What stays:** every turn has every rule, list, and system prompt in the version its session holds. An edit that all sessions follow moves in the same turn as today.
- **What they give up:** nothing.

## UX

The person's main session wakes after hours for one turn. It gets its own rules behind the chat and reads the rest from the cache. The branches go on as before, and read theirs from the cache too.

UX.md: none

## Architecture

```text
Filter (cli/src/filter.ts)
├─ a turn starts, on a model
├─ SharedStart: one record for each agent and model   <- changed: was one for each agent
│  ├─ system prompt, instruction files, lists
│  ├─ at: when the last turn on it ran                <- new here: was the agent's, over all models
│  └─ others: each differing text seen, with what it would have saved   <- replaces spent
├─ for each of the others, at each turn:
│  └─ saved + (difference from the shared text) - (difference from the other text)
│     └─ zero or less: forget it
└─ one of the others has saved the length of the prompt: move to it, and forget the others
Sessions (cli/src/sessions.ts)
└─ <main session>.<model>.shared: the record, read back after a restart   <- changed name
```

1. **One Precedent?** Yes, UniiChat, whose one text before the chat stays the same for every turn.
2. **Does it still hold?** Yes.
3. **From first principles:** a move is worth it only when later turns hold the new text. The best guess of later turns is the turns so far. So each text needs its own count, and a turn that holds the shared text must count against the others.
4. **Does today's Architecture support it?** Yes. The record, its file, and the difference behind the chat exist. The model is part of the request.
5. **One simple call?** Yes. Callers of `Filter` see no change.

- **An hour without a turn** on this model still moves the text at once, because that model's cache is gone.
- **The log's reason for a miss** compares with the last turn on the same model too. Today it says that the model changed, also when the cause was a move.
- **The data:** `<main session>.<model>.shared` replaces `<main session>.shared`. The first turn after the release sets the record from its own texts. An agent whose sessions all hold one text writes nothing again for that. The upgrade deletes no old file, and nothing reads them.
- **Decisions:** none added.
- **What it costs:** the record holds each differing text seen since the last move, about 150 KB each. It is written at the start of a turn that changes it.
- **Undo:** revert the commit and release.

## The totalrecall program, `cli/`

### Capabilities

No line changes:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.

### Precedent

UniiChat, as in [Precedent.md](../../../cli/Precedent.md):

```diff title="cli/Precedent.md"
   text the program keeps for an agent, also through a /compact, and an agent's branches share one
-  system prompt. What differs in a turn follows the view, until that has cost as much as writing
-  the prompt again <- UniiChat has one session, never empties it, and writes its one text itself.
+  system prompt on each model. What differs in a turn follows the view, until another text would
+  have saved as much as writing the prompt again costs <- UniiChat has one session, never empties
+  it, and writes its one text itself.
```

### API

No call changes:

- `totalrecall import [--since <day>] [--tools] [--yes] [<export>…]`: brings past chats in.
- `totalrecall import --help`: prints the flags.
- `totalrecall serve`: keeps the chat, for cmod to run.
- `totalrecall/Filter`: writes each recall turn's request, for oneclaude.

### Depends on

- cmod, as today.
- The mod, as today.

## Related work

- [An edited instruction file no longer makes an agent write its whole prompt again](../edited-file-moves-once/design.md) added the record and its one count. This replaces the count.
- [The branches of one agent share its system prompt](../one-system-prompt/design.md) made the branches share the prompt. This limits it to one model.

## Overlaps

none

## Plan

1. Write the tests below and see the first three fail.
2. Give each differing text its own count in `start.ts`.
3. Keep the record, the time of the last turn, and the last request the log compares with for each model.

## Verification

In `cli/tests/filter.test.ts`, each comparing the text before the chat:

- An agent's sessions hold a new text, and one older session takes every sixth turn: the text never changes, also through a restart.
- Two branches with two texts, turn by turn: the text never changes. This replaces today's test, which expects one change.
- A session on another model with another system prompt takes turns between: the text of the first model's sessions stays the same.
- A long edit moves before the chat also when another file changes in every turn, as today.
- An edit that every session follows moves in the same turn as today. That test stays as it is.

After the release, in the first hour of the program's log, no turn gives the system prompt or the model as the reason of a miss, unless every session of the agent changed.

## Done when

- `bun run check` passes with these tests, and the first three fail on today's `main`.
- `cd cli && bun test tests/cache.test.ts` reads at least the share it reads today.

## Revisions

1. The first design.
2. The text moves to the one of the others that saved the most, also in a turn that holds another. Otherwise an agent with a long edit, and a short file that changes in every turn, sends the long edit in each turn for as long as it runs.
