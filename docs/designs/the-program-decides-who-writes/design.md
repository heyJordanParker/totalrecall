# An agent with branches posts on the Board, also from a session that gets no processor

## Request

None from the maintainer. An agent with branches reported four refused replies to them within 10 minutes.

## Related requests

The maintainer, 22 December:

> THE POINT OF BRANCHED HISTORY IS FOR THIS TO BE ONE [...] AGENT FOR THE OUTER [...] WORLD. FUNDAMENTALLY.

So a write nobody decided on must not go through.

The maintainer, 26 December:

> I do NOT want to hear any more excuses that "the mac is overloaded".

So neither a longer limit nor a busy Mac is an answer.

## Problem

The Board asks total recall whether another branch holds the thread an agent replies in. After 10 seconds with no answer it refuses the reply. The agent posts again, and the person waits longer.

cmod's log on the maintainer's Mac holds 39 refused writes between 12:30 and 13:47 UTC on 26 December, five of them in one minute.

### Cause

1. total recall's decision came later than 10 seconds.
2. It runs inside the session that posts, on the one worker thread all mods share there. That thread waits for a processor. In four sessions it had work in 17% to 59% of the samples, at a load of 140 to 150.
3. The decision itself is small. Outside a session, its reads for a thread the session holds took 21 ms at the median and 0.22 seconds at the slowest of 125.
4. `cmod serve` does not explain it. In those 39 minutes its event loop was never more than 6.7 seconds late, and less than 1 second in 13 of them.

**Root cause:** each session decides its own Board calls, in its own process.

**Also causes:** the refusals fixed before for one kind of call each, by taking the main session out of the wait and by letting late reads through.

**Proof:** the same reads outside a session, under the same load. Verification tests the whole fix.

**Decided by:** totalrecall

## Why

An agent's answer reaches the person the first time it is posted.

## Goal

none

## Current state

A write is refused when the agent's session is late, and the agent posts again.

## Solution

One program on each computer decides who writes in a thread and which branch gets a message. It is `totalrecall serve`, which runs there already. It follows the sessions of its computer, so it decides from what it already knows. The session that posts takes no part.

## Ways

| What has to be true | The program decides | The session makes fewer reads | `cmod serve` stores and compares the holder |
| --- | --- | --- | --- |
| A post goes through while its session gets no processor | yes | no | yes |
| A decision waits for `cmod serve` only once | yes | no | yes |
| Two branches never answer one thread | yes | yes | yes |
| A write with no decision is refused | yes | yes | yes |
| Only total recall knows branches | yes | yes | no |
| A branch takes over what its sibling no longer works on | yes | yes | no |

- **Fewer reads:** a write in one's own thread makes one read already, and came late.
- **`cmod serve` compares:** it would need the rule for when a branch gives way, which decision 0004 keeps in total recall.

## User's perspective

An agent with branches posts once. Every refusal that names another branch reads as today.

## UX

1. An agent with branches answers the person, while 200 sessions share the Mac.
2. The reply is on the Board after the first try.

No UX.md changes.

## Architecture

```
an agent's write
└── cmod serve asks who decides
-   └── the session's worker thread
-       └── reads the holder, its session, turn, and mail from cmod serve
+   └── totalrecall serve, one on each computer
+       └── decides from its own file and the sessions it follows

a message to an agent with branches
└── the main session's beforeMail
-   └── picks the branch from its own copy of the holders
+   └── asks totalrecall serve, which picks the branch and stores it
```

| Part | What only it writes | What it asks |
| --- | --- | --- |
| `totalrecall serve` | who holds each name | cmod: every change of a session |
| The mod | nothing | its program: which branch gets this mail |
| `cmod serve` | sessions, turns, mail | the program: decide this call |

**The fault:** one fact for each agent is worked out in every session. Whoever stores a fact decides on it, and nobody else keeps a copy.

**What refuses an agent:** a write in a thread another branch works on, and a write with no decision in 10 seconds, both as today.

1. **One Precedent?** Yes, Cloudflare's Durable Objects. An object runs outside the workers that call it. Today's code runs it inside each. It follows sessions as a Kubernetes controller's informer does, which the mod's Precedent already names.
2. **Does it still hold?** Yes.
3. **From first principles:** who holds a name and since when is total recall's. What a session does, and whether it has branches, is in cmod's record of it.
4. **Does today's Architecture support it?** No. cmod asks only sessions about a Board call, so cmod changes.
5. **One call per action?** Yes, see the API.

### How it works

- The program is the only writer of a SQLite file in its data folder. A holder's record has its name, session, and last write.
- It listens to cmod's `Change` with `initial`, so it gets each running session once and then each change. cmod tells a listener that names no session of no branch, so the program asks once for the running branches of each main session, and listens to each branch by its id. The record says whether the session has branches, in its `metadata` and its agent file's settings.
- When a holder's turn opens or it gets mail, the program reads that turn or mail right away, outside any decision. Until the read is back, the holder keeps its thread, as today when cmod does not answer.
- A decision reads cmod only for a session the program has never seen.
- `src/threads.ts`, `yields`, and the choice in `beforeMail` move to `cli/src/`, with every rule and answer unchanged. Calls and mail on one name are decided in order, in one place, so one conversation never gets two branches.
- The main session starts the new branch, as today. When that fails, it releases the names.
- The program gives up the main session's threads itself when that session's turn ends.
- While the program restarts, mail waits in cmod's queue, and a write waits within its 10 seconds. A late inbox or read still goes through.
- The service gets `processType: 'Interactive'`, because macOS slows one without it on a busy Mac.
- `src/holders.ts`, the main session's copy, `decideHere`, `isElsewhere`, `isOpenSince`, and the listeners of a refusal go.
- Sessions of the old version run on for up to one turn after the release. [changeover.md](changeover.md) says what the program does for them.

