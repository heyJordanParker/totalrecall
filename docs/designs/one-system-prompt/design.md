# The branches of one agent share its system prompt

## Problem

A person pays for a whole prompt again, about 125,000 tokens, each time an agent with branches goes from a session with one text of its system prompt to a session with another. From 21:20 to 02:45 EET on 23 and 24 December this hit 24 turns of jarvis and the project manager, which wrote 3.16 million tokens. In the last hour of it, four turns wrote 506,492 tokens. That is the largest cause in that hour which no edit in the hour explains.

### Cause

Claude Code puts the agent's own file into the system prompt when its process starts, and keeps that text until the process ends. A branch is a new process, so it has the newest file. The main session's process is older:

| Agent | Main session's process started | Its branches' processes started | Lines that differ in the agent's own file |
| --- | --- | --- | --- |
| jarvis | 22 December, 18:07 | 24 December, 02:26 and 02:50 | 86 |
| project manager | 22 December, 15:12 | 24 December, 02:03 and 02:51 | 88 |

The two files were committed five times in those five hours, and 24 turns missed. An edit should cost one turn. With two texts in use, each edit of an instruction file costs one turn for each of them too, because the files stand behind the system prompt.

The rest of the system prompt can differ as well. One branch of jarvis differed from the turn before it at the line `# Context management`, above the agent's own text.

`rewrite` in `cli/src/filter.ts` sends each session's system prompt as Claude Code wrote it. The program already shares the instruction files, the lists, and the loaded tools between an agent's branches. The system prompt stands before all but the tools, and it is the one part nobody shares.

## The totalrecall program, `cli/`

### Capabilities

None change. This line of `src/Capabilities.md` costs less: "A person can work on without the session's context ever filling up."

### Precedent

UniiChat, as today. It has one system prompt for every turn, and this comes closer to it.

```diff title="cli/Precedent.md"
- Deviation: the instruction files before the view are the text an agent's branches share, and what
+ Deviation: the system prompt and the instruction files are the text an agent's branches share, and what
```

### API changes

None.

### Depends on

As today.

## Overlaps

none

## UX changes

none

## Architecture

1. **One Precedent?** Yes, UniiChat.
2. **Does it still hold?** Yes.
3. **From first principles:** the cache needs equal text first, and a session needs exactly what it was told. So the shared text goes first, and what differs follows the view.
4. **Does today's Architecture support it?** Yes. `held` already keeps one text for an agent, by its main session, and `Front` already keeps it for the length of a turn.
5. **One simple call?** Yes, as today.

```text title="An agent with branches, where a session's system prompt differs from the shared one"
today    tools | this session's system prompt | files, lists | view | turn
after    tools | the shared system prompt     | files, lists | view | this session's system prompt | turn
```

- **What is shared:** the blocks of Claude Code's system prompt behind the program's own block. The billing line and `You are Claude Code` stay as each request has them.
- **Who shares:** an agent with branches, by the same condition as its instruction files, `hasBranches`. Any other session sends its own system prompt, as today.
- **Which text is shared:** the first turn's. It changes once five turns in a row hold the same other text, through `held` and `LIST_MOVES_AFTER`. So a main session that wakes for one turn moves nothing, and an edited file moves it at the fifth turn.
- **A session with another text** gets its own text whole behind the view, in a reminder. The reminder says that this text is the session's own system prompt and replaces the one at the front. A session with the shared text gets nothing more.
- **A turn keeps** the shared text it began with to its end. `turnText` and `turnFrom` save it, so a turn that runs through a restart keeps it too.
- **After a restart** the next turn sets the shared text, as it does for the instruction files.

### What it costs

A session with another text writes about 16,300 characters more in each turn, near 4,000 tokens, where it writes about 125,000 today. The fifth turn after an edit writes the whole prompt once.

### What was ruled out

- **Everybody gets the newest text.** No request says which text is the newest, and a session would lose what it was told. The design of the shared instruction files refused it for the same reason.
- **Two turns in a row, as for the instruction files.** A move costs about 30 times what one turn with another text costs, so it waits longer.
- **A restart of the main session after each edit.** It ends the difference only until the next edit, and stops the agent's work.

### What this does not solve

- **A tool an agent loads for the first time** changes the list of tools once. In the same hour that was 2 turns and 279,708 tokens.
- **A second Anthropic account** has its own cache.

**Undo:** revert the commit and release.

## Verification

`bun run check`, with these new tests. The first three fail on today's `main`.

In `cli/tests/cache-branch.test.ts`, against the fake cache of `replay.ts`:
- A branch whose system prompt differs from its main session's reads the view the main session sent.

In `cli/tests/filter.test.ts`:
- That branch has its own system prompt behind the view, whole, and the main session has no such block.
- One turn with another system prompt does not change the shared one, and the fifth in a row does.
- A turn that runs through a restart sends the same system prompt after it.
- A session without branches sends its own system prompt at the front, also right after it changed.

After the release, one hour of the log on dev-nbg-1 is read. A `system block 3 changed` line for an agent with branches shows only at a move of the shared text.

## Done when

- The tests above pass, and every test of `cli/` that passes today still does.
- `cli/tests/cache.test.ts` reads at least the 98.6% it reads today.
- The suite is not slower, measured in processor time before and after.

## Revisions

1. The first design. Nobody has tried it in code yet.
