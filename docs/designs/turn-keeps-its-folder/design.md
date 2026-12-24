# A command that changes the folder no longer makes a turn write itself again

## Request

No request asks for this. It comes from the Decision [A turn reads as much from the cache as recall can reach](../../architecture/decisions/0002-a-turn-reads-from-the-cache.md): "a turn that reads less than its unchanged start is a bug."

## Related requests

none

## Problem

An agent runs `cd` in the middle of a turn. Its next request then writes everything the turn has done so far again, up to 160,000 tokens.

In one hour, this happened in 15 requests of four sessions and wrote 1,129,260 tokens. All Opus sessions together wrote 7,342,338 tokens in that hour, so it is 15% of them.

One case: an agent had worked for 26 minutes in one turn and changed to a worktree's folder. The next request read 107,498 tokens from the cache and wrote the other 159,763.

Claude Code also drops the model's earlier thinking when the text before it changes. It recorded such a drop for three of these requests, each with "none" as its own change.

### Cause

`rewrite` in `cli/src/filter.ts` puts the line `device: <computer>:<folder>` right after the chat, before the turn's own steps. The folder comes with each request, from the session's current folder. When the folder changes, that line changes, and everything behind it is written again.

I ran one test in a copy of the code: a turn's first request from one folder, then its second from another, comparing the first message.

With the cause taken away, so that the turn keeps the folder it began in: the test passes, and so do the other 118 tests of the file.

With it back: the test fails, and the only difference is `device: mac:/work` against `device: mac:/work/x`.

## Why

The person's Claude accounts last longer, each step after a folder change starts sooner, and the agent keeps its earlier thinking.

## Goal

none

## Current state

The person's agent changes its folder. Its next step waits until the whole turn is written again, and the person's account pays for it.

## Solution

A turn keeps the `device:` line it began with to its end, as it already keeps its view of the chat and its list of branches.

## User's perspective

- **What gets better:** a folder change costs nothing.
- **What stays:** the agent still learns its new folder, because Claude Code tells it in a note of its own at that step. The next turn's `device:` line names the new folder.
- **What they give up:** nothing.

## UX

An agent runs `cd` in a turn. Its next request reads the chat and the turn's steps from the cache, and writes only the new step.

UX.md: none

## Architecture

```text
Filter (cli/src/filter.ts)
├─ open: a turn starts
│  └─ OpenTurn (cli/src/turn.ts)
│     ├─ view, branches, front: kept to the turn's end, as today
│     └─ device: the computer and folder of its first request   <- new
└─ rewrite: each request of the turn
   └─ the "device:" line comes from the turn   <- changed: was from the request
```

1. **One Precedent?** Yes, UniiChat, whose turn only grows at its end.
2. **Does it still hold?** Yes. This removes a place where a turn changed in its middle.
3. **From first principles:** what stands before a turn's steps is fixed when the turn starts, so it is stored once, with the turn.
4. **Does today's Architecture support it?** Yes. `OpenTurn` holds exactly these parts, and is saved for a restart.
5. **One simple call?** Yes. Callers of `Filter` see no change.

- **The token count request** uses the turn's line too, when a turn is open.
- **The log keeps the request's own folder.** Each logged tool call still names the folder of the request that brought it.
- **The data:** the saved `.turn` file gains `device`. A turn saved by an older version has none, so it uses its request's.
- **Decisions:** none added.
- **What it costs:** nothing is added to a request or to the suite but one test.
- **Undo:** revert the commit and release. An older version ignores the extra field.

## The totalrecall program, `cli/`

### Capabilities

No line changes:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.

### Precedent

UniiChat, as in [Precedent.md](../../../cli/Precedent.md). No deviation changes.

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

- [An edited instruction file no longer makes an agent write its whole prompt again](../edited-file-moves-once/design.md) keeps the text before the chat. This keeps the text between the chat and the turn's steps.

## Overlaps

none

## Plan

1. Write the test below and see it fail.
2. Keep the device in `OpenTurn`, and write the line from it.

## Verification

In `cli/tests/filter.test.ts`:

- A turn's second request comes from another folder: its first message is the same as before.
- The same holds when the program restarts between the two.
- The next turn's `device:` line names the new folder.
- A tool call logged from the second request names the second folder.

After the release, in the first hour of oneclaude's request log, no request that follows a folder change inside a turn writes the turn again.

## Done when

- `bun run check` passes with these tests, and the first two fail on today's `main`.
- `cd cli && bun test tests/cache.test.ts` reads at least the share it reads today.

## Revisions

1. The first design.
