# An agent whose tools change reads its prompt from the cache

## Request

> 3. high cache hit rate (97% was our last I think)
> > <cite>The maintainer</cite>

A turn whose tools differ from the last turn's writes only the difference, and reads the rest of its prompt from the cache.

## Related requests

> make sure totalrecall is FAST & reliable
> > <cite>The maintainer</cite>

## Problem

The maintainer pays for a whole prompt each time the tools change between two turns of one agent. The tools come first in a request, so a change of one tool writes everything after it again.

On 24 December, from 05:30Z to 22:30Z, the program's log named 24 such turns. They read nothing from the cache and wrote 3.4 million tokens.

- In 11, an agent had loaded a tool for the first time, such as `SendMessage` or `Monitor`.
- In 8, `ScheduleWakeup` came or went between two sessions of one agent, on the day a settings file denied it.
- In 5, `zoom` and `date` came or went.

One case: an agent loaded `CronDelete`, whose definition is 389 characters. Its next turn wrote 188,522 tokens.

### Cause

The program puts each request's own tools before the chat. The rest of the text there is one kept record, and a turn sends what differs after the chat. The design of that record held that tools can not follow the chat. They can. Anthropic documents [tool changes in a conversation](https://platform.claude.com/docs/en/build-with-claude/mid-conversation-system-messages): a `system` message adds or removes a tool, and the prompt before it stays cached. Claude Code already sends both beta headers this needs.

I sent one prompt of 18,750 tokens through oneclaude to Opus 5.6, with Claude Code's own headers:

- **With the cause taken away,** the change follows the chat. Each turn read all 18,750 tokens. The model called a tool added by its definition, called `Read` with another description, and said it has no `Read` once that was removed.
- **With it back,** the list before the chat holds the same new tool, or the same tools in another order. Each turn read 0 and wrote about 18,800.

## Why

The maintainer's Claude accounts last longer, and an agent's answer starts sooner.

## Goal

"high cache hit rate"

## Current state

An agent loads a tool, or two of its sessions hold different tools. The next turn writes the whole prompt.

## Solution

The list of tools joins the record an agent keeps of the text before its chat. A turn sends that list as it is, and after the chat it adds, replaces, or removes what differs in its session. The list changes with the rest of the record: once the differences have cost as much as writing the prompt again, or an hour after the last turn.

## User's perspective

- **What gets better:** a tool that comes or goes costs its own definition, about 2,000 tokens for the largest one seen, in place of a whole prompt.
- **What stays:** an agent can call each tool its session has.
- **What they give up:** a tool one branch loaded reaches the other branches, and the agent after a `/compact`, only once the list has taken it in. Until then the agent loads it again with one search, as Claude Code does.

## UX

An agent loads `CronDelete` with a search. On its next turn it can still call it, and the turn reads its prompt from the cache.

UX.md: none

## Architecture

```text
Filter (cli/src/filter.ts)
├─ a turn starts
├─ the agent's record (cli/src/start.ts), saved as <main session>.<model>.shared
│  ├─ system prompt, instruction files, lists
│  └─ tools: each definition, and whether a search loaded it   <- new
├─ tools of the request: the record's tools, in the record's order   <- changed
│  └─ behind them, each deferred tool of this request the record does not name
├─ after the chat, in a system message behind the turn's words   <- new
│  ├─ tool_addition by definition: a tool the record lacks, or holds in another text
│  └─ tool_removal by name: a tool of the record this session lacks
└─ startAfter: counts these differences with the others, and moves all in one turn
Sessions (cli/src/sessions.ts)
└─ <main session>.tools   <- deleted, with held, loadedBy, and TOOL_MOVES_AFTER
```

1. **One Precedent?** Yes, UniiChat, whose list of tools never changes.
2. **Does it still hold?** Yes. The tools were the last part before the chat that changed between turns.
3. **From first principles:** the text before the chat is one fact for each agent and model, stored once. What a session holds differently is worked out from its request.
4. **Does today's Architecture support it?** Yes. The record, its rule for a move, and its file exist. The tools' own record and rule go.
5. **One simple call?** Yes. Callers of `Filter` see no change.

