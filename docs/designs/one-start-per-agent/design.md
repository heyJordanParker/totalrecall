# The branches of one agent share the rules before the view

## Problem

The person pays for every token a turn sends, and a token written to the cache costs twenty times one read from it. The view of the chat is about 100,000 characters of every request. The branches of one agent read the same chat, so a branch could read the view another branch already sent. Most can not, because the cache reads a view only when everything before it is the same.

What stands before the view today is the start of the branch's own session: the instruction files, the git status, the hooks' text, and each mod's note. A few hundred characters of it are different in each session, so the whole view is written again. The instruction files differ too. Each session keeps the text from its own start, and gets every later change after the view.

It happens in most turns of the two agents that run branches, for as long as they run them.

Source: the goal that branches run on their main session's cache.

### Measured

I replayed the kept chats from 2026-12-23T01:10Z to 2026-12-23T06:20Z through the program's own view code, with each branch's real start, later changes, loaded tools, Claude Code version, and Anthropic account. That is 278 turns of the agent with the most branches and 114 of the second.

- **The rules are the same nearly everywhere.** The starts held 8 and 4 different texts of the instruction files. Counted with the changes each session got since, 95% of the turns hold the text most branches hold at that time.
- **That text rarely changes.** Under the rule below it changed once for each agent in the five hours, when a rule was corrected.
- **What belongs to one session is small.** It is 10,000 characters a turn, against 39,000 for the files.

| First request of each turn | Most branches | Second most |
| --- | --- | --- |
| Share of the view read from the cache, 0.12.9 | 28% | 45% |
| The same, with this design | 48% | 72% |
| Cost against 0.12.9 | 31% less | 43% less |
| Before 04:13Z, when 0.12.9 went live | 35% less | 41% less |
| After it | 17% less | 47% less |
| Price at the API's rates, 0.12.9 | $87.51 | $28.07 |
| The same, with this design | $60.30 | $16.04 |

That is $39 less in 5 hours and 10 minutes.

The cost counts every character of the start, the view, and what follows the view, at the cache's prices. It is lower for a second reason: 0.12.9 sends a corrected file after the view in every turn, about 15,000 to 20,000 characters, and this design sends most of them once, before it.

### What this does not solve

- **A tool one branch loaded by search** joins its tool list, which comes before everything. Sharing the list would save 6% more for the agent with the most branches, and 12% for the second. It would show a session tools it never loaded, so it is left out.
- **The account.** oneclaude picks it, and each account has its own cache.
- **A session that Claude Code never told of a change.** It keeps the old text, as it does without recall.

## The totalrecall program, `cli/`

### Capabilities

None change. These lines stay as they are:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.

### Precedent

UniiChat, as today. Its chat has one text of instructions before the view, for every turn. Ours comes closer to that:

```diff title="cli/Precedent.md"
+- Deviation: the instruction files before the view are the text an agent's branches share, and what
+  only one session holds follows the view <- UniiChat has one session, and writes its one text itself.
```

### API changes

None.

### Depends on

- [The mod](../../../src/Module.md): it names the main session of each branch, as today.

## Overlaps

None. Claude Code and each mod decide what a session is told. The program chooses only where it stands in the request.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes, UniiChat: one text of instructions before the view.
2. **Does it still hold?** Yes, and better than today, where one agent sends up to 8.
3. **From first principles:** a turn needs exactly what its own session was told. The cache needs equal text first. So the equal part goes before the view, and every difference after it. Each session's text comes from its own request, and nothing is written to disk.
4. **Does today's Architecture support it?** Yes. `cli/src/instructions.ts` already splits the start and the changes into files and notes. The filter already keeps a view for each turn.

A turn will hold, in this order:

```text
the shared instruction files       the same for every branch of the agent
this start's lists, if it has any  the tools, agents, and skills Claude Code lists
the view                           as today
the rest of this session's start   git status, hooks' text, mods' notes, and each file unlike the shared one
what changed since the start       as in 0.12.9, in the order it was sent
device and agent, then the turn    as today
```

A session that is not set to branch, and is no branch, keeps today's order. It shares with nobody, so its own part after the view would be written again in every turn for nothing. The program decides this by the same condition that sets the shared cache key, never by whether a branch is open now. So the order never changes when a branch starts or ends.

**The lists stay before the view.** Some starts hold them, about 94,000 characters: 10 of the 278 turns, and every branch of a main session that compacted that way. After the view they would be written in every turn, which costs more than the split saves. Branches that began from one start hold the same lists, so they still share the view.

