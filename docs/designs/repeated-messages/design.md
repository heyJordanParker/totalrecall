# The chat holds each message once

## Problem

Jarvis and every agent with a branch write some work into their chat a second time. From #time:2026-12-22T19:16Z to #time:2026-12-22T22:00Z, on 0.12.3, the shared chat took 4,229 messages over 150 bytes, and 187 of them were already in it, in 16 stretches.

What it costs today:

- **A branch starts late.** A branch that logs its source's conversation again waits for summaries of it. Two did: one waited 124 s for its first word, the other 39 s.
- **A web search reads the whole chat.** Each search sent about 145,000 tokens, half of them written to the cache anew, to answer one query. Two of them waited 34 s.
- **The chat shows words the person never said.** Each search stands in it as the person's message, "Perform a web search for the query: …". There were 9 on 12-22.
- Each repeat costs a summary, and an agent that reads the chat finds the same work twice.

Source: Jarvis in #th_6hznttmqtqcv-39drpj.

### Where the 16 stretches come from

I read each stretch beside the messages around it, and every one is explained:

| Cause | Stretches | Messages |
| --- | --- | --- |
| A web search is taken for the session's own conversation | 6 | 111 |
| A branch's first request arrives with its source's settings | 7 | 65 |
| No fault: two branches each did the same work, such as the same `zoom` call | 3 | 11 |

**The web search.** Claude Code's WebSearch tool sends a request of its own, with the session's id and no agent id. Its one message is the query, and its one tool is Anthropic's `web_search_20250305`. I captured one from Claude Code 2.1.356. `Filter.answer` takes it for the session's conversation, so `Filter.ingest` replaces the session's record with that one message. The next real request then matches nothing, and its turn is logged again. Each of the four searches in this time did this.

**The source's settings.** oneclaude keeps each session's filters in the session's state, and a branch starts with a copy of that state. Until totalrecall has set the branch's own filter, its requests carry the source's: the same chat and agent, and no `copyOf`. The program then takes the branch for a session it never saw, with an empty record, and logs the conversation from its start. This happened to 2 of the branches of this time, `470df8d4` and `1e782aac`. They are the only two of jarvis's branches whose messages the program recorded under their own id, and these are the two stretches' sessions.

### How this was reproduced

Claude Code writes each main request it sends into the session's transcript: the `api-request` lines list the hash of every message, and each message is in the same file. I rebuilt every request of jarvis and of the four sessions behind the 13 stretches, and each message matched its recorded hash. So the replay sends what Claude Code sent, not a guess. Only the searches are not in the transcripts. They take the captured shape, at the times the chat logged them.

| Session | Repeats on 0.12.3 | Repeats with this design |
| --- | --- | --- |
| `470df8d4`, a branch with its source's settings | 23 | 0 |
| `1e782aac`, a branch with its source's settings | 42 | 0 |
| `71464e04`, three searches | 66 | 1 |
| `709e013a`, one search | 27 | 0 |

The one left is no repeat. Two pages the session fetched both answered with the same 404 text.

## The mod, `src/`, and the program, `cli/`

### Capabilities

No change. "A person can work on without the session's context ever filling up" works again without repeats.

### Precedent

No change. UniiChat logs each message once, and only the person's conversation enters its chat.

### API changes

The settings that totalrecall's mod gives its own program name the session they were made for:

```diff lang="ts" title="src/protocol.ts"
-export type FilterMetadata = { readonly strip: true } | { readonly device: string; readonly history: string; ...
+export type FilterMetadata = { readonly strip: true } | { readonly session: string; readonly device: string; readonly history: string; ...
```

### Depends on

No change.

## Overlaps

None.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes, UniiChat, for the chat.
2. **Does it still hold?** Yes. Both faults departed from it.
3. **From first principles:** the program needs to know whether a request is the session's conversation, and whose copy the session is. The request's tools say the first. The settings know the second once they name their session.
4. **Does today's Architecture support it?** Yes. The settings already carry who speaks and in which chat. That they never said for which session is the gap both late branches fell through.

A conversation has tools that Claude Code runs, and each has an `input_schema`. A search's request has only Anthropic's own tool, which has none. So a request with no tool of the first kind goes on as it is, and the program keeps nothing of it. This replaces the check for no tools at all, and it comes before the program records anything:

```diff lang="ts" title="cli/src/filter.ts, Filter.answer"
 const history = session
+if (!isCompaction(request.messages) && request.tools?.some((tool) => 'input_schema' in tool) !== true) return {}
 this.speakers.set(session, speaker)
 ...
-if (!Array.isArray(request.tools) || request.tools.length === 0) return {}
```

A request whose session is not the one its settings name comes from a copy of that session:

```diff lang="ts" title="cli/src/routes.ts, filterOn"
-const { device, history, agent, branched, copyOf } = metadata
+const { session, device, history, agent, branched } = metadata
+const asking = request.headers['x-claude-code-session-id']
+const copyOf = metadata.copyOf ?? (asking === session ? undefined : session)
```

`wantedChat` in `src/mod.tsx` adds `session: String(sessions.current.id)`. A branch's saved filter then differs from the one it should have, so the mod sets its own, as today.

**The other session that starts with a source's settings** is the one `/clear` starts, for its first moments. It counts as a copy of the session before it until the mod sets its own filter. Its first request holds no message before the person's, and the person's message is always logged, so nothing is lost.

**What can be lost** stays as in 0.12.3: in a rebuilt conversation, words before the turn that equal words the session logged earlier, and that it never logged at this place. The words of the running turn are always logged, the ones the person types in the middle of it too. Revisions 11 and 12 would have changed that, and this one leaves it out.

No stored format changes. A filter saved before the update names no session, and counts as made for the session that asks, as today.

## Verification

All of it runs before the release.

1. `bun test tests/filter.test.ts` in `cli/`: a web search in the middle of a turn logs nothing, gets its request back unchanged, and the turn's next request logs only what is new. It fails on 0.12.3.
2. `bun test tests/branches.test.ts` in `cli/`: a branch's first request arrives with its source's settings and its second with its own. Together they log only the branch's own words, and the branch lands once. It fails on 0.12.3.
3. `bun test tests/mod.test.ts`: the filter the mod sets names the session it runs in.
4. The replay above, with the commit to be released: 158 repeats on 0.12.3, and 1 on that commit, the 404 text.

## Done when

- The tests of Verification 1 to 3 pass.
- Verification 4 gives those two numbers.

## Rabbit holes

- **A turn whose conversation is rebuilt between two of its requests.** Revisions 11 and 12 fixed this. A test shows it can happen, and none of the 16 stretches came from it. It is not built.

## Revisions

- 1 to 5: released in 0.11.2 and 0.11.3. 6 to 10: released in 0.12.3, where every message of a session is logged once by its key.
- 11 and 12: not accepted. They fixed a case that explains none of the stretches.
- 13: both causes of the 13 faulty stretches, found in the chat and replayed from the requests Claude Code recorded.
