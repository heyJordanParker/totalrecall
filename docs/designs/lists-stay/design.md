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

- **One version of each list** stands before the view for all an agent's branches. It starts as the first one the program reads.
- **It moves to a newer version once 5 turns in a row hold that version.** One branch that still holds an old list does not move it, and an old list never stays. A rule file moves the same way, after 2 in a row. A move writes the view again, and a list has more versions in use at once than the rule files, so it waits for 5.
- **A session with another version** gets the difference after the view: its lines the shared list lacks, under words that say they replace or join it, and the names it does not have. This is 1,500 to 2,500 characters a turn.
- **A session Claude Code has sent no list yet** gets one line after the view that says the lists before the chat are not yet its own. Its real lists come later in that same turn.

### When Claude Code changes the words of a list

The program finds a list by its first words. When they change, it finds none, and says so to the agent and in its log. The person hears nothing of it in a reply, as they can not fix it:

- **When it speaks.** The request has the tool that needs the list (`Skill`, `Agent`, or `ToolSearch`), the session ran a tool in an earlier turn since its start or last compaction, and the conversation holds no such list. By then Claude Code has sent it.
- **What the agent reads**, after the view, in every such turn: `This turn has no list of Skills. totalrecall found none in what Claude Code sent.` The list's name changes with the list.
- **What the log says:** the same, once for each session and list.
- **Who fixes it.** New first words reach every session with recall at once, so totalrecall's own agent reads the line in its own next turn. A Fact in `.claude/CLAUDE.md` tells it what the line means: `A turn that says it has no list of Skills, agents, or tools means Claude Code changed the words the program finds that list by. File it at triage.`

The line is never false. A tool and its list come and go together: Claude Code 2.1.357, asked with each of the three tools denied in turn, sent neither the tool nor its list, and sent both for the other two. The transcripts of the recall sessions that ran in the last 24 hours hold 2,676 turns that came after a turn of their own that ran a tool:

| List | Turns that had it | Turns without it | Of those, in sessions that deny the tool | The line would be true |
| --- | --- | --- | --- | --- |
| Skills | 2,661 | 15 | 0 | 15 |
| Agents | 2,611 | 65 | 50 | 15 |
| Tools to load | 2,661 | 15 | 0 | 15 |

The 50 are one session of a project whose settings deny `Agent`, so its requests have no such tool and it gets no line. The 15 are the same turns in all three rows, in 3 sessions that truly had no list. A branch's first turn has no earlier turn of its own, so it gets the line above instead.

A session without branches keeps its own lists before the view, with no difference to say.

### What it costs

The same 392 turns as in the design of the shared start, first request of each turn, at the API's prices:

| | Most branches | Second | Together |
| --- | --- | --- | --- |
| 0.12.9, lists lost | $87.52 | $28.06 | $115.58 |
| 0.12.10, lists lost | $60.30 | $16.04 | $76.34 |
| **This design** | **$70.97** | **$20.86** | **$91.83** |
| Each session's own lists before the view | $88.04 | $29.26 | $117.30 |

The first version decides part of the price, so the same turns ran again with each agent's oldest and newest real version first, as another restart would give:

| Moves after | First version as it was | Oldest first | Newest first |
| --- | --- | --- | --- |
| 3 turns in a row | $94.94 | $96.69 | $96.61 |
| **5 turns in a row** | **$91.83** | **$98.36** | **$97.71** |
| 10 turns in a row | $90.70 | $111.90 | $103.82 |
| Never | $90.75 | $112.30 | $101.35 |

A bad first version costs $6.53 once after a restart, then the price is the first column's. 3 in a row would save $1.67 of that, and cost $3.11 more in every such 5 hours.

Every request then reads the lists from the cache, 1.3 cents each. For the 21,277 requests of that day it is $280 at the API's prices, and about $70 more for what its 2,959 turns write. A session without recall pays for its lists too, because Claude Code sends them in each of its requests.

### What was ruled out

- **The lists after the view.** They would be written in every turn, about 25,000 tokens each time.
- **Only the names of the Skills.** An agent picks a Skill by its description.

### What could go wrong

- **Claude Code changes the first words of a list.** The turn runs without it, and the line and the log say so from the next turn on.
- **The versions never repeat 5 times in a row.** Then the shared list stays, and the difference is what a turn pays, never more than the list's own size.

## Verification

`cd cli && bun test tests/instructions.test.ts tests/filter.test.ts`, with new tests that fail on today's code:

- lists sent after the first reply are before the view in the next turn, each once
- the same, in the form where one `system` message holds all of them, and in the form with one reminder for each
- a later change of a list follows the view, in its place among the changed rules
- two branches with other versions of a list send the same bytes up to the end of the view, and each request says that branch's own lines and missing names
- the shared list with its difference gives exactly the session's own list
- a session with no list yet gets the one line
- a version that 5 turns in a row hold becomes the shared one, and 4 turns do not move it
- a list with other first words, after a turn that ran a tool: the next turn names the missing list, and the log holds it once
- the same turn without the `Skill`, `Agent`, or `ToolSearch` tool names no missing list for it
- a session without branches has its own lists, and no difference
- a person's words or a tool's output that quote a list add nothing

`cd cli && bun test tests/cache.test.ts` still reads at least 95% for turns and for summaries.

## Done when

Checked before the release:

- `cd cli && bun test` passes, with the new tests.
- The 5 kept real requests, with one turn more, hold every Skill, agent, and tool of their newest lists through the built `Filter`. Today none holds any.
- The 392 turns through both built `Filter`s, on the real chats, cost at most $24 more than 0.12.10 from each of the three first versions. The replay above gives $15.49, $22.02, and $21.37.
- The 5 kept real requests with the first words of the Skills list changed name the missing list.
- For each of those turns, the shared lists with their difference give exactly the lists Claude Code had sent that session.

## Revisions

- 1: the first.
- 2: the shared list moves after 5 turns in a row, priced from three first versions, and a list the program can not find is named to the agent and in the log.
- 3: the line no longer asks the agent to tell the person, totalrecall's own agent acts on it, and false lines are counted for all three lists.
