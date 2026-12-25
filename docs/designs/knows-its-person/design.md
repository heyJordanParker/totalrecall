# An agent knows the person it works for, and knows them better over the weeks

## Request

Jordan, 2026-12-25, on a Proposal written by another orchestrator:

> It is too high level, doesn't acknowledge the fact of how CLOSE am I technically to this & is written in a generic way for a random person, not for me.

The text about him opens with what he knows and how deep, part by part.

> Individual orchestrators should have an evolving relationship with me & understand me better over time.

Each history has its own text. A model writes it again with every 8 hours of new messages.

> Totalrecall's memory is great for FULL context but isn't particularly good at this & we need to solve this in some way – with a process, tool, hook, something.

totalrecall solves it itself. No agent has to remember a step, and Jordan has nothing to set up.

## Related requests

> We can't operate based on ADDIITON f*cking only. That's why the f*cking isntructions grew to 150k lines.
> <cite>Jordan, 2026-12-25</cite>

The text has a fixed size, and each version replaces the one before.

> yes, total recall shouldn't know claude AND still be extremely fast with no delays.
> <cite>Jordan, 2026-12-25</cite>

The program hands the writer messages as the history holds them, and says only what a fold writes. The mod alone picks the model for it. No turn waits for the text.

> be VERY f*cking careful of overprompting
> <cite>Jordan, 2026-12-23</cite>

A turn gets one text of about 8,000 bytes, beside a view of up to 128 KB, and one paragraph on what it is.

## Problem

An orchestrator works with Jordan for weeks, and writes to him as if they had just met. It explains systems he designed, and asks him for decisions he left to it.

On 22 December the totalrecall orchestrator sent him three Proposals on branched histories within 33 minutes. He refused all three. To the last one he answered "THIS IS THE ORIGINAL FUCKIGN DESIGN OF FUCKIGN BRANCHED HISTORIES" and "I designed this F*CKING SYSTEM".

The view the agent reads can't show it better. A line of the view keeps 512 bytes of a message or of many, and his sentence "I designed this F*CKING SYSTEM" stands in none of them. No line says what his words show together either.

## Why

He gets a post he can decide on at its first version, and never has to say twice how he works.

## Goal

none

## Current state

An agent reads the person's instructions, then its history in the order things happened. What it knows about the person is spread over those lines.

## Solution

totalrecall keeps one text about the person in each history, and shows it to the agent in every turn. A model writes the whole text again from the messages that reached the agent, each one whole.

## User's perspective

- **What gets better:** the agent answers them as somebody who has worked with them for a long time.
- **What stays:** the history, `zoom`, and their instructions, which win over the text.
- **What they give up:** nothing.

## UX

Jordan asks for a Proposal on branched histories. The agent's turn holds the text: he designed the system, refuses an explanation of it, and wants to see what changes. So the post opens with the change. He corrects one thing in it, and the next version of the text holds what that shows about him.

No screen, command, or setting is added.

```diff title="src/UX.md, under Claude's turn"
+## Read who the person is
+Sees: after the history, one text on what the person knows, how they decide, and what they want from an answer, written again as the work goes on
+Goes to: stays
```

cli/UX.md: none

## Architecture

```diff title="One recall turn, top to bottom"
 the system prompt                     <- cached
+  a section on what <user> is         <- cached
 the person's instructions             <- cached
 <chat> the view </chat>               <- cached, but for its newest lines
 what differs in this session
+<user> the text about the person </user>
 device: and agent:
 the turn
```

```diff title="Who writes the text"
 Filter      opens a turn
+  asks Person for the newest text, and keeps it to the turn's end
+Person      finds 8 hours, or 256 KB of messages, the newest text has not read
+  gives Folds one fold: the newest text, those messages, and the task
 Folds       hands the fold to a session, as it does each summary
 The mod     picks the model by what the fold writes
-  always haiku
+  haiku for a line of the tree, opus for the text about the person
+Person      adds the version to the history's `person` file
```

The fault in today's Architecture: the tree summarizes by time only, so nothing covers what one person said across weeks.

`cli/src/person.ts` alone reads and writes the `person` file, one per history. `Filter` alone decides where the text stands in a request. `Folds` stays the one route to a model.

[writing.md](writing.md) holds when a text is written, from what, and what it costs. Nobody waits on it.

**The two Prompts** stand whole in [prompts.md](prompts.md): the task the model gets, and the paragraph on `<user>` in the system prompt.

**What a run showed:** once he had objected to it, three refused posts explained his own system to him in 46% of the rewrites with the history alone, and in 8% with the text. All six faults he had named fell from 24% to 16%. [writing.md](writing.md) holds the run.

**The five questions**
1. Yes, UniiChat. The text is one more compaction: a model gets the text, the new messages, and a task, and its reply replaces what stood there. Its subject is the `human` block of Letta, a text of limited size about the person in every request.
2. Yes, with one more deviation in `cli/Precedent.md`.
3. A turn needs what the history shows about the person. The history is stored once. The text is worked out from it, and kept because that takes a model.
4. Yes. Folds take any prompt already, and gain one field for what they write.
5. Yes. `Person` has one call, `inTurn()`. It answers the newest text, and starts a new one when it is due.

**Decisions:** one is added, `docs/architecture/decisions/0007-one-text-says-who-the-person-is.md`:

