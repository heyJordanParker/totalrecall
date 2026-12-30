# Separate Claude Code buffer cleanup and return to UniiChat inside a turn: Frame

## Source

The maintainer asked why the request rewriter triggers session compaction, why compaction exists at all when recall rewrites old turns, and whether compaction can be avoided. After reviewing the architecture, precedent, and all shapes, the maintainer approved the proposal to separate buffer cleanup from the request rewriter and return to UniiChat precedent inside a turn.

## Problem

1. **Unapproved deviation from UniiChat inside a turn:** `0.12.42` shipped a mid-turn context cut every 130,000 tokens (`4c20626`), based on a false claim that turns take an hour. UniiChat refreshes context only at turn start. The mid-turn cut adds complex state (`.turn` cut tracking, thinking-block stripping, partial branch landing) and drops verbatim detail inside a turn.
2. **Mixed concerns in the request rewriter:** `0.12.42` placed Claude Code buffer garbage collection (`cmod/Sessions.compact` past 1,000,000 characters) directly inside `Filter` (`cli/src/filter.ts`), coupling a pure request rewriter to `cmod` session lifecycle commands and leaving `Histories` carrying a `cmod` RPC handle solely for `Filter`.

## Outcome

- Totalrecall returns to UniiChat precedent inside a turn: context is refreshed only at turn start, never mid-turn.
- `Filter` is a pure request rewriter and chat logger with zero `cmod` dependency and no compaction logic.
- Claude Code buffer garbage collection (zero-LLM `/compact` supplied via `beforeContextEnd`) lives in its own module (`cli/src/cleanup.ts`), wired at the program boundary (`cli/src/routes.ts` and `cli/src/main.ts`), triggered only when a main `/v1/messages` request is rewritten and its incoming buffer exceeds 1,000,000 characters.
- `cli/Precedent.md`, `cli/CLAUDE.md`, `src/CLAUDE.md`, and Decision 0001 reflect the actual architecture.

## Less about

- Removing Claude Code `/compact` completely (Claude Code exposes no message-truncation hook; zero-LLM `/compact` is the only sanctioned way to flush its local buffer without starting a new session).
- Fixing orchestrator turn length or the pre-existing lost-tool-result bug on Claude Code fallback auto-compact, which remain separate work.

## More about

- Clean separation of concerns between request rewriting (`Filter`) and Claude Code buffer garbage collection (`BufferCleanup`).
- Exact adherence to UniiChat precedent inside a turn, removing all unapproved mid-turn cut code without regressing unrelated fixes.
