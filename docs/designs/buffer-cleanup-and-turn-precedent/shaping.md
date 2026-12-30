# Separate Claude Code buffer cleanup and return to UniiChat inside a turn: Shaping

## Questions

1. **Add, remove, refactor, or rewrite?** Remove the unapproved 130k mid-turn cut from `4c20626` and refactor buffer garbage collection out of `Filter` into its own boundary module `cli/src/cleanup.ts`.
2. **Which one system Precedent?** UniiChat (`https://github.com/VictorTaelin/uniichat`), with one explicit Claude Code deviation: because Claude Code keeps a second local copy of the conversation whose built-in auto-compact never fires between turns when totalrecall rewrites requests, totalrecall triggers zero-LLM `/compact` as buffer garbage collection.
3. **Which project builds the Capability?** `totalrecall`, module `cli/` (the program). No `Capabilities.md` or `UX.md` lines change; no changes to `cmod`, `oneclaude`, or `src/mod.tsx`.

## Energy level

Focused cleanup and architectural realignment: remove unapproved complexity (2A) and separate mixed responsibilities (1D) without changing external APIs or regressing compaction reliability.

## Requirements

| R | Requirement | Status | Source |
|---|-------------|--------|--------|
| R0 | Keep Claude Code's local buffer bounded reliably while keeping totalrecall aligned to UniiChat precedent and cleanly separated by concern | Core goal | Maintainer approval of the proposal |
| R1 | Context is refreshed only at turn start, matching UniiChat; remove the unapproved 130k mid-turn cut | Must-have | Approved Shape 2A |
| R2 | `Filter` (`cli/src/filter.ts`) only rewrites requests and logs chat; it holds no `cmod` RPC handle, no size limit, and issues no `compact` commands | Must-have | Maintainer question on request rewriter ownership; Approved Shape 1D |
| R3 | Buffer garbage collection runs before turn end and skips sessions waiting on joining summaries (`passing`), subagents, `count_tokens`, `strip`, and compaction's own requests | Must-have | Existing verified behavior from `program-asks-for-compaction/design.md` |
| R4 | Keep the re-invoked Skill regex fix in `cli/src/history.ts` and load branches partly landed by `0.12.42` without double-logging | Must-have | Upgrade safety audit of `4c20626` |
| R5 | Update `cli/Precedent.md`, `cli/CLAUDE.md`, `src/CLAUDE.md`, and Decision 0001 to match the code | Must-have | Precedent and decision hygiene |

## Boundaries

- X1: No R without a source.
- X2: No R for a case nobody hit.
- X3: The R list of the picked shape is frozen.
- X4: The simplest shape that passes every R wins.
- X5: Every UX R passes the principle that only excellent UX ships.
- X6: The fit check names the Problem the request solves.
- X7: No changes to `cmod`, `oneclaude`, `src/mod.tsx`, or any public CLI/RPC API.
- X8: Keep zero-LLM `beforeContextEnd` summary handoff in `src/mod.tsx`.
- X9: Keep buffer GC threshold at `1_000_000` characters in `cli/src/cleanup.ts`.

## Shapes

### Decision 1 (Claude Code local buffer)

- **1A (No compaction):** Delete all compaction triggers. Fails on multi-day sessions (29 MB+ uploads, 4.5s per step, fail-open hits 1M-token rejection).
- **1B (Drop Claude Code, literal UniiChat):** Eliminates Copy 2 completely, but requires per-token API keys and loses Claude Code and cmod.
- **1C (`CURRENT` 0.12.42, `Filter` calls `cmod/Sessions.compact`):** Reliable, but mixes request rewriting with session commands inside `Filter`.
- **1D (Dedicated `BufferCleanup` boundary observer, Picked):** `cli/src/cleanup.ts` owns `FULL_CHARACTERS = 1_000_000` and `cmod/Sessions.compact`, invoked from `cli/src/routes.ts` (`filterOn`) after `Filter` rewrites a `/v1/messages` request. `Filter` and `Histories` lose all `cmod` and compaction code.
- **1E (Localize proxy to localhost + infrequent GC):** Requires changing proxy deployment across machines (out of scope for X7).

### Decision 2 (Inside a single long turn)

- **2A (Revert 130k mid-turn cut, Picked):** Delete `cli/src/steps.ts`, remove mid-turn cut state from `filter.ts`, `turn.ts`, `branches.ts`, `instructions.ts`, and `history.ts`, remove `long-turn` tests, keep re-invoked `SKILL` regex and `0.12.42` branch upgrade safety.
- **2B (`CURRENT` 0.12.42, keep 130k mid-turn cut):** Deviates from UniiChat without approval.

## Fit check

Problem: `0.12.42` mixed session compaction into the request rewriter and shipped an unapproved mid-turn context cut that departs from UniiChat precedent.

| R | Requirement, in full | Status | CURRENT (1C+2B) | 1A+2A | 1B+2A | 1D+2A |
|---|----------------------|--------|:---------------:|:-----:|:-----:|:-----:|
| R0 | Bounded Claude Code buffer + UniiChat precedent + clean separation | Core goal | ❌ | ❌ | ❌ | ✅ |
| R1 | Refresh context only at turn start (remove 130k mid-turn cut) | Must-have | ❌ | ✅ | ✅ | ✅ |
| R2 | `Filter` is a pure rewriter with no `cmod` or compaction logic | Must-have | ❌ | ✅ | ✅ | ✅ |
| R3 | Reliable pre-turn-end buffer GC; skips `passing`, subagents, `count_tokens`, compaction requests | Must-have | ✅ | ❌ | ✅ | ✅ |
| R4 | Keep re-invoked Skill fix and `0.12.42` branch upgrade safety | Must-have | ✅ | ✅ | ✅ | ✅ |
| R5 | Docs match code | Must-have | ❌ | ❌ | ❌ | ✅ |

Notes:
- `CURRENT (1C+2B)` fails R1, R2, and R5.
- `1A+2A` fails R0 and R3 (unbounded local buffer growth and 4+ second uploads).
- `1B+2A` fails R0 (requires API keys and drops Claude Code and cmod).
- `1D+2A` passes every R with the smallest diff.
