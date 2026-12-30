# Separate Claude Code buffer cleanup and return to UniiChat inside a turn

## Request

The maintainer approved the proposal on 30 December to shape, design, and execute two cleanups: return to UniiChat precedent inside a turn, and move Claude Code buffer compaction out of the request rewriter.

## Related requests

None beyond the maintainer's earlier questions on why compaction runs at all and why the request rewriter triggers it.

## Problem

`0.12.42` shipped two architectural flaws:

1. **Unapproved mid-turn cut (`4c20626`):** Totalrecall started cutting and re-opening a running turn every 130,000 tokens. That departs from UniiChat precedent (which refreshes only at turn start), was justified on a false claim that turns take an hour, adds complex state (`steps.ts`, `.turn` cut and thinking state, partial branch landing), and drops verbatim detail inside a turn.
2. **Mixed concerns in `Filter` (`8d1c3be`):** Totalrecall's request rewriter (`cli/src/filter.ts`) directly calls `cmod/Sessions.compact` when a request's `messages` pass 1,000,000 characters, forcing `Histories` and `Filter` to carry a `cmod` RPC handle for a Claude Code buffer-cleanup concern that does not belong in a request rewriter.

## Why

Returning to UniiChat inside a turn removes ~700 lines of unapproved complexity and restores predictable in-turn memory. Extracting buffer cleanup into its own boundary module keeps `Filter` a pure request rewriter while preserving pre-turn-end cleanup.

## Goal

none

## Current state

`Filter.answer()` rewrites requests, measures `isFull(messages)`, calls `cmod/Sessions.compact`, and tracks mid-turn token growth (`LONG_TOKENS = 130_000`) to re-open turns via `steps.ts` and partial branch landing. `Histories` accepts `call?: Cmod['call']` solely to pass it to `Filter`.

## Root cause

1. Because totalrecall replaces old turns with a short summary, Anthropic reports a small token count and Claude Code's built-in auto-compact never fires between turns. Claude Code exposes no hook to truncate its local `messages` array, so zero-LLM `/compact` (with `beforeContextEnd` supplying the view) is required as buffer garbage collection.
2. Moving that trigger out of the mod placed it directly inside `Filter` instead of a boundary observer. Separately, long turns were given a mid-turn cut without maintainer approval.

**Root cause:** Request rewriting, session buffer cleanup, and mid-turn memory policy were combined inside `Filter`.

## Solution

1. **Return to UniiChat inside a turn (Shape 2A):** Remove the 130k mid-turn cut (`cli/src/steps.ts`, mid-turn cut logic in `filter.ts`, `turn.ts`, `branches.ts`, `instructions.ts`, `history.ts`, and `long-turn` tests). Keep the re-invoked `SKILL` regex fix in `cli/src/history.ts`, and skip already-landed steps when loading any branch file partly landed by `0.12.42`.
2. **Separate buffer GC from `Filter` (Shape 1D):** Remove `FULL_CHARACTERS`, `isFull`, `compact()`, and `call?: Cmod['call']` from `Filter` and `Histories`. Add `cli/src/cleanup.ts` (`BufferCleanup`), wired into `filterOn()` in `cli/src/routes.ts` from `cli/src/main.ts`, to request `cmod/Sessions.compact` when a rewritten `/v1/messages` request passes `1_000_000` characters.

## Ways

| What has to be true | 1D+2A (Picked) | CURRENT (1C+2B) | 1A+2A (No GC) |
| --- | --- | --- | --- |
| Refresh context only at turn start (UniiChat precedent) | yes | no | yes |
| `Filter` has zero `cmod` or compaction logic | yes | no | yes |
| Claude Code buffer stays bounded before turn end | yes | yes | no |
| Skips `passing`, subagents, `count_tokens`, compaction requests | yes | yes | no |
| Keeps re-invoked Skill fix and `0.12.42` upgrade safety | yes | yes | yes |

See [shaping.md](shaping.md) for the full fit check across shapes 1A through 1E and 2A through 2B.

## User's perspective

- A turn keeps the view it started with and every step of the turn until it ends, matching UniiChat.
- Long turns remain bounded by the user's Claude Code `autoCompactWindow` setting.
- A session whose local Claude Code buffer passes 1,000,000 characters still compacts at turn end with zero LLM calls, keeping step uploads fast.

## UX

No `UX.md` changes.

## Architecture

```diff
  a session with recall, at each step of a turn
  ├── oneclaude hands totalrecall/Filter (cli/src/routes.ts) the request
  ├── Filter (cli/src/filter.ts) logs new messages and rewrites old turns into the view
- ├── Filter cuts the running turn every 130,000 tokens
- ├── Filter checks isFull(messages) and calls cmod/Sessions.compact directly
+ └── BufferCleanup (cli/src/cleanup.ts), invoked by routes.ts:
+     when Filter returned a rewritten /v1/messages body (not passing, not a compaction)
+     and the incoming messages JSON exceeds 1,000,000 characters,
+     it asks cmod/Sessions.compact for that session (fire-and-forget, logged on error)
  at the end of the turn
  ├── cmod compacts before the next message (as today)
  └── src/mod.tsx beforeContextEnd supplies the chat's view (zero LLM calls, as today)
```

