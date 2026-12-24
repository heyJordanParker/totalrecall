# An edited instruction file no longer makes an agent write its whole prompt again

## Request

No request asks for this. It comes from the Decision [A turn reads as much from the cache as recall can reach](../../architecture/decisions/0002-a-turn-reads-from-the-cache.md): "a turn that reads less than its unchanged start is a bug."

## Related requests

none

## Problem

A person edits a rule that every agent loads. Each agent with recall then writes its whole prompt again, about 110,000 tokens, for an edit of a few lines.

In four hours, the program's log held 39 such turns:

| What changed | Turns | Tokens written |
| --- | --- | --- |
| An instruction file | 22 | 2,601,360 |
| A list of tools, agents, or Skills | 17 | 1,360,548 |

One case: a commit changed two lines of a shared rule file. An agent's turn 21 minutes later read 19,922 of 129,842 tokens from the cache and wrote the other 109,920. The shared instructions had 20 such commits in the 16 hours before.

### Cause

`held` in `cli/src/filter.ts` keeps the text before the chat that an agent's turns share. It lets a new text in after a fixed number of turns: two for the instruction files, five for the lists. Everything behind the text is then written again. One edited file sent behind the chat costs about 2,500 tokens a turn, so two turns save 5,000 tokens and the move costs 110,000. The program also keeps the shared text in memory only, so every restart lets each edit in at once.

I ran two tests in a copy of the code, each comparing the text before the chat:

- a turn, a restart, then a turn with one edited file
- a turn, then eight turns with one edited file

With the cause taken away, so that the shared files outlive a restart and do not move after two turns: both pass, and the text before the chat stays the same.

With it back: both fail, because the text before the chat changes.

## Why

The person's Claude accounts last longer, and the first answer of a turn starts sooner, because the model reads the prompt from the cache.

## Goal

none

## Current state

The person edits a rule. Each agent follows it from its next turn on. Its second turn after the edit writes the whole prompt again, and so does the first turn after each restart of the program.

## Solution

An agent keeps the text before its chat, also through a restart. A turn whose own text differs gets the difference behind the chat, as today. The shared text changes only once those differences have cost as much as one move.

## User's perspective

- **What gets better:** an edited rule, Skill, or agent list costs a few thousand tokens a turn in place of a whole prompt.
- **What stays:** every turn has every rule, list, and system prompt in its newest version, from the first turn after the edit.
- **What they give up:** nothing. A turn after an edit sends the changed file in addition to its old copy, for more turns than today.

## UX

A person changes a shared rule file. An agent's next turn follows the new rule and reads the chat from the cache, and so do the turns after it. When the changed files have been sent about as many times as fill one prompt, one turn writes the prompt again with all the new files in place.

UX.md: none

## Architecture

```text
Filter (cli/src/filter.ts)
├─ a turn starts
├─ Shared: one record for each agent, by its main session   <- changed: was three maps in memory
│  ├─ system prompt, instruction files, lists
│  └─ spent: the characters of difference sent since the last move   <- new
├─ the turn's own text equals the shared one: send it as it is
├─ it differs: send the difference behind the chat, and add its length to spent
└─ spent reaches the length of the system prompt, files, lists, and view: move
   └─ all three take this turn's text, and spent starts at 0
Sessions (cli/src/sessions.ts)
└─ <main session>.shared: the record, read back after a restart   <- new
```

1. **One Precedent?** Yes, UniiChat, whose one text before the chat stays the same for every turn.
2. **Does it still hold?** Yes. It comes closer to UniiChat.
3. **From first principles:** a move costs one whole prompt, and a kept difference costs its own length each turn. So the text moves when the two are equal, which never costs more than twice the best choice. This is the known answer to the ski rental problem.
4. **Does today's Architecture support it?** Yes. The difference behind the chat, the kept front of a turn, and a kept file beside `.tools` all exist.
5. **One simple call?** Yes. Callers of `Filter` see no change.

- **One record, one move.** Today the prompt, the files, and the lists move apart, and each move writes the whole prompt. Together, one write takes in every edit.
- **An hour without a turn moves it for free.** The cache lasts one hour. When the agent's last turn is older, the turn takes its own texts and `spent` starts at 0.
- **A part this session does not have** stays as it is in the shared record, as today.
- **A move happens only at the start of a turn.** A turn keeps the front it began with to its end, as today.
- **Loaded tools stay as they are.** They stand before everything and can not follow the chat, so `LIST_MOVES_AFTER` stays for a tool's changed definition only. `RULES_MOVE_AFTER` goes.
- **The data:** a new file `<main session>.shared`, written at the start of a turn that changed the record.
- **Decisions:** none added.
- **What it costs:** one file of about 60 KB is written at the start of a turn whose text differs. The suite takes 18.1 seconds of processor time today and must stay there.
- **Undo:** revert the commit and release. Nothing then reads the `.shared` files.

## The totalrecall program, `cli/`

### Capabilities

No line changes:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.

### Precedent

UniiChat, as in [Precedent.md](../../../cli/Precedent.md). The deviation on the shared text gains its rule:

```diff title="cli/Precedent.md"
   text the program keeps for an agent, also through a /compact, and an agent's branches share one
-  system prompt. What only one branch holds follows the view <- UniiChat has one session, never
-  empties it, and writes its one text itself.
+  system prompt. What differs in a turn follows the view, until that has cost as much as writing
+  the prompt again <- UniiChat has one session, never empties it, and writes its one text itself.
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

- [The branches of one agent share the rules before the view](../one-start-per-agent/design.md) added the shared files and the move after two turns. This replaces the two turns.
- [An agent keeps the lists of its Skills, agents, and tools](../lists-stay/design.md) added the move after five turns. This replaces it for the lists.
- [The branches of one agent share its system prompt](../one-system-prompt/design.md) kept the shared prompt in memory only. This keeps it through a restart.
- [A tool an agent loaded once stays in the list of tools](../loaded-tools-stay/design.md) added the `.tools` file, whose shape this copies.

## Overlaps

none

## Plan

1. Write the tests below and see them fail.
2. Keep one `Shared` record for each agent in place of the three maps, with `spent`, and save it.
3. Rewrite the lines of `cli/CLAUDE.md` and `cli/Precedent.md` on the shared text. `cli/CLAUDE.md` stays under 10,000 characters.

## Verification

In `cli/tests/filter.test.ts`, each against the text before the chat:

- The program restarts, and a turn with one edited file, one edited list, and another system prompt sends the same start and view, with each difference behind the view.
- Eight turns with one edited file send the same start.
- The turn at which the differences sent add up to the prompt's length sends all the new texts before the chat, and nothing behind it. The turn before it does not.
- Two branches with two texts, turn by turn, change the shared text once in that length, not each turn.
- A turn more than an hour after the agent's last one sends its own texts before the chat.

The tests on "a second one in a row" and "5 turns in a row" for files, lists, and the prompt describe the rule this replaces, so they change with it. The one for a loaded tool's definition stays.

After the release, the program's log of the first hour names no turn that missed because of an instruction file or a list, except a move or a turn an hour after the last.

## Done when

- `bun run check` passes with these tests, and each new one fails on today's `main`.
- `cd cli && bun test tests/cache.test.ts` reads at least the share it reads today.
- The suite's processor time stays within 5% of today's, both measured in the same minutes.

## Revisions

1. The first design.
2. Built as designed, with two points settled. The length of the prompt leaves out the tools, because they stand before everything and a move never writes them again. A list the shared text lacks moves everything at once, because adding it before the chat writes the prompt again anyway. The record's functions are in `cli/src/start.ts`.
