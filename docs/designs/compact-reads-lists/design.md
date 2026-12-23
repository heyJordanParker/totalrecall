# The first turn after a /compact reads the files and the lists from the cache

## Problem

A person pays for the instruction files and the lists of tools, agents, and Skills again after each `/compact`, in every session with recall and without branches. Those are about 50,000 tokens. 0.12.18 keeps their text the same through a `/compact`, and the first turn after it still writes them again.

I ran one real session on 0.12.18, with a `/compact` that a message ends:

| Turn | Tokens read from the cache | Tokens written |
| --- | --- | --- |
| The first after the `/compact` | 16,549 | 49,962 |
| The second after it | 66,014 | 625 |

The program's log gives the reason for the first: `start block 10 changed: SessionStart:compact hook success`. Blocks 1 to 5, the files and the four lists, were the same as before.

### Cause

Anthropic's cache can be read only up to a block that an earlier request marked. `rewrite` in `cli/src/filter.ts` marks the last block before the chat. In a session without branches that block is one of the session's own notes, and a `/compact` changes those: Claude Code adds the command, its output, and the text of the SessionStart hooks. No mark stands between the system prompt and that block, so the turn reads the system prompt alone.

The design of 0.12.18 kept the text and left the mark where it was. Its tests compare the text, so they pass.

## The totalrecall program, `cli/`

### Capabilities

None change. This line of `src/Capabilities.md` costs less: "A person can work on without the session's context ever filling up."

### Precedent

No change. UniiChat's start never changes, and its mark stands behind it. This puts ours behind the part that stays.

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
3. **From first principles:** a mark belongs behind the last block that stays the same, not behind the last block.
4. **Does today's Architecture support it?** Yes. Only the place of one mark moves.
5. **One simple call?** Yes, as today.

```text title="Where the second of the four marks stands, in a session without branches"
today    system | files, lists, own notes | chat | turn
after    system | files, lists | own notes, chat | turn
```

`arranged` says how many blocks at the front are the kept files and lists, and `rewrite` marks the last of them. An agent with branches has only those blocks there, so its mark stays where it is. A request with no kept files has its mark where it is today.

Anthropic allows 4 marks, and the count stays at 4.

### What it costs

When the mark inside the chat moves on, a turn writes the session's own notes again with the chat. In a trial `cli/tests/cache.test.ts` read 98.6%, where today reads 98.7%. Its session has 80,000 characters of startup notes. The notes of the real session above had about 6,700.

**Undo:** revert the commit and release.

## Verification

`bun run check`, with this new test, which fails on today's `main`:

- In `cli/tests/`, a session without branches runs through a `/compact` that changes its own notes, against the fake cache of `replay.ts`. The first turn after it reads the system prompt, the files, and the lists from the cache.

After the release, the run in the table above is repeated on a real session. Its first turn after the `/compact` reads the files and the lists.

## Done when

- The test above passes, and every test of `cli/` that passes today still does.
- `cli/tests/cache.test.ts` reads at least 98.6%.
- The suite is not slower, measured in processor time before and after.

## Revisions

1. The first design. A trial that moved the mark passed the 132 tests of `cache`, `filter`, `instructions`, and `restart` as they stand.