**An old message does not follow the view.** A start can hold a message that reached the main session, as in 161 of the 278 turns and 27 of the 114. After the view it would stand next to the turn, like a new request. So a later turn leaves out each message the chat logged, and reads it in the chat. A message the chat never logged stays, and the turn a message opened keeps it whole.

### Which text is shared

The filter keeps one set of shared files for each main session and its branches, in memory. A session's rules are the files Claude Code sent with their kind, as in `Contents of <path> (<kind>):`, each in the last text the session got. A mod's update sends its files again under a new path, and those are rules too.

1. The first turn's rules become the shared ones.
2. Later they change only when two turns in a row hold the same other rules. So one session with an old text moves nothing, and a corrected rule moves it at the second turn that has it.
3. A turn keeps the shared files it began with to its end, as it keeps its view.

The choice decides only the cost. It never decides what a session is told, because every difference follows the view. So the program needs no answer to which text is newest.

### How a difference is said

- **A file with another text** follows the view whole, under words that say it replaces its copy there.
- **A shared file this session does not have** is named after the view with Claude Code's own words, `Instructions no longer present: <path>`.
- **A change whose text is the shared one** leaves its place as one line: `Contents of <path>: the copy before the chat, which replaces every earlier one.` The line keeps the order, so an older note of a mod never comes after the newer file it was replaced by.
- **A folder's CLAUDE.md**, which Claude Code sends without a kind when Claude reads that folder, is never shared. It stays where it is today.

A program that restarts has no shared files, so each agent's next turn sets them. That writes the view once more at most.

### What was ruled out

- **Revision 1, one whole start per agent.** It had to know which start is the newest, and no request says so. It could give a session rules from before a correction.
- **The whole start after the view.** It saves only 2% and 5%, because the 39,000 characters of files are written in every turn.
- **The mods' notes before the view too.** cmod's note holds the time, so it differs in each session. Shared where they are equal, they cost the first agent 5% less and the second 5% more, for one more rule.

### What could go wrong

- **Claude Code changes how it writes a file's part.** Then the program finds no files, and the whole start stays before the view, as today.
- **Claude reads the git status and the hooks' text after the chat instead of before it.** The text is the same, and closer to the turn.

## Verification

`cd cli && bun test tests/instructions.test.ts tests/filter.test.ts`, with new tests that fail on today's code:

- two branches with the same files and other git status, hooks, and notes send the same bytes up to the end of the view
- a branch that got a correction later, and a branch that started with it, send the same bytes up to the end of the view
- everything a session was told is in its request: each file in its last text, each note, and the git status
- a session with another text of a file has that text after the view
- a shared file the session does not have is named as no longer present
- a corrected file that is now shared leaves its line, in its place between two notes
- one turn with other rules does not change the shared files, and a second one in a row does
- a request later in a turn keeps the shared files the turn began with
- the branches of one agent never share with another agent's
- a rule file sent again under a new path is shared, and a folder's CLAUDE.md never is
- a start's lists of tools, agents, and skills stay before the view
- a message in a start is in the turn it opened, and later only when the chat never logged it
- a main session's text before the view is the same before, during, and after a branch
- a session without branches keeps today's order

`cd cli && bun test tests/cache.test.ts`: turns and summaries still read at least 95%. Two branches of one agent with different git status also read each other's view.

## Done when

Checked before the release:

- `cd cli && bun test` passes, with the new tests.
- The same 392 turns, run through the built `Filter` of 0.12.9 and of this design on the real chats, save at least the $39.24 the replay above measured. Both builds run on the same turns, accounts, and versions, so only the change can move the number. The build saved $40.43, from $131.85 to $91.42: 27.9% for the agent with the most branches and 39.2% for the second. The percentages are lower than the replay's 31% and 43% because the replay left out the notes each mod sends after a start, which cost the same in both.
- For each of those turns, the built request holds every instruction file, note, and git status that 0.12.9's request holds, in its last text.
- For each of those turns, every message the built request leaves out of the start is in the chat's log.

## Revisions

- 1: the first.
- 2: the branches share only the files whose text they all hold, and every difference follows the view. It picks no newest start, shares no tools, and counts its cost.
- 3: three numbers corrected.
- 4: the price, both parts of the night, and higher bars, from its review.
- 5: from the build. The lists stay before the view, a file's kind decides what a rule is, an old message the chat logged is left out, and a session without branches keeps today's order.
