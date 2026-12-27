# `zoom` reads a message's number also when it comes as text

## Request

> make sure totalrecall is FAST & reliable
> <cite>The maintainer</cite>

## Related requests

none

## Problem

An agent reads an earlier message whole with `zoom`. When Claude writes the number as text, as in `{"id":"214","n":"1"}`, `zoom` answers "No agent is named 214." In a trial on Opus 5.6 Claude got that answer three times and gave up. It then told the person that it could not confirm which files it had read.

From 20 to 27 December, 23 calls in the histories on the computer that holds the chat wrote the number so, beside 5,869 that wrote it as a number.

## Why

An agent that reaches for an earlier message gets it, and answers from it.

## Goal

none

## Current state

`date` takes a number in either form. `zoom` takes only a number, and reads any text as an agent's name.

## Root cause

1. `zoom` takes one `id` that is either a message's number or an agent's name.
2. The program tells them apart by the JSON type of the value.
3. Claude picks that type, and the tool's description allows both.

**Root cause:** the type of the value decides what it means, and the caller doesn't know that.

**Also causes:** nothing else found. `n` and `at` come as text in the same calls, and would be refused next.

**Proof:** `zoom` in `cli/src/routes.ts` answers every text that names no open branch with "No agent is named". All 23 calls in the histories have this form.

**Decided by:** the totalrecall orchestrator

## Solution

`zoom` looks for an agent of that name first, and else reads the text as a number. `n` and `at` are read as numbers too.

## Ways

| What has to be true | A name first, else a number | Only a number for `id`, and a second field for a name |
| --- | --- | --- |
| The 23 calls get their message | yes | no, a number as text is still text |
| `zoom("Name")` works as the prompt and old messages say | yes | no |

## User's perspective

- An agent gets the message in both forms.
- An agent's name is found as today, also one made of digits.
- A text that is neither gets today's answer.

## UX

No `UX.md` changes.

## Architecture

```diff title="cli/src/routes.ts, what zoom does with a text"
  an open branch has this name  -> its chat
+ it is a number                -> that message
  else                          -> No agent is named ...
```

1. **One Precedent?** UniiChat, whose tool takes numbers. The name is ours, as today.
2. **Does it still hold?** Yes.
3. **From first principles:** what the text says tells a number from a name.
4. **Does today's Architecture support it?** Yes. The mod asks for a subagent of that name, and then the program answers. Both stay.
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

Designs: [A long turn starts again from the view](../long-turn-compacts-sooner/design.md) sends an agent to `zoom` for its own earlier steps, so it ships with this one.

Other projects: none.

## Overlaps

none

## Verification

In `cli/tests/branches.test.ts`:

- `zoom` with a message's number and `n` as text gives the message whole. Red today.
- `zoom` with the name of an open branch gives its chat, also when the name is a number.
- `zoom` with a text that is neither says that no agent has that name, as today.

## Done when

- `bun run check` passes with these tests.

## Revisions

- 1: the first design.