### What it costs

All measured on 26 December. The maintainer's Mac runs every agent with branches, and another computer holds the chat, so on the Mac the program writes no turns.

- **The whole path on the Mac:** a trial program followed all 35 running sessions, and a caller asked it through `cmod serve`. 1,072 answers took 6.5 ms at the median and 0.22 seconds at the slowest, at a load of 98 to 123. In 36 seconds it got 172 changes and used 0.47 processor seconds.
- **The program on the computer that holds the chat, which writes every turn:** 0.3 ms and 0.07 seconds, of 4,706.
- **The worst minute:** the event loop of `cmod serve` was at most 8.9 seconds late in the 131 minutes its log holds, from 12:31 UTC. A decision waits for it once, so with the slowest answer above it stays under 10 seconds. Two such waits would not, which is why the program follows the sessions.

No Decision is added.

## The mod, `src/`

### Capabilities

None change:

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

### Precedent

UniiChat, and Cloudflare's Durable Objects for branches. That deviation gets: "The program holds the object, and no session does."

### API

None change:

- `/totalrecall`: turns recall on or off in a session, and sets where its history lives.
- An agent file's recall settings: the recall that agent's sessions start with.
- `totalrecall/Recall`: whether a session has recall, its scope, and whether it is branched, for other mods.
- `src/protocol.ts`: the types the mod and the `totalrecall` program share.

### Depends on

cmod, oneclaude, and `cli/`

## The program, `cli/`

### Capabilities

None change:

- A person or an agent can bring past Claude Code and Codex chats into the history.
- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
- A person or an agent can see what an import will bring in before it runs.
- A person or an agent can leave out chats from before a day.
- A person or an agent can bring in what Claude's tools did, beside what was said.
- A person or an agent can bring in what is new since the last import.

### Precedent

UniiChat, and Durable Objects for who writes.

### API

```diff
  totalrecall import [--since <day>] [--tools] [--yes] [<export>…]: brings past chats in.
  totalrecall import --help: prints the flags.
  totalrecall serve: keeps the chat, for cmod to run.
  totalrecall/Filter: writes each recall turn's request, for oneclaude.
+ totalrecall/Threads: decides who writes in a thread, and which branch gets a mail.
+   decide(call): the Board's answer, for cmod
+   route(mail, newBranch): the session that gets it, for the mod
+   release(session): gives up its names, for the mod
```

### Depends on

cmod, now also for sessions and the Board, and the mod's types

## cmod, `core/`, built by its own builder

### Capabilities

A mod's program can decide a session's Board calls.

### Precedent

VS Code's extension API, as today.

### API

The interface's name stands where a function stood, as cmod's design "A mod's program decides a session's Board calls" says:

```ts
board.beforeCall({ method: WRITES, session: id }, 'totalrecall/Threads', { onFailure: 'refuse' })
```

`cmod serve` calls its `decide` on the same computer. The function in a session goes, because total recall is its only caller, so a mod decides a Board call in one way.

In the server that is to replace cmod, `board` and `recall` are modules of one server. `recall` hands `board` its `decide` when the server starts, and the interface name goes. The rules in `cli/src/` move with `recall`, because they know no session process.

### Depends on

none

## Related work

Decisions: [0004](../../architecture/decisions/0004-totalrecall-routes-to-branches-itself.md) keeps branches in total recall. cmod's 0017 allows critical fixes, a post that does not arrive among them.

Designs: the rules of [a busy branch](../busy-branch-gives-way/design.md) and [an ended branch](../ended-branch-gives-up-thread/design.md) move unchanged.

Other projects: cmod builds the call first.

## Overlaps

The program owns who holds a name, in place of `cmod/Database`, each session, and the main session's copy.

## Verification

- `bun run check` passes, with every case in `tests/board-threads.test.ts` kept.
- New test: a session whose worker never answers replies in its own thread, and the reply goes through. Today it is refused after 10 seconds.
- New test: two sessions write in one free thread at once. One is refused.
- New test: the program restarts, and each holder is the same.
- New test: a session of the old version takes a thread after the program started. One of the new version is refused there.
- New test: two mails of one new conversation arrive at once. Both go to one branch.
- New test: `cmod serve` answers no read while a write waits on another branch's thread. The write is still decided.
- On the maintainer's Mac, a session stopped by `kill -STOP` right after it replies: the reply is posted.
- On the computer that holds the chat: 1,000 decisions while it writes turns, the slowest under 1 second.

## Done when

Over one working day on the maintainer's Mac, `grep "totalrecall did not decide" ~/.local/share/cmod/services/cmod/cmod.log` finds no write.

## Revisions

- 3: cmod's database stays until the next release, because sessions of the old version still read it. In 2 the program deleted it at its first start.
- 2: the program follows the sessions, so a decision waits for `cmod serve` once. It also picks the branch for a mail, so the main session keeps no copy. The function in a session goes, and the form in the server that is to replace cmod is named. Both computers and the whole path are measured.
- 1: the first version.
