# The program starts a long turn again from the view

## Request

The maintainer, 27 December:

> why the f*ck would we have a window of 1M tokens? we should compact far sooner?

> also why is a uniichat context growing to such absurd side? don't we refresh the context to a fixed size every turn? that doesn't ake sense to me

## Related requests

The maintainer, 25 December, on cmod:

> We only want critical bug fixes.

This design needs nothing from cmod.

The maintainer, 13 December, on every session:

> we want 400k overall & 600k for opus

Claude Code keeps those sizes, in sessions with recall and without.

## Problem

An agent with recall works for an hour in one turn. The turn starts at 120,000 to 150,000 tokens, and each step adds to it. In a day and a half, 72 turns of 16 such agents passed 540,000. A step waited a median of 7 seconds below 200,000 tokens, and 10.6 above 400,000.

### Cause

1. The program writes each request. It puts the view in place of the earlier turns, and sends every step of the running turn whole.
2. So a request grows with the turn, until Claude Code compacts it near 567,000 tokens. The person's settings give that size.

**Root cause:** the program refreshes only where a turn begins. It copies UniiChat there, whose turns are short.

**Proof:** [evidence.md](evidence.md)

**Decided by:** the totalrecall orchestrator

## Why

Agents spend most of their work in long turns, and each step there comes sooner and costs less.

## Goal

none

## Current state

A turn grows to about 567,000 tokens. Then Claude Code compacts it, and the last tool's answer is lost.

## Solution

Once a running turn has grown by 130,000 tokens, the program opens it again from the newest view, as it opens a new turn. The next request holds the view, the turn's own prompt, and its newest steps. The older steps stand in the view as lines, and `zoom` reads each one whole. A request then stays near 280,000 tokens, and the last answer is always in it.

## Ways

| What has to be true | The program opens the turn again | A smaller Claude Code size for each session with recall |
| --- | --- | --- |
| A long turn stays near one size | yes | yes |
| It works in a terminal that is already open | yes | no, Claude Code reads its size when it starts |
| The last tool's answer is kept | yes | no |
| One owner compacts at each place | yes | no, Claude Code inside a turn and the program at its end |
| cmod stays as it is | yes | no |
| Claude Code's own copy shrinks in the turn | no | yes |

The last row costs little. The accepted design for the end of a turn clears that copy, and inside a turn it adds at most 0.5 seconds a step, pictures counted.

## User's perspective

- An agent's long turn goes on, with shorter waits, also in the terminals open now.
- After 130,000 tokens of work the agent holds its older steps as summaries. Today that comes after about 430,000.
- A session without recall changes nothing.

## UX

No `UX.md` changes.

## Architecture

```diff
  a request of a session with recall
  ├── tools, system prompt, files, lists      as today
- ├── the view of when the turn began
+ ├── the view of when the turn was last opened
  ├── the turn's prompt                       as today
- └── every step of the turn
+ └── its steps since then, and the newest before
```

- **The program** owns what Claude reads, at a turn's start and inside it.
- **Claude Code** owns its own copy. The design for the end of a turn shrinks it.

1. **One Precedent?** UniiChat, which starts each call from a fresh view and sends its newest messages whole. The program does the same inside a turn.
2. **Does it still hold?** Yes. UniiChat's own calls are short, so its code has no size inside one. That is the one deviation.
3. **From first principles:** Claude needs the view, its task, and its latest work. What came before is already in the chat.
4. **Does today's Architecture support it?** Yes. The program writes every request, and `.turn` keeps an open turn through a restart.
5. **One call per action?** No call changes.

### When a turn is opened again

- Each answer says how many tokens its request held. The first one after an opening is the turn's base, and the program keeps it in `.turn`.
- Once an answer is 130,000 above the base, the next request opens the turn again.
- It waits until the steps that go have their summaries, as a joining session waits today. Until then the turn grows.
- A turn the program first sees in the middle, such as a copy's, is opened at its newest steps at once.

