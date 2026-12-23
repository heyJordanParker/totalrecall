# A branched agent has one branch for each project

## Problem

A person who talks to a branched agent pays for each of its branches, and each branch is a whole Claude Code session on their computer. Since 0.11.2 every Board thread gets a branch of its own, so the work of one project spreads over dozens of them. The maintainer decided the rule in three steps:

- **16 December, why branches exist:** "you're getting overwhlemed on one thread & work seeps into other work".
- **17 December, how many:** "as long as this can sensibly get the related data to one branch, it's fine from my side", and "an orchestrator, its child agents, and its related tasks go to one branch, not multiple".
- **23 December, what he sees now:** "we have like 10 projects active but more branches than that which is weird".

So a branch keeps one project's work out of another's, and the tasks of one project share it.

Counted from the telemetry of two branched agents, over 11 hours and 40 minutes on 23 December:

| | The first agent | The second |
| --- | --- | --- |
| Branches that worked on threads | 171 | 59 |
| Channels those threads are in | 17 | 12 |
| Most branches at work at once | 18 | 11 |
| The same with one for each channel | 10 | 7 |
| Times a post started work while another branch of its channel worked | 213 of 659, 32% | 52 of 228, 23% |

The threads stay with their branches, too: at 13:55 UTC the first agent had 115 open threads on 94 branches, and the second 111 on 36.

## The totalrecall mod, `src/`

### Capabilities

```diff title="src/Capabilities.md"
-- A person can have each Board thread, and each other conversation with a session, answered in one branch of its own, while the session goes on.
+- A person can have each project's Board threads, and each other conversation with a session, answered in one branch, while the session goes on.
```

The other ten lines stay:

- A person can turn recall on or off in one session.
- A person can keep one history for every session, for one agent, for one agent in one project, or for one agent on one computer.
- A person can set the recall an agent's sessions start with in that agent's file.
- A person can give several agents one shared history.
- A person can talk to an agent as one agent, however many branches it runs.
- A person can work on without the session's context ever filling up.
- An agent can read any earlier message whole.
- An agent can read a subagent's whole conversation.
- An agent can read when a message was sent.
- A mod author can show whether a session has recall.

### Precedent

Cloudflare's Durable Objects, as today: a name leads to one instance, which gets every event of it in order, and wakes for the next one. Only the name changes.

```diff title="src/Precedent.md"
-- Deviation: a session can be branched, and each conversation is one Durable Object: its name leads to one
+- Deviation: a session can be branched, and each project's Board channel, and each other agent that writes
+  to it, is one Durable Object: its name leads to one
```

### API changes

None.

### Depends on

As today: cmod's `beforeMail`, and `board.beforeCall`.

## Overlaps

None. Which session holds a thread or a channel is kept in totalrecall alone, as today.

## UX changes

None in `UX.md`. Two things change for a person who posts in a thread:

- **An agent runs fewer sessions.**
- **A post can meet a branch that works on another thread of the project.** Today it gets a branch with nothing else to do. From 01:45 to 13:40 UTC the maintainer wrote 11 posts on the Board. For 5 of them the first agent had a branch at work in the same channel. That branch's next request, which would have held the post, came after 30 s for half of them, and after 127 s at most. In return the post waits for no session to start. The agent answers it at that step or after it, as it does now when two posts reach one branch.

## Architecture

1. **One Precedent?** Yes, Durable Objects.
2. **Does it still hold?** Yes. A project's channel is a name, as a thread was.
3. **From first principles:** two facts. Which branch answers for a project, which lasts, and which session wrote last in a thread, so that two never answer it at once. Today the second decides where a post goes, too.
4. **Does today's Architecture support it?** Yes. `conversations`, in the agent's own session, maps a name to a session. A channel becomes one more name in it, and alone picks the branch for a post. A thread's entry only decides who may write.

**What picks the session for a Board post:**

