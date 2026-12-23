# A corrected rule stays corrected

## Problem

Jordan corrects how agents work by changing a rule. A running session gets the change once, in the turn after it. Without recall that text stays in the conversation. With recall, `Filter.rewrite` keeps the instructions of the session's start and the turn's own messages, and from the turns between only the tool changes. So the next turn has the old rule again, with nothing that shows it, until the session compacts.

A changed rule reaches a session in three forms, and all three are lost:

- **Claude Code sends a changed instruction file again**, with the words "each replaces its earlier copy", and names a removed one with "Instructions no longer present". It sends a folder's CLAUDE.md once, when Claude first reads a file there.
- **cmod sends a mod's changed rules** in its note: "The cmod mod changed these rules, which apply from now on".
- **rulebook sends its list again** when a session starts or resumes, a new rule after a tool call, and a file's own rules when Claude first reads that file.

What it cost Jarvis and the project manager:

- **Rule files:** from 2026-12-23T00:09Z to 2026-12-23T03:07Z, 178 of 332 turns ran on old text.
- **rulebook's rules:** from 2026-12-23T01:10Z to 2026-12-23T03:07Z, 173 of 203 turns ran without a rule rulebook had sent the session for all its work. In 31 of them no file was old, so counting files alone misses them.

Reproduced with a real request of one of Jarvis's branches, 268 messages long. None of its later rules are in the filter's answer.

Source: #th_isrqjtaen4ye, from Jarvis's reviews at #th_4ozkn2ym2wru-3x1gpj and #th_isrqjtaen4ye-3xivpj.

## The totalrecall program, `cli/`

### Capabilities

None change. These lines stay as they are:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.

### Precedent

UniiChat, as today, with no new deviation. Its every turn starts with the instructions as they are now. Ours will hold the start's instructions and each later change to them.

### API changes

None.

### Depends on

- [The mod](../../../src/Module.md), as today.
- `@cmodjs/core`'s documented tag: Claude reads each mod's note inside `<name_mod>`, as the [session docs](../../../node_modules/@cmodjs/core/docs/session.md) of the library say. The program already reads that tag to tell a note from a person's words.

## Overlaps

None. Claude Code and each mod decide what a session is told. The program only keeps what they sent, and reads no mod's wording.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes, UniiChat: the current instructions with every turn.
2. **Does it still hold?** Yes.
3. **From first principles:** a turn needs every instruction the session was given, and the newest has to win. Claude Code sends the session's whole conversation with every request, so the program works them out from that request and stores nothing.
4. **Does today's Architecture support it?** Yes. `rewrite` already collects the loaded tools from the earlier turns this way.

A turn will hold, in this order:

```text
the start's instructions        as today, byte for byte
the view                        as today
what changed since the start    new, in the order it was sent
device and agent                as today
the turn
```

A new `cli/src/instructions.ts` will hold one function:

```ts title="cli/src/instructions.ts"
export const changedSince = (messages: readonly ApiMessage[], at: number, start: number): Block[]
```

It will read the messages between the session's start and this turn, and take two kinds of part from the context Claude Code and the mods wrote there:

- **A file's part**, `Contents of <path>` or `Instructions no longer present: <path>`. Only the last part of each path stays. The parts one message brought stay together, under the words Claude Code wrote before the first of them, such as "each replaces its earlier copy". Those words tell Claude which of two copies counts. The program keeps them whatever they say, and a message with no part left leaves none.
- **A mod's note**, whole, inside its `<name_mod>` tag. A note that repeats the last one from that mod is left out, and of two equal notes only the later stays.

These stay out:

- **Messages from sessions and the Board**, which cmod sends inside `<cmod-message>`. The chat holds them, and a tag quoted in one is no instruction.
- **A person's words and a tool's output**, for the same reason.
- **Auto memory**, as today.
- **Notes of the hooks in the dotfiles**, such as "Use /build now". They are for one turn. Those hooks sent an agent's own instructions until 2026-12-22T14Z, and the system prompt holds them since.

With nothing sent since the start the function returns no block, so those sessions send the same bytes as today.

### Why after the view

- **The newest wins.** The parts keep the order they were sent in, after the start's copy, as Claude Code keeps them without recall. cmod's rules arrive both as files and as its note, so putting files before the view and notes after it could let an older text win.
- **The start and the view stay cached.** Put before the view, each new note would make the turn write its whole view again, up to 128,000 bytes. A resumed session gets a note with the time in it at every resume.
- **Branches keep equal starts**, which #th_4ozkn2ym2wru needs.

### What it costs

Each turn after a change writes the changes once more. In the 203 turns above that is 32,560 characters at the median for Jarvis and 14,646 for the project manager, and 66,884 at most. It ends when the session compacts. A turn holds the old text of a rule beside the new one, as every session without recall does.

### What could go wrong

- **Claude Code changes the words of a file's part.** Then the program finds no part and drops the note, as today. The words are the same in 2.1.355 and 2.1.357, the versions whose sessions were read.
- **A mod's note was for one moment**, such as rulebook's warning about one edit. It stays until the session compacts, as it does without recall.

## Verification

`cd cli && bun test tests/instructions.test.ts tests/filter.test.ts`, with new tests that fail on today's code:

- a file corrected in an earlier turn is in the next turn, once after the view, in its new text
- a file corrected twice is there in its last text only
- the words before a message's first part stay with the parts it still has, and go when it has none
- a removed file is named as no longer present, and its corrected text is gone
- a folder's CLAUDE.md from an earlier turn is in the next turn
- cmod's "changed these rules" and "no longer apply" notes from an earlier turn are in the next turn, in their order
- a rulebook list that differs from the start's is in the next turn, whether it came with a prompt, a resume, or a tool call
- a rulebook list equal to the last one adds nothing

And tests that hold what must not change:

- a session with no change sends the same bytes as before
- a change leaves the start's instructions and the view as they were
- a `<name_mod>` tag inside a message, a person's words, or a tool's output adds nothing
- an auto memory index in a correction stays out

`cd cli && bun test tests/cache.test.ts` still reads at least 95% for turns and for summaries.

## Done when

Checked before the release:

- `cd cli && bun test` passes, with the new tests.
- The real request above leaves the filter at its turn from message 241 with all of these after the view, in the order they were sent: the corrected collaboration and communication rules, cmod's two rule files of 33.13.0, the two files of 33.12.2 named as no longer present, cmod's note, and rulebook's last list. Each file is there once. Today it holds none of them.

## Revisions

- 1: the first.
- 2: mods' notes stay too, and every change goes after the view, in the order it was sent.
- 3: a link fixed.
- 4: the words Claude Code writes before the changed files stay with them, from Jarvis's note at #th_isrqjtaen4ye-3xqlpj.