### What the request holds

1. Everything `rewrite` puts before the view, with the tools and rules that steps loaded meanwhile. `front` and `rewrite` take them from before the cut, as they take them from before a turn.
2. The newest view.
3. The turn's prompt, the Skills loaded in this turn, and one line that says the earlier steps are in the chat above.
4. The newest steps, up to 80,000 characters, about 20,000 tokens. A picture counts as 16,000. The last step always stays, whatever its size.

The kept steps go without their thinking, because Claude's API ties thinking to the text before it. Anthropic says to remove it after a cut. New thinking is kept.

### What is stored

- **`.turn`** gains the base, the id of the first kept call, and the id of the last call without thinking. A restart sends the same request again. When the first id is gone, the turn starts at its prompt.
- **A branch** lands the steps that go, under a heading with its name, and stays open. Its file keeps every step and how many landed. So `zoom("<branch>")` reads all of them, and the turn's end lands only the rest.

### What gets worse

- **Claude Code uploads more in a very long turn,** because it no longer compacts inside it. Over 8,242 turns of four days, 1,088 of them with pictures, that adds at most 0.5 seconds a step, and nothing to 99 in 100 turns. The agent that takes the most screenshots waits 3.0 seconds for the first word at 200,000 to 300,000 tokens and 4.5 above 400,000, so it still gains.
- **Detail fades sooner.** The newest steps stay whole, and `zoom` reads the others. It cuts a tool's output at 30,000 characters, as today.
- **Each opening writes the view and the kept steps again.** The replay counts that: 29% fewer tokens read, for 7% less cost.
- **One huge answer still makes one large request.** The next step drops it.

### When the program can't answer

oneclaude holds a request through a restart of the program, as today. Only when the program stays away longer does Claude Code's own copy go out, and in a long turn that copy can now be larger than today's.

- **It fits the model's window:** Claude reads it whole for one step, and Claude Code compacts before the next, at its own size as today.
- **It is larger than the window:** Claude's API refuses it. Claude Code then compacts by itself and sends the same step again. In a trial with 1,358,780 tokens that took 45 seconds, once. The agent saw no error, read nothing twice, and finished with the right result.

So the turn goes on.

No file moves. The Precedent gets the deviation, and Decision 0001 gets a line that a turn is opened again inside.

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

UniiChat, with one deviation: a turn is opened again after 130,000 tokens, because agents here work for hours in one.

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

Decisions: [Recall copies UniiChat](../../architecture/decisions/0001-recall-copies-uniichat.md), [A turn reads from the cache](../../architecture/decisions/0002-a-turn-reads-from-the-cache.md), and [Recall knows no harness or client](../../architecture/decisions/0003-recall-knows-no-harness-or-client.md).

Designs: [A full session compacts at the end of its turn](../program-asks-for-compaction/design.md) limits what Claude Code uploads. It ships first or together with this one.

Other projects: none.

## Overlaps

Claude Code's compaction inside a turn stays as the fallback, also for a copy larger than the model's window. Its lost answer has a task of its own.

## Verification

In `cli/tests/`, each red today:

- A turn past the size is opened again, with its prompt, the last answer, and a loaded Skill whole.
- A branch does the same, stays open, and lands each step once.
- A restart of the program before and after the opening sends the same request.
- A tool and a rules file loaded before the cut still stand in the request.
- A last answer larger than the size is sent whole once.
- In the cache replay, a long turn misses only at an opening.

## Done when

- `bun run check` passes with these tests.
- A throwaway session with recall and a throwaway branch each pass the size twice in one turn on Opus 5.6, and finish a task that needs their first step.
- One working day after the release, no request of a session with recall passes 400,000 tokens, apart from a step with one huge answer.

## Revisions

- 1: a smaller Claude Code size for each session with recall.
- 2: the program opens the turn again, because revision 1 left out open terminals and gave a turn two owners.
- 3: what pictures add is measured, and what a long turn does while the program is away is tried.