```markdown
# One text says who the person is, and each version replaces the last

An agent that works with a person for weeks has to answer them as somebody it knows, and a history told in order never says what their words show together. So each history holds one text about its person, of a fixed size, which a model writes again as new messages come in.

Rejected: a list that agents add to, because it only grows. Writing the text from the view's lines, because a line drops the sentence that says who the person is. Asking each agent to keep the text, because an agent in the middle of its work forgets to. One text for all of a person's agents, because how close they are differs from project to project.
```

**Undo:** revert the commits and release. The `person` files then lie unused.

## The mod, `src/`

### Capabilities

```diff
 - A person can turn recall on or off in one session.
 - A person can keep one history for every session, for one agent, for one agent in one project, or for one agent on one computer.
 - A person can set the recall an agent's sessions start with in that agent's file.
 - A person can change the recall of a session they are not in.
 - A person can give several agents one shared history.
 - A person can have a session go on as another agent, in that agent's history.
 - A person can go on with a history on any of their computers.
 - A person can bring what a session already said into the history.
 - A person can clear a session and keep its history.
 - A person can have each project's Board threads, and each other conversation with a session, answered in one branch, while the session goes on.
 - A person can keep a branch open after its answer, until they close it.
 - A person can talk to an agent as one agent, however many branches it runs.
-- A person can work with an agent that understands them better the longer they work together. (not built)
+- A person can work with an agent that understands them better the longer they work together.
 - A person can work on without the session's context ever filling up.
 - A person can read why recall failed in a session.
 - A person can see how much of recall's input came from the cache.
 - An agent can remember everything its history holds.
 - An agent can read any earlier message whole.
 - An agent can see the pictures and PDFs of an earlier message.
 - An agent can read a subagent's whole conversation.
 - An agent can read what an open branch did so far.
 - An agent can read when a message was sent.
 - An agent can tell who said each message.
 - An agent can tell which computer and folder each step ran in.
 - An agent can see the Board threads that are its own to answer.
 - An agent can hand its words to the branch that works on a thread.
 - An agent can take over a thread another branch no longer works on.
 - A mod author can show whether a session has recall.
```

### Precedent

UniiChat. Its deviations stay as `src/Precedent.md` lists them.

### API

No call changes:

- `/totalrecall`
- An agent file's recall settings: the recall that agent's sessions start with.
- `totalrecall/Recall`
- `src/protocol.ts`, where a `Fold` also says what it `writes`, a `line` or a `person`. It names no model.

### Depends on

cmod, oneclaude, and the program, as today.

## The totalrecall program, `cli/`

### Capabilities

No line changes:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.
- A person or an agent can bring in what is new since the last import.

### Precedent

UniiChat, with this deviation added to `cli/Precedent.md`:

```diff
+- Deviation: beside the tree, a history holds one text about its person, as Letta's `human` memory
+  block does. A model writes it again from the messages that came in, and a turn reads it after the view
+  <- a line of the tree covers time, so none says what a person's words show together.
```

### API

No call changes:

- `totalrecall import [--since <day>] [--tools] [--yes] [<export>…]`
- `totalrecall import --help`
- `totalrecall serve`
- `totalrecall/Filter`

### Depends on

cmod and the mod, as today.

## Related work

Decisions:
- [0001](../../architecture/decisions/0001-recall-copies-uniichat.md) lets recall leave UniiChat where `Precedent.md` names the difference and its reason.
- [0002](../../architecture/decisions/0002-a-turn-reads-from-the-cache.md) puts the text after the view.
- [0003](../../architecture/decisions/0003-recall-knows-no-harness-or-client.md) lets the program name no harness and no model of one: the model finds the person's words itself, and the mod picks that model.

Designs: [The view stays in the cache](../view-stays-in-the-cache/design.md) fixes which part of a turn the cache holds.

## Overlaps

- **What every agent does wrong** belongs to the shared instructions, and `/remember` changes them. The text holds what one agent learned about the person in its own project.

## Plan

1. The mod picks the model by what a fold writes. It is released first and reaches every running session with a reload, so no session writes the text with haiku.
2. The program writes the text and shows it in each turn. The second release brings it.

## Verification

- **The writer:** `bun test tests/person.test.ts` in `cli/`. A text is asked for after 8 hours or 256 KB of new messages, each message is read once, never two texts are written at once, and a restart goes on from the newest version.
- **The turn:** `bun test tests/filter.test.ts` in `cli/`. A turn holds the newest text after the view, and keeps it to its end.
- **The cache:** `bun test tests/cache.test.ts` in `cli/`. Turns still read 95% of their input from the cache.
- **The mod:** `cmod check`. A fold that writes a person is asked of opus, and one that writes a line of haiku.
- **The Prompt:** the totalrecall orchestrator's `person` file, two days after the release. The newest text says that Jordan designed branched histories.

## Done when

- `bun run check` ends with 0.
- After the release, each orchestrator Jordan wrote to that day has a text, and its next turn holds it.
- Over the two weeks after, he refuses fewer posts for explaining his own systems to him than in the two before, counted on the Board.

## Revisions

- 1: the first version.
- 2: the writer reads whole messages and asks how the person decides, a turn keeps every change in view, and a fold names no model.
