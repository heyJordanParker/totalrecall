# A branched agent has one branch for each project

## Problem

A person who talks to a branched agent pays for each of its branches, and each branch is a whole Claude Code session on their computer. Since 0.11.2 every Board thread gets a branch of its own, so the work of one project spreads over dozens of them. The maintainer decided the rule in three steps:

- **16 December, why branches exist:** "you're getting overwhlemed on one thread & work seeps into other work".
- **17 December, how many:** "as long as this can sensibly get the related data to one branch, it's fine from my side", and "an orchestrator, its child agents, and its related tasks go to one branch, not multiple".
- **23 December, what he sees now:** "we have like 10 projects active but more branches than that which is weird".

So a branch keeps one project's work out of another's, and the tasks of one project share it. Until 0.11.1 the key was the agent whose thread it was. That opened a new branch for each post of a person, and two branches answered one thread. The change to the thread fixed that and broke the rule.

Counted from the telemetry of two branched agents, over 11 hours and 40 minutes on 23 December:

| | The first agent | The second |
| --- | --- | --- |
| Branches that worked on threads | 171 | 59 |
| Channels those threads are in | 17 | 12 |
| Most branches at work at once | 18 | 11 |
| The same with one for each channel | 10 | 7 |
| Times a post started work while another branch of its channel worked | 213 of 659, 32% | 52 of 228, 23% |

Six of their 249 branches worked on no thread at all, so other mail hardly opens any.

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
3. **From first principles:** two facts. Which branch works for a project, and which session holds a thread. The second can not be worked out from the first: the session a person types into can hold a thread, and a branch can write in a free thread of another project.
4. **Does today's Architecture support it?** Yes. `conversations`, in the agent's own session, maps a name to the session that holds it. A channel becomes one more name in it.

**What picks the session for a Board post:**

```diff title="src/mod.tsx, beforeMail"
  a post in a thread
- ├── a session holds the thread   -> that session
- └── none does                    -> a new branch, which takes the thread
+ ├── a session holds the thread   -> that session
+ ├── a branch holds its channel   -> that branch, which takes the thread
+ └── none does                    -> a new branch, which takes the channel and the thread
```

The channel is in the event, so no call is added. The channel's name in the map is `#` and its path, so it meets no thread's id and no agent's.

**What stays as it is:**

- **A thread never has two branches.** Its holder is looked up first, and `decide` in `src/threads.ts` still refuses a write in a thread another session holds. No line of it changes.
- **A thread that moves to another channel** stays with its holder.
- **Mail with no thread** goes to the branch of the agent that sent it. Six of 249 branches came from it, so it is left alone.
- **A branch that does not start** gives up all it holds, the channel too, so the next post opens another.
- **A branch ends after its turn and wakes for its next message.** So a project's branch uses nothing while nobody writes to it.

**A person's post does not wait for the other thread's work to end.** cmod hands a message to a running session at its next tool call, as it does today when two posts reach one branch. The branch reads it there, inside its turn. The median stretch of work was 3 minutes for the first agent and 1.4 for the second, and the longest 43 and 25.

**What it costs and saves:**

- Opening the branches was 13% of what they cost in 12 hours, 171 of 1,352 dollars. With one branch for each channel nearly all of that goes.
- A post that enters a running turn starts no turn of its own. A new turn often writes its part of the chat to the cache again: 563 of them did, for 417 dollars. How many of those go is unknown before it runs.
- A branch's context hardly grows with its turns. At the start of its first turn it held 121,000 tokens for half of the first agent's branches, 105,000 at the second, 126,000 at the fifth, and 147,000 from the twelfth on. A request reads those from the cache at a tenth of the price.
- Most of the cost is the work agents call these two for. This design does not change that.

**Threads of sleeping branches go free when the agent's own session starts.** It asks cmod once which sessions run, and drops each thread whose branch does not. A channel keeps its branch, asleep or not. So the update itself ends today's spread: the next post in any of the 115 threads goes to its channel's branch, and the first agent goes from 94 branches to 15 at most. When cmod does not answer, every thread keeps its branch until the next start.

**Why the channel is the unit:** it is named after the project's folder, its orchestrator owns it, and the post itself names it. Child agents post in it too. Two channels hold threads about several projects: the one for how agents work, and the one for the business. Each is one line of work with one owner, so each gets one branch.

**Why work does not seep:** a branch holds one turn at a time, and earlier turns drop out of its context when the next one opens, as every recall turn's do. A thread that comes in later finds the chat's summaries and no open work of another thread. Only posts that arrive inside a running turn share it, 32% and 23% of them by the table above, and those are of one project.

**Undo:** revert the commit and release. A `#` name left in the map is then read by nothing.

## Verification

1. `bun run check`, with these tests in `tests/mail.test.ts`, the first three failing on 0.12.11:
   - posts in two threads of one channel, sent together, start one branch
   - a post in a free thread of a channel whose branch ended reaches that same branch
   - a branch that does not start gives up its channel, and the next post there starts another
   - posts in two channels start two branches
   - after a start of the agent's own session, a post in a thread a sleeping branch held goes to the branch of its channel, and one in a thread a running branch holds goes to that branch
   - a post in a thread one branch holds reaches it, also when its channel has another branch
2. Live, before the release, in a test session with a branched history: posts in three threads of one channel open one branch. A post by a person sent while that branch works on another thread is in the branch's next request, and is answered in its own thread. The work on the other thread is finished after it.
3. Live, before the release: a record with three threads of one channel on three sleeping branches, as an agent has today. After the start of the agent's own session, a post in each of the three opens one branch together.

## Done when

- The tests above pass.
- In the first live test, three threads of one channel are answered by one branch, the post sent during its turn is answered in its own thread, and the other work is finished.
- In the second, three threads that three branches held are answered by one.

## Revisions

1. The first design.
2. Sleeping branches give up their threads at the start, so an agent that already has many branches gets few with the update. The reason branches exist, what a post waits for, and what a context costs are in.
