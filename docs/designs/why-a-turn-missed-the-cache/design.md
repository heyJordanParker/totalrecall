# The program says why a turn missed the cache

## Problem

The person pays for each turn that writes its start to the cache again, about 100,000 tokens a time. Since 0.12.11, 29% of the turns of agents with one session read nothing, or only the system prompt and tools, where 16% did before. In three sessions, 22 of 265 turns read nothing at all, 20 of them within 4 minutes of the request before.

Five of the 22 came after the agent loaded a tool, which changes the list of tools. The others have no known cause. oneclaude's log holds the tokens of a request and never its text, so nothing shows what changed. Every fix until then is a guess.

## The program, `cli/`

### Capabilities

None change.

### Precedent

UniiChat, as today. The line copies Anthropic's [cache diagnostics](https://platform.claude.com/docs/en/build-with-claude/cache-diagnostics): it keeps hashes of the last request, never its text, and names the first part that differs. The API's own report is not enough here, because it does not name the tool or the instruction file.

### API changes

None. The program's log gets one line for each turn whose first request read less than its start, broken here to fit:

```text title="the program's log"
totalrecall: a turn of 1f0c2a9e-… read 0 of 124176 tokens from the cache,
  2 min after the last: tools changed: added CronCreate
totalrecall: a turn of 7b3d5e10-… read 19123 of 130922 tokens from the cache,
  4 min after the last: start block 3 changed: The following skills are available
```

### Depends on

As today.

## Overlaps

None. oneclaude counts tokens for each account, and `Tally` for each hour. Neither sees the parts of a request.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes, Anthropic's cache diagnostics.
2. **Does each Module's Precedent still hold?** Yes. The request itself does not change.
3. **From first principles:** a cache read ends at the first part that differs from an earlier request. So the reason is that part, and it takes the hashes of one earlier request to find it.
4. **Does today's Architecture support that?** Yes. `answer` builds the request, and `response` gets its usage.
5. **One call per action?** Unchanged.

**What is kept:** for each agent, the parts of the first request of its last turn, under the session its branches share a cache with. A part is a name and a hash: the model, the thinking, the effort, the speed, `tool_choice`, each tool, each block of the system prompt, and each block before the view. It is kept in memory only.

**What the line says,** for the first of these that holds:

1. The turn went through whole, because its messages wait for summaries.
2. No earlier request since the program started.
3. The model or a setting changed, with its name.
4. The tools changed: the names added, removed, or changed, or "another order".
5. A block of the system prompt or of the start changed, with its number and its first 60 characters.
6. Only Claude Code's billing line changed.
7. Nothing changed. Then the account or the time explains it, and oneclaude's log has both.

A tool that waits to be loaded is not compared, because it is no part of the cached start.

**When it is written:** when the first request of a turn read a smaller share of its tokens than the system prompt, the tools, and half of its start are of its bytes. The cache reads only up to a mark, and that limit lies halfway between the mark before the start and the one after it. A turn that read its whole start and missed only the view writes no line, because the view moves by design.

**Refused:** keeping the requests themselves. They hold every word of each chat.

## Verification

1. `cd cli && command bun test tests/filter.test.ts`: two turns of one session, where the first loads a tool, and the second reports 0 tokens read. The log names the tool. A third turn that reads its start writes no line. It fails before the change.
2. The same test for a changed instruction file, a changed effort, and no change.
3. `bun run check` passes.
4. After the release, one hour of the program's log has a reason for each turn that oneclaude's log shows with 0 tokens read.

## Done when

- Each turn that reads nothing from the cache has its reason in the log: checks 1, 2, and 4.

## Revisions

1. The first design.
