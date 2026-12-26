# An agent with branches posts on the Board, also from a session that gets no processor

## Request

None from Jordan. Jarvis reported four refused replies to him within 10 minutes.

## Related requests

> THE POINT OF BRANCHED HISTORY IS FOR THIS TO BE ONE FUCKIGN AGENT FOR THE OUTER F*CKING WORLD. FUNDAMENTALLY.
> <cite>Jordan, 12-22</cite>

So a write nobody decided on must not go through.

> I do NOT want to hear any more excuses that "the mac is overloaded".
> <cite>Jordan, 12-26</cite>

So neither a longer limit nor a busy Mac is an answer.

## Problem

The Board asks total recall whether another branch holds the thread an agent replies in. After 10 seconds with no answer it refuses the reply. The agent posts again, and Jordan waits longer.

cmod's log on his Mac holds 39 refused writes between 12:30 and 13:47 UTC on 26 December, five of them in one minute.

### Cause

1. total recall's decision came later than 10 seconds.
2. It runs inside the session that posts, on the one worker thread all mods share there. That thread waits for a processor. In four sessions it had work in 17% to 59% of the samples, at a load of 140 to 150.
3. The decision itself is small. Outside a session, its reads for a thread the session holds took 21 ms at the median and 0.22 seconds at the slowest of 125.
4. `cmod serve` does not explain it. In those 39 minutes its event loop was never more than 6.7 seconds late, and less than 1 second in 13 of them.

**Root cause:** each session decides its own Board calls, in its own process.

**Also causes:** the refusals fixed before for one kind of call each, by taking the main session out of the wait and by letting late reads through.

**Proof:** the same reads outside a session, under the same load. Verification tests the whole fix.

**Decided by:** the totalrecall orchestrator

## Why

An agent's answer reaches Jordan the first time it is posted.

## Goal

none

## Current state

A write is refused when the agent's session is late, and the agent posts again.

## Solution

One program on each computer decides who writes in a thread. It is `totalrecall serve`, which runs there already. The session that posts takes no part.

## Ways

| What has to be true | The program decides | The session makes fewer reads | `cmod serve` stores and compares the holder |
| --- | --- | --- | --- |
| A post goes through while its session gets no processor | yes | no | yes |
| Two branches never answer one thread | yes | yes | yes |
| A write with no decision is refused | yes | yes | yes |
| Only total recall knows branches | yes | yes | no |
| A branch takes over what its sibling no longer works on | yes | yes | no |

- **Fewer reads:** a write in one's own thread makes one read already, and came late.
- **`cmod serve` compares:** it would need the rule for when a branch gives way, which decision 0004 keeps in total recall.

## User's perspective

An agent with branches posts once. Every refusal that names another branch reads as today.

## UX

1. Jarvis answers Jordan, while 200 sessions share the Mac.
2. The reply is on the Board after the first try.

No UX.md changes.

## Architecture

```
an agent's write
└── cmod serve asks who decides
-   └── the session's worker thread
-       └── reads the holder from cmod/Database, and decides
+   └── totalrecall serve, one on each computer
+       ├── looks up the holder in its own file
+       ├── another session holds it: reads that session, its last
+       │   turn, and its mail from cmod serve, at once
+       └── decides, and stores a new holder before it answers
```

| Part | What only it writes | What it asks |
| --- | --- | --- |
| `totalrecall serve` | who holds each name, which sessions are branched | cmod: the holder's session, turn, mail |
| The mod | nothing | its program: hold, release, list |
| `cmod serve` | sessions, turns, mail | the program: decide this call |

**The fault:** one fact for each agent is worked out in every session. Whoever stores a fact decides on it.

**What refuses an agent:** a write in a thread another branch works on, and a write with no decision in 10 seconds, both as today.

1. **One Precedent?** Yes, Cloudflare's Durable Objects. An object runs outside the workers that call it. Today's code runs it inside each.
2. **Does it still hold?** Yes.
3. **From first principles:** who holds a name and since when, and which sessions are branched, are total recall's. What a session does is cmod's.
4. **Does today's Architecture support it?** No. cmod asks only sessions about a Board call, so cmod changes.
5. **One call per action?** Yes, see the API.

### How it works

- The program is the only writer of a SQLite file in its data folder. A holder's record has its name, session, and last write, so no turn is checked for the holder's own write.
- `src/threads.ts` and `yields` move to `cli/src/`, with every rule and answer unchanged.
- A call of a session that is not stored as branched goes through. The mod says so in `setup`, at each change, and before a branch starts.
- Calls on one thread are decided in order. A late inbox or read still goes through.
- The service gets `processType: 'Interactive'`, because macOS slows one without it on a busy Mac.
- `src/holders.ts`, `decideHere`, `isElsewhere`, `isOpenSince`, and the listeners of a refusal go. `beforeMail` still decides from its copy.
- On its first start the program takes over the holders in cmod's `mod:totalrecall` database, and deletes it.

### What it costs

The running service answered in 2.2 ms at the median and 0.47 seconds at the slowest of 1,047, at a load of 134 to 155. The three reads on another holder took 37 ms and 2.2 seconds, of 256. On the computer that holds the chat, the program also writes turns, which is not measured yet.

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
+ totalrecall/Threads: decides who writes in a thread, for cmod and the mod.
+   decide(call), hold(agent, names, session), release(agent, session),
+   held(agent), branched(session, agent, main | null)
```

### Depends on

cmod, now also for sessions and the Board, and the mod's types

## cmod, `core/`, built by its own builder

### Capabilities

A mod's program can decide a session's Board calls.

### Precedent

VS Code's extension API, as today.

### API

The form is cmod's to choose. I propose the name of an interface where a listener stands:

```ts
board.beforeCall({ method: WRITES, session: id }, 'totalrecall/Threads', { onFailure: 'refuse' })
```

`cmod serve` calls its `decide` on the same computer, and nothing in the session. The matcher, the 10 seconds, and `onFailure` stay. While the program restarts, the call waits within them.

### Depends on

none

## Related work

Decisions: [0004](../../architecture/decisions/0004-totalrecall-routes-to-branches-itself.md) keeps branches in total recall. cmod's 0017 allows critical fixes, a post that does not arrive among them.

Designs: the rules of [a busy branch](../busy-branch-gives-way/design.md) and [an ended branch](../ended-branch-gives-up-thread/design.md) move unchanged.

Other projects: cmod builds the call first.

## Overlaps

The program owns who holds a thread, in place of `cmod/Database` and each session.

## Verification

- `bun run check` passes, with every case in `tests/board-threads.test.ts` kept.
- New test: a session whose worker never answers replies in its own thread, and the reply goes through. Today it is refused after 10 seconds.
- New test: two sessions write in one free thread at once. One is refused.
- New test: the program restarts, and each holder is the same.
- On Jordan's Mac, a session stopped by `kill -STOP` right after it replies: the reply is posted.
- On the computer that holds the chat: 1,000 decisions while it writes turns, the slowest under 5 seconds.

## Done when

Over one working day on Jordan's Mac, `grep "totalrecall did not decide" ~/.local/share/cmod/services/cmod/cmod.log` finds no write.

## Revisions

- 1: the first version.