```diff title="src/mod.tsx, beforeMail"
  a post in a thread
  ├── the agent's own session wrote there in its open turn -> that session, as today
- ├── a session holds the thread           -> that session, asleep or not
- └── none does                            -> a new branch, which takes the thread
+ ├── its channel has a branch             -> that branch, at work or asleep, which takes the thread
+ └── it has none                          -> a new branch, which takes the channel and the thread
```

The channel is in the event. No rule asks what another branch does now, so cmod is not asked.

- **A branch never gets a post of another project.** On 23 December 99 of 761 posts to the first agent went to another project's branch, and 206 of 419 to the second. By this rule none does, at work or not.
- **A branch can still write in another project's thread.** The answer goes to that project's branch, which reads the thread. The writer does not get it, even in the same turn.
- **One branch answers a thread.** The post gives the thread to the project's branch, so a later write by the other one is refused as today: with the command that hands over its words, or, once that branch ended, until it reads the thread.
- **A project's branch gets its own thread back without a post, too.** Today a branch that wrote there keeps the thread while it works on anything. Now the project's branch is told to read the thread first, and then has it, as with an ended branch today. The refusal says "worked on" the thread, without "and has ended". Only a write about to be refused looks up the thread's channel, with `board.thread`.
- **The update itself ends today's spread.** The next post in each open thread goes to its channel's branch. Nothing is moved or freed. A branch at work on such a thread at that moment finishes its turn.
- **Mail with no thread** goes to the branch of the agent that sent it, as today.
- **A branch has its channel before it starts,** so a second post finds it. One that does not start gives up all it holds, the channel too, so the next post opens another.

**Why the channel is the unit:** it is named after the project's folder, its orchestrator owns it, its child agents post in it, and the post itself names it. Two channels hold threads about several projects: the one for how agents work, and the one for the business. Each has one owner, so each gets one branch.

**Why work does not seep:** a branch holds one turn at a time, and earlier turns drop out of its context when the next one opens, as every recall turn's do. Only posts that arrive inside a running turn share it, 32% and 23% of them by the table above, and those are of one project.

**A person's post does not wait for the other thread's work to end.** cmod hands a message to a running session at its next tool call, as it does today when two posts reach one branch.

**What it costs and saves:**

- Opening the branches was 13% of what they cost in 12 hours, 171 of 1,352 dollars. Nearly all of that goes.
- A branch's context hardly grows: a median of 121,000 tokens at its first turn, and 147,000 from the twelfth on.
- Most of the cost is the work agents call these two for. This design does not change that.

**Undo:** revert the commit and release. Nothing then reads a `#` name left in the map.

## Verification

1. `bun run check`, with these tests in `tests/mail.test.ts`, the first three and the fifth failing on 0.12.11:
   - posts in two threads of one channel, sent together, start one branch
   - a post in a free thread of a channel whose branch ended reaches that same branch
   - a branch that does not start gives up its channel, and the next post there starts another
   - posts in two channels start two branches
   - after a branch wrote in a thread of a second channel, the next post there goes to the second channel's branch: while the writer is in that turn, in a later turn, and after it ended. The writer's next write there is refused
   - a second post in a channel whose branch is starting goes to that branch
   - in `tests/board-threads.test.ts`: a channel's branch that writes in its own thread, held by another branch at work, is told to read it, and then has it. A branch of another channel is refused
2. Live, before the release, in a test session with a branched history: posts in three threads of one channel open one branch. A post by a person sent while that branch works on another thread is in the branch's next request, and is answered in its own thread. The work on the other thread is finished after it.
3. Live, before the release: a record with three threads of one channel on three sleeping branches, as an agent has today. A post in each of the three opens one branch together.

## Done when

- The tests above pass.
- In the first live test, three threads of one channel are answered by one branch, the post sent during its turn is answered in its own thread, and the other work is finished.
- In the second, three threads that three branches held are answered by one.

## Revisions

1. The first design.
2. An agent that already has many branches gets few with the update. The reason branches exist, what a post waits for, and what a context costs are in.
3. The same, shorter.
4. A thread's last session counts only while it works. Nothing is freed at a start.
5. The channel alone picks the branch, so a post never goes to another project's branch, whatever that one works on.
