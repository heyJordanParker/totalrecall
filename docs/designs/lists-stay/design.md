# An agent keeps the list of its Skills, agents, and tools

## Problem

An agent needs three lists in every turn: the Skills it can run, the agents it can start, and the tools it can load. Claude Code sends each list once, then only its changes. After a compaction it sends them after Claude's first reply. The program keeps the start of a session and drops the turns between, so every turn after that first one has no list. The agent then guesses which Skills exist, or skips them.

In the 24 hours to 2026-12-23T07:20Z, 21,277 requests of 258 sessions ran that way, in 2,959 turns.

Source: #th_5g5ddtir4q6z. The builder of #th_4ozkn2ym2wru found it in kept real requests, and the orchestrator's own turn at 2026-12-23T07:02Z had no list.

## The totalrecall program, `cli/`

### Capabilities

None change. These lines stay as they are:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.

### Precedent

UniiChat, as today. Its tools are one fixed text before the view, for every turn. The deviation of the shared instruction files grows by the lists:

```diff title="cli/Precedent.md"
-- Deviation: the instruction files before the view are the text an agent's branches share, and what
-  only one session holds follows the view <- UniiChat has one session, and writes its one text itself.
+- Deviation: the instruction files and the lists of tools, agents, and Skills before the view are the
+  text an agent's branches share, and what only one session holds follows the view <- UniiChat has one
+  session, and writes its one text itself.
```

### API changes

None.

### Depends on

- [The mod](../../../src/Module.md): it names the main session of each branch, as today.

## Overlaps

None. Claude Code decides what the lists hold. The program chooses only where they stand.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes, UniiChat: one text of the tools before the view.
2. **Does it still hold?** Yes.
3. **From first principles:** a turn needs each list as it is now. Claude Code sends the session's whole conversation with every request, so the program works the lists out from it and stores nothing on disk.
4. **Does today's Architecture support it?** Yes. `cli/src/instructions.ts` already does this for rule files, and splits the lists out of a start.

### What a turn will hold

There are four lists: tools to load, agents, the instructions of MCP servers, and Skills. For each one:

- **The whole list** is the first one Claude Code sent since the session's start or its last compaction, wherever in the conversation it is. It goes before the view, where a start's lists stand today.
- **Every later change** follows the view, in the order it was sent, among the changed rules. A change is a later part of the same list, or the words that name what is no longer available. This is 1,000 characters a turn.

### What the branches of one agent share

A list is up to 60,000 characters, and two sessions of one agent often hold two versions with a few other lines. If each kept its own before the view, it would write the whole view again. So the branches share lists as they share rule files:

- **The first version of each list** the program reads for an agent stands before the view for all its branches. It stays until the program restarts.
- **A session with another version** gets the difference after the view: its lines the shared list lacks, under words that say they replace or join it, and the names it does not have. This is 1,500 to 2,500 characters a turn.
- **A session Claude Code has sent no list yet** gets one line after the view that says the lists before the chat are not yet its own. Its real lists come later in that same turn.

A session without branches keeps its own lists before the view, with no difference to say.

### What it costs

The same 392 turns as in the design of the shared start, first request of each turn, at the API's prices:

| | Most branches | Second | Together |
| --- | --- | --- | --- |
| 0.12.9, lists lost | $87.52 | $28.06 | $115.58 |
| 0.12.10, lists lost | $60.30 | $16.04 | $76.34 |
| **This design** | **$70.53** | **$20.22** | **$90.75** |
| Each session's own lists before the view | $88.04 | $29.26 | $117.30 |
| Shared, changed when 2 turns in a row differ, as files are | $80.69 | $23.81 | $104.50 |
| Shared, changed after 5 in a row | $70.97 | $20.86 | $91.83 |

Every request then reads the lists from the cache, 1.3 cents each. For the 21,277 requests of that day it is $280 at the API's prices. A session without recall pays the same, because Claude Code sends the lists in each of its requests.

### What was ruled out

- **The lists after the view.** They would be written in every turn, about 25,000 tokens each time.
- **Only the names of the Skills.** An agent picks a Skill by its description.

### What could go wrong

- **Claude Code changes the first words of a list.** Then the program finds none, and the turn runs without it, as today. A test on a real request's words fails when they no longer match a kept one.
- **The shared list grows old.** Its difference grows with it, and never past the list's own size. Every release restarts the program.

## Verification

`cd cli && bun test tests/instructions.test.ts tests/filter.test.ts`, with new tests that fail on today's code:

- lists sent after the first reply are before the view in the next turn, each once
- the same, in the form where one `system` message holds all of them, and in the form with one reminder for each
- a later change of a list follows the view, in its place among the changed rules
- two branches with other versions of a list send the same bytes up to the end of the view, and each request says that branch's own lines and missing names
- the shared list with its difference gives exactly the session's own list
- a session with no list yet gets the one line
- a session without branches has its own lists, and no difference
- a person's words or a tool's output that quote a list add nothing

`cd cli && bun test tests/cache.test.ts` still reads at least 95% for turns and for summaries.

## Done when

Checked before the release:

- `cd cli && bun test` passes, with the new tests.
- The 5 kept real requests, with one turn more, hold every Skill, agent, and tool of their newest lists through the built `Filter`. Today none holds any.
- The 392 turns through both built `Filter`s, on the real chats, cost at most $16 more than 0.12.10. The replay above gives $14.41.
- For each of those turns, the shared lists with their difference give exactly the lists Claude Code had sent that session.

## Revisions

- 1: the first.