1. **One Precedent?** Yes, UniiChat, with one explicit Claude Code deviation for zero-LLM buffer garbage collection.
2. **Does it still hold?** Yes.
3. **From first principles:** Request rewriting and Claude Code buffer cleanup are separate concerns; `routes.ts` sees both the incoming buffer and whether `Filter` rewrote the request.
4. **Does today's Architecture support it?** Yes, `main.ts` already holds `connected` and wires `filterOn()`.
5. **One call per action?** Yes, `cmod/Sessions.compact` is called in `cli/src/cleanup.ts` alone.

### File changes

- **Delete:** `cli/src/steps.ts`, `cli/tests/long-turn.test.ts`, `cli/tests/cache-long-turn.test.ts`, and `docs/designs/long-turn-compacts-sooner/`.
- **Add:** `cli/src/cleanup.ts` (`BufferCleanup`, `FULL_CHARACTERS = 1_000_000`) and `cli/tests/cleanup.test.ts`.
- **Edit:**
  - `cli/src/filter.ts`: remove mid-turn cut logic, `FULL_CHARACTERS`, `isFull`, `compact()`, and `call?: Cmod['call']`.
  - `cli/src/histories.ts`: remove `call?: Cmod['call']`.
  - `cli/src/routes.ts`: accept optional `BufferCleanup` in `filterOn()` and call `cleanup?.check(request, answer)` after `filter.request()`.
  - `cli/src/main.ts`: construct `BufferCleanup` with `connected` and pass it to `filterOn()`.
  - `cli/src/turn.ts`: remove `Next`, `cut`, `unthought`, `base`, `isMeasured`, `isLong`, and `next` from `OpenTurn`.
  - `cli/src/branches.ts`: remove `landAllBut()` and `log()`, restore whole-branch landing at turn end, and skip already-landed steps when reading legacy `0.12.42` branch files containing `{ landed: N }`.
  - `cli/src/history.ts`: remove unused `skillsIn`; keep the re-invoked `SKILL` regex.
  - `cli/src/instructions.ts`: remove `withoutInstructions` and the `cut` parameter from `arranged()`.
  - `cli/Precedent.md`, `cli/CLAUDE.md`, `src/CLAUDE.md`, and `docs/architecture/decisions/0001-recall-copies-uniichat.md`: remove the mid-turn cut deviation and document `cli/src/cleanup.ts`.

## The program, `cli/`

### Capabilities

None change:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.
- A person or an agent can bring in what is new since the last import.
- A person can work on without the session's context ever filling up.

### Precedent

UniiChat, with one Claude Code buffer-GC deviation in `cli/Precedent.md`.

### API

None change:

- `totalrecall import [--since <day>] [--tools] [--yes] [<export>…]`: brings past chats in.
- `totalrecall import --help`: prints the flags.
- `totalrecall serve`: keeps the chat, for cmod to run.
- `totalrecall/Filter`: writes each recall turn's request, for oneclaude.
- `totalrecall/Threads`: decides who writes in a thread, and which branch gets a mail.

### Depends on

`cmod` (wired at `main.ts` to `BufferCleanup` and `Threads`, no longer inside `Histories` or `Filter`) and `src/protocol.ts`.

## Related work

- [0001-recall-copies-uniichat.md](../../architecture/decisions/0001-recall-copies-uniichat.md): updated to remove the mid-turn cut sentence.
- [program-asks-for-compaction/design.md](../program-asks-for-compaction/design.md): kept as history; `cli/src/cleanup.ts` now owns the trigger it introduced.

## Overlaps

None. `BufferCleanup` is the single owner of buffer GC, and `Filter` is the single owner of request rewriting.

## Verification

1. `bun run check` passes cleanly.
2. `Filter` (`cli/src/filter.ts`) contains no session compaction logic, `FULL_CHARACTERS`, or `LONG_TOKENS`.
3. `cli/src/steps.ts` is deleted.
4. `cli/src/histories.ts` has no `cmod` or `Cmod` import.
5. `cli/tests/cleanup.test.ts` covers full, below-limit, passing (`answer.body === undefined`), mid-turn context open, branch, subagent, `count_tokens`, compaction-own request, `strip`, and failed-call retry.
6. Upgrade safety tests in `cli/tests/branches.test.ts` verify loading a branch partly landed by `0.12.42` without double-logging, and loading a `.turn` file with legacy cut fields.

## Done when

- All verification checks pass.
- A spot check of the diff confirms it matches this design cleanly before release.

## Revisions

- 1: initial design.
- 2: aligned to the repository design template, removed names and em dashes, and reflected `stepsIn` upgrade handling and `src/CLAUDE.md`.
