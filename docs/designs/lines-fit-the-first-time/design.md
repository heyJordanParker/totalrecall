# A summary fits its 512 bytes in fewer tries

## Request

> update my prompts for claude-opus-5-6 using https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-6.

The prompt of the summaries takes the guide's advice on length limits.

> also use this in the various desings we have
> <cite>The maintainer, 25 December</cite>

Every item of the guide was checked against the designs, the code, and a day of real requests. The table under Architecture holds the result. One item changes something.

## Related requests

> total recall shouldn't know claude AND still be extremely fast with no delays
> <cite>The maintainer</cite>

## Problem

An agent reads a new message as its first 512 bytes until its summary is there. A summary over 512 bytes goes back to the model, up to five times, and each try is a trip between two computers and a paid model call.

Half of the first answers are too long. On 22 December it was 261 of 528 in the live trace. On 25 December it was 92 of 180, asked again for real messages of two agents.

### Cause

The model writes more than it estimates. The guide names this: "aim for about 70% of it, because your replies come out longer than you estimate".

With it taken away: told to aim for 430 bytes, 47 of the same 180 first answers were too long.

With it back: 92 of 180.

## Why

An agent sees a finished summary of a new message sooner, and the maintainer's accounts pay for fewer calls.

## Goal

none

## Current state

The task names the limit twice, as 512 bytes and as a ruler of 512 dashes. It names no target below it.

## Solution

The task also names a target: 430 bytes, about 60 words. The limit stays 512.

## User's perspective

- **What gets better:** 29% fewer model calls for the same summaries, and half the tokens they write. No summary stayed over the limit, where 8 of 180 did.
- **What stays:** the limit, the five tries, the rules for what a summary keeps, and `zoom`, which gives each message whole.
- **What they give up:** a summary is about 8% shorter, and keeps 10.2 exact names, numbers, and paths of its source where it kept 11.2.

## UX

An agent gets a long message. Its next turn is more likely to show the summary than the first 512 bytes.

UX.md: none

## Architecture

```text
cli/src/prompt.ts
├─ SYSTEM        <- same, so its cache stays
├─ compressTask  <- changed: one sentence after the ruler
├─ mergeTask     <- changed: the same sentence
└─ tooLong       <- same
```

The sentence, exactly as it was measured, on its own lines between the ruler and what follows it:

```text
Aim for 430 bytes (about 60 words), because your lines come out longer than you
estimate.
```

1. **One Precedent?** Yes, UniiChat, with one sentence added to its task.
2. **Does it still hold?** Yes. The tree, the limit, and the tries stay.
3. **From first principles:** a line has to fit. The model misses a limit it aims at, so it needs a target below it.
4. **Does today's Architecture support it?** Yes. Two functions hold the task.
5. **One simple call?** Yes. No call changes.

Each wording ran the whole loop, up to five tries, on the same 90 real lines of one agent, with the program's own requests. A second agent's 90 lines repeated the two that matter:

| Wording | First answers too long | Calls for 90 lines | Tokens written | Mean bytes | Exact facts kept |
| --- | --- | --- | --- | --- | --- |
| Today | 51 | 181 | 129,900 | 466 | 11.6 |
| "about 70% of that limit" | 44 | 150 | 79,678 | 441 | 10.8 |
| **430 bytes** | **32** | **132** | **63,535** | **429** | **10.6** |
| 360 bytes | 23 | 113 | 45,833 | 413 | 9.9 |
| Second agent, today | 41 | 154 | 98,246 | 444 | 10.8 |
| **Second agent, 430 bytes** | **15** | **106** | **47,484** | **406** | **9.8** |

430 is taken over 360, because a fact a line drops is found again only by opening it.

**Every other item of the guide,** and what the program does:

| The guide | Here |
| --- | --- |
| Start at `medium` effort | Claude Code sets a turn's effort. Summaries run on Haiku at `high`, as UniiChat's do, and the guide is about Opus |
| 128,000 output tokens, streamed, for agent turns | Claude Code sends that, and the filter leaves it |
| At least 16,000 output tokens for a compaction | A summary may take 32,000. The longest of 275,716 Haiku answers in a day took 11,858 |
| The 1-hour cache for long commands | The filter's marks take the duration Claude Code sent |
| New instructions and tools go in a later message, not in the system prompt | [Changed files](../edited-file-moves-once/design.md) and [changed tools](../tools-follow-the-chat/design.md) follow the chat |
| Do not ask a refused request again | The API refused four summaries on 24 December. Each line was cut from its source, and none was asked again. Claude Code moves a refused turn to another model |

- **Decisions:** none added.
- **What it costs:** 25 more input tokens for each summary.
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

UniiChat, as in [Precedent.md](../../../cli/Precedent.md), with one deviation more:

```diff title="cli/Precedent.md"
+- Deviation: a summary's task also names a target of 430 bytes under the limit of 512 <- half of the
+  first answers were over the limit, and each new try here crosses between two computers.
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

[The size of a hand-out](../summary-pull-size/design.md) set how summaries travel to the model and back. That stays.

## Overlaps

none

## Plan

1. Write the test below, and see it fail.
2. Add the sentence to `compressTask` and `mergeTask`.
3. Add the line to `cli/Precedent.md`, and the change to `CHANGELOG.md`.

## Verification

- `cli/tests/filter.test.ts`: the task of a message and the task of a merge both name the 430-byte target between the ruler and the input. It fails on `main`.
- `cd cli && bun test tests/cache.test.ts tests/cache-import.test.ts tests/cache-after-import.test.ts tests/cache-branch.test.ts` passes.

After the release, one hour of summaries on the server: the median answer of the Haiku requests writes fewer tokens than the 284 of the day before.

## Done when

- `bun run check` passes with the new test, and that test fails on today's `main`.

## Revisions

1. The first design.
