# The branches of one agent share one start

## Problem

Jordan pays for every token a turn sends, and a token read from the cache costs a tenth of a new one. The view of the chat is up to 128,000 bytes of every request. The branches of one agent read the same chat, so a branch could read the view that another branch already sent. Most can not, because the cache reads a view only when everything before it is the same, and two things before it differ:

- **The start.** Each branch keeps the instructions from its own start: the CLAUDE.md files, the hooks' text, the lists of tools and Skills, and the last commits. In the measured hours, 45 branches of the agent with the most branches held 14 different starts, and 21 branches of the second held 4.
- **The loaded tools.** A tool that one branch found by search joins its tool list, which comes before everything else.

It happens in most turns of the two agents that run branches, for as long as they run them.

Measured by replaying the kept chats from 2026-12-23T01:10Z to 2026-12-23T03:01Z with the program's own view code, and each branch's real start, tools, Claude Code version, and Anthropic account:

| Share of the view read from the cache | Second most branches, 58 turns | Most branches, 145 turns |
| --- | --- | --- |
| 0.12.8 | 46% | 23% |
| One start and one set of loaded tools per agent | 81% | 52% |

The replay counts no mail in a start, which part 3 below makes true.

Source: #th_4ozkn2ym2wru, from Jordan's goal that branches run on their main session's cache.

### What this does not solve

- **Version.** Main sessions that still run Claude Code 2.1.355 share with no branch on 2.1.356. A restart of the main session ends that, and it is worth 3 points to one agent and none to the other.
- **Account.** oneclaude picks the account, and each account has its own cache. One account would bring the agent with the most branches from 52% to 65%.
- **A few turns start 40 tokens shorter** than others with the same instructions and version. Not traced.

## The totalrecall program, `cli/`

### Capabilities

None change. These lines stay as they are:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.

### Precedent

UniiChat, as today. Its chat has one system prompt and one tool list, ahead of the view, for every turn. Here each Claude Code session writes its own, which its Precedent.md does not name yet:

```diff title="cli/Precedent.md"
+- Deviation: the start and the loaded tools an agent's turns share are the newest its sessions sent
+  <- UniiChat writes its one prompt and tool list itself, and here each Claude Code session writes
+  its own.
```

### API changes

None.

### Depends on

- [The mod](../../../src/Module.md): it names the main session of each branch, as today.

## Overlaps

None. Claude Code writes each start and each tool. This program chooses which of them an agent's turn carries.

## UX changes

None. A turn of an older branch now holds the newest instructions its agent has, where it held the ones from its own start.

## Architecture

1. **One Precedent?** Yes, UniiChat: one start and one tool list for one chat.
2. **Does it still hold?** Yes, and better than today, where one agent has up to 14 starts at once.
3. **From first principles:** a turn needs its agent's instructions and tools, and they are facts of the agent, not of a branch. So each is stored once per agent.
4. **Does today's Architecture support it?** No. The filter works both out again from each session's own messages. The change gives them one owner, `cli/src/starts.ts`.

`Starts` will keep one file per agent in the history's folder, named by the main session, as `.logged` is:

```ts title="cli/src/starts.ts"
class Starts {
  learn(agent: string, start: readonly Block[], loaded: readonly Tool[]): void
  of(agent: string): { start: Block[]; tools: Tool[] } | undefined
}
```

1. **The start.** `learn` takes a start this agent never had before as its new one, and forgets the tools loaded until then. A start the agent had before changes nothing, so an older branch never brings an old start back. The file holds the newest start and a hash of each earlier one.
2. **The tools.** Every request teaches the tools its session loaded, with their definitions, because Claude Code sends a definition only after that session loaded it. The request's own list comes first, without the loaded ones, then the agent's loaded tools in the order they were first loaded. A tool that Claude Code took away from a session stays hidden in that session.
3. **Mail is no part of a start.** A branch often opens with a mail, which cmod puts among the instructions. It moves to the turn it opened. Later turns read it in the chat, where it is logged already.
4. **A turn keeps what it began with.** The filter takes the start and the tools when it takes the turn's view, and holds all three to the turn's end, so no turn loses its own cache.

It applies to the sessions that share a cache key today: a branched session and its branches. Every other session keeps its own start.

### What was ruled out

- **The main session's start for every branch.** It reads the same share, but a main session runs for days, so each new branch would lose the instructions that changed since.
- **A branch's own start after the view.** It writes about 16,000 tokens again nearly every turn, which is as much as the change saves.
- **Loaded tools after the view.** 0.4.1 did that, and wrote about 8,000 tokens again each turn, until 71822fc moved them.
- **The start each session sent last.** An older branch would bring its old start back. It reads 70% and 45%.

### What could go wrong

- **Claude calls a tool that its own session never loaded.** Claude Code 2.1.357 runs it. Checked with a local stand-in for Anthropic that called `CronList` in a session that had not loaded it: the result was "No scheduled jobs."
- **An MCP server is connected in one branch and not in another.** The other branch sees the tool, and its call returns Claude Code's own error. The tool leaves the list with the agent's next new start.
- **The first turns after the update.** No start is known yet, so each open branch's start counts as new once, and each such turn writes its view again, as most do today.
- **Instructions go back to an exact earlier text**, commits and hooks included. The agent keeps the later one until its next new start.

## Verification

1. `cd cli && bun test tests/filter.test.ts`, with new tests that fail on today's code:
   - two branches with different starts send the same blocks up to the view, and those are the newer start
   - an older branch's next turn does not bring its start back
   - a tool one branch loaded is in the other's next turn, with its definition and in the same place
   - a mail that opened a branch is in that turn, and in no start
   - a start learned during a turn changes that turn's later requests in nothing
   - a session with no branches keeps its own start
2. `cd cli && bun test tests/starts.test.ts`: a restarted program still knows the agent's start and tools.
3. `cd cli && bun test tests/cache.test.ts`: still at least 95% for turns and for summaries. Its fake Anthropic also runs two branches of one agent with different starts and tools, and the second reads the first one's view.

## Done when

All are checked before the release.

- `cd cli && bun test` passes, with the new tests.
- In the kept chats of a day, replayed through the built `Starts` with each branch's real start, tools, version, and account, the agent with the second most branches reads at least 81% of the view from the cache, and the one with the most at least 52%.

## Revisions

- 1: the first.