**Which tools a session lacks:**

- One that Claude Code took away with a `tool_removal`.
- One that Claude Code sends other sessions from the start, and that this request does not hold, such as `ScheduleWakeup`.
- Never one that a search loaded, only because this request does not hold it. Claude Code leaves out what a session did not load, and the agent can call it, as today.

**When the record takes in a turn's tools,** they are its request's tools that are not deferred, the tools it loaded, and the record's loaded tools it does not lack.

**Four rules of Anthropic's API,** each one run against it:

- A name may stand once in `tools`, so a deferred tool of the request is left out when the record names it.
- A removal has to name a tool that `tools` or an earlier block declares.
- A search in the same turn does not bring back a removed tool, so a turn removes only the ones named above.
- The `system` message follows the turn's first words, before Claude's first step. When Claude Code sent one there, the changes go first in it, and its other fields, such as the effort, stay.

A request without the header `inline-tools-2026-09-15` sends its own tools before the chat and leaves the record's alone.

- **A turn keeps its changes to its end,** as it keeps the record's text, also through a restart.
- **The data:** the `.shared` file gains the tools. One saved before takes them from the agent's next turn, and nothing else in it moves.
- **Decisions:** none added. It carries out [Decision 2](../../architecture/decisions/0002-a-turn-reads-from-the-cache.md).
- **What it costs:** each agent's first turn after the update can write its prompt once. A turn sends its differences again until the list takes them in. The program's suite takes about 22 seconds of processor time and stays within 5% of it.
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

UniiChat, as in [Precedent.md](../../../cli/Precedent.md). The deviation on the shared text gains the tools:

```diff title="cli/Precedent.md"
-- Deviation: the instruction files and the lists of tools, agents, and Skills before the view are one
+- Deviation: the tools, the instruction files, and the lists before the view are one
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

- [An edited instruction file no longer makes an agent write its whole prompt again](../edited-file-moves-once/design.md) made the record. This puts the tools in it, and corrects its line that tools can not follow the chat.
- [A tool an agent loaded once stays in the list of tools](../loaded-tools-stay/design.md) added the `.tools` file and the move after five turns. This replaces both.

## Overlaps

none

## Plan

1. Write the tests below and see them fail.
2. Put the tools into the record in `start.ts`, send the differences after the chat, and delete the `.tools` record.
3. Rewrite the lines on the tools in `cli/CLAUDE.md`, which holds 9,989 of 10,000 characters, and in `cli/Precedent.md`. Write the changelog's entry.

## Verification

In `cli/tests/filter.test.ts`, where "the start" is the tools that are not deferred, the system prompt, and every block up to the end of the view:

- Two sessions of one agent whose tools differ by one that Claude Code sends from the start send the same start. The one without it removes it after the chat.
- After a session loads a tool, or holds another definition of one, its next turn sends the same start and that definition after the chat.
- A tool Claude Code took away is removed in that session only, and a loaded tool the request does not hold is not removed.
- The list takes in the differences once they have cost the prompt's length, or an hour after the last turn, together with the files and the lists.
- A turn keeps its tools and its changes to its end, through another branch's turn and a restart.
- An effort Claude Code set behind the turn's words stays when the turn has tool changes.
- No name stands twice in `tools`, and each removal names one there.
- A request without the header sends its own tools, and the record stays.

`cli/tests/cache.test.ts` counts a tool added after the chat as Anthropic does, and still reads at least the 98.5% it reads today.

One real session with recall on the built program loads a tool. Its next turn calls that tool and reads its prompt from the cache.

After the release, one hour of the program's log names no turn that missed because its tools changed, except each agent's first turn and a move.

## Done when

- `bun run check` passes with these tests, and each new one fails on today's `main`.
- The real session holds.

## Revisions

1. The first design.
