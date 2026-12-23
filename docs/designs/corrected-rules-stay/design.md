# A corrected rule stays corrected

## Problem

Jordan corrects how agents work by changing a rule file. Claude Code sends a changed instruction file to a running session once, in the turn after the change, with the words "each replaces its earlier copy". Without recall that note stays in the conversation. With recall, `Filter.rewrite` keeps the instructions of the session's start and the turn's own messages, and from the turns between only the tool changes. So the next turn has the old text again, with nothing that shows it, until the session compacts.

From 2026-12-23T00:09Z to 2026-12-23T03:07Z, 178 of 332 turns of Jarvis and the project manager ran on old text, in 64 of their 90 sessions. The collaboration rules were old in all 178.

Reproduced with a real request of one of Jarvis's branches: 268 messages, with a note in message 26 that corrects the collaboration and communication rules, and one in message 104 that replaces cmod's two rule files. Neither note is in the filter's answer.

A folder's CLAUDE.md is lost the same way. Claude Code sends it once, when Claude first reads a file in that folder. It was gone in 11 of the 332 turns.

Source: #th_isrqjtaen4ye, from Jarvis's review at #th_4ozkn2ym2wru-3x1gpj.

## The totalrecall program, `cli/`

### Capabilities

None change. These lines stay as they are:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.

### Precedent

UniiChat, as today, with no new deviation. Its every turn starts with the instructions as they are now, and this makes ours do the same.

### API changes

None.

### Depends on

- [The mod](../../../src/Module.md), as today.

## Overlaps

None. Claude Code decides which instructions a session has and when it reads them again. The program only keeps what Claude Code sent.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes, UniiChat: one current set of instructions ahead of the view.
2. **Does it still hold?** Yes.
3. **From first principles:** a turn needs each instruction file once, as Claude Code last sent it. Claude Code sends the session's whole conversation with every request, so the program works the files out from that request and stores nothing.
4. **Does today's Architecture support it?** Yes. `rewrite` already works the loaded tools out from the earlier turns this way.

A new `cli/src/instructions.ts` will hold one function:

```ts title="cli/src/instructions.ts"
export const current = (start: Block[], earlier: Block[]): Block[]
```

`start` holds the blocks `instructionsOf` returns today, and `earlier` the context blocks of the turns between the start and this turn. The function will read the parts Claude Code writes: `Contents of <path>` and `Instructions no longer present: <path>`.

- **A file sent again** takes the place of its earlier copy, so the turn holds one text of each file.
- **A file sent for the first time**, such as a folder's CLAUDE.md, joins after the others.
- **A file that is no longer present** leaves.
- **With nothing sent since the start**, the blocks are the start's own, byte for byte, so those sessions keep their cache.
- **Auto memory** stays out, as today.

A note in the turn's own messages stays where Claude Code put it. The next turn has it in the instructions. So a turn's own requests never change what comes before the view, and the turn keeps its cache.

### What it costs

After a correction, the session's next turn writes its instructions and view again, once. The notes kept whole after the start would cost the same and leave two texts of one rule in every turn, so they are ruled out.

It also makes branches more alike: in the last two of those hours, Jarvis's branches held 9 different texts of the instructions at their starts, and 3 once each has the files it was sent. #th_4ozkn2ym2wru builds on that.

### What could go wrong

- **Claude Code changes the words of the note.** Then the program finds no file in it and drops it, as today. The parts are the same in 2.1.355 and 2.1.357, the versions whose sessions were read.
- **A rule's own text holds a line that starts with `Contents of /`** after an empty line. It splits that file in two parts, and joining them gives the same text, unless the file is then sent again. No instruction file holds one today.

## Verification

`cd cli && bun test tests/instructions.test.ts tests/filter.test.ts`, with new tests that fail on today's code:

- a rule corrected in an earlier turn is in the next turn once, in its new text, and its old text is gone
- a rule corrected twice is there in its last text
- a removed file is gone
- a folder's CLAUDE.md from an earlier turn is in the next turn
- a correction in the turn's own messages leaves everything before the view as it was
- a session with no correction sends the same bytes as before
- an auto memory index in a correction stays out

`cd cli && bun test tests/cache.test.ts` still reads at least 95% for turns and for summaries.

## Done when

Checked before the release:

- `cd cli && bun test` passes, with the new tests.
- The real request above leaves the filter at its last turn with the corrected collaboration, communication, and cmod rules, each once, and without the two removed files. Today it holds none of the four.

## Revisions

- 1: the first.
