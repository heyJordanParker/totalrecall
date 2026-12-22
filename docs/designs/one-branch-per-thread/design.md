# One branch works on each Board thread

## Problem

Jarvis and the project manager answer many threads at once, so each runs branches, and several branches work on one thread. On 12-22 three branches of Jarvis accepted one Plan in 4 minutes, two asked cmod the same question, and one thread got 7 branches for 7 events in 21 minutes. Jordan reads each answer twice, and pays for each branch. It goes on: at 15:50Z four branches of the project manager took one post of his, and two posted a different "revision 5" 12 seconds apart (#th_32xsclgk2zpw-39c8pj).

Source: Jordan in #th_2k3r5e42hgiz, and his correction #th_2k3r5e42hgiz-37tepj: totalrecall keeps its branches to itself and does all the routing.

What happens today, read in `src/mod.tsx`:

- `conversationOf` picks the branch by who owns or wrote the post, never by its thread. A post by a person has no agent as its author, so it starts a new branch each time.
- A branch opens the agent's whole inbox, finds a post that another branch got, and answers it.
- Nothing stops a branch from writing in a thread that another branch works on.

## The totalrecall mod, `src/`

### Capabilities

```diff title="src/Capabilities.md"
-- A person can have each conversation with a session answered in a branch of its own, while the session goes on.
+- A person can have each Board thread, and each other conversation with a session, answered in one branch of its own, while the session goes on.
+- A person can talk to an agent as one agent, however many branches it runs.
```

### Precedent

```diff title="src/Precedent.md"
-- Deviation: a session can be branched <- a session answers several conversations at once.
+- Deviation: a session can be branched, and each conversation is one Durable Object: its name leads to one
+  instance, which gets every event of it in order, and wakes for the next one
+  <- a session answers several conversations at once.
```

Cloudflare's Durable Objects route each request by a name to the one object with that name. cmod's half gives the place where that is decided: the agent's own session, for every branch.

### API changes

None.

### Depends on

- cmod: `beforeMail`, as today.
- cmod: `board.beforeCall`, which hears every branch's Board calls in the agent's own session, from #th_5vhp6shbvruq revision 2.

## Overlaps

Who works on a thread is kept in totalrecall alone. The Board gets no holder, as cmod's design says too.

## UX changes

None in totalrecall. In a thread, a person's second message reaches the branch that has the first.

## Architecture

1. **One Precedent?** Durable Objects, for a branch's life, its order, and its name. Nothing comes from a second system.
2. **Does it still hold?** Yes. Today's deviation had no Precedent, and now it has one.
3. **From first principles:** one fact is needed, which session holds a conversation. The branch to send mail to, the inbox a branch sees, and the writes it may make are all worked out from it.
4. **Does today's Architecture support it?** Yes. The fact is `conversations` in the agent's own session, saved with it, and cmod asks that session about every branch's call. Only its key is wrong: it names who wrote or owns the post, and it will name the thread.

| Fact | Store | Writer |
| --- | --- | --- |
| which session holds a conversation | `conversations` in the agent's own session, saved as today | the mod in that session |

A conversation is a thread's id, or for other mail the agent that sent it, as today. The writer is one listener in one session, so two events at once get one answer.

### What each event does

"Main" is the agent's own session, the one a person talks to.

| Event | Free | Held by the session it concerns | Held by another session of the agent |
| --- | --- | --- | --- |
| mail reaches main, whose open turn holds that conversation | | main gets it as a note | |
| any other mail reaches main | a new branch takes it | | the holder gets it, and wakes |
| a session opens its inbox | listed in main only | listed | left out |
| a session writes in a thread: a post, a label, a claim, a block | the writer takes it | goes through | refused, with the command that sends the holder the words |
| main's turn ends | | main releases it | |
| a branch's turn ends | | it keeps it, asleep | |
| the holder is deleted, or does not start | | | released, and the mail takes the first column |

- **Every kind of Board event of a thread goes the same way**, a mention, an unblock, and a finished task alike.
- **Jordan's words typed into main** can be about a held thread. The refusal gives main the command to pass them on, so one branch still does the work.
- **Main restarts with a turn open:** the turn is over, so main releases what it held at its next start.
- **Main does not answer:** cmod refuses the call after 10 s, and mail waits in cmod, so a stall never makes a second branch.

### Order

1. The key becomes the thread. It needs nothing new from cmod, so it is released first, and one thread stops getting a branch per event.
2. The inbox and the refused writes follow, once cmod's `beforeCall` is out. `beforePost` goes from the mod with them.

## Verification

1. `bun test tests/mod.test.ts`: one test for each filled cell of the table, each failing on today's code where the cell is new.
2. Live, after step 1: two posts by a person and one by an agent in one thread, sent in the same second to a branched test session, reach one branch.
3. Live, after step 2, in a test instance with its own Board: a second branch lists no thread the first one holds, and its verdict label there is refused.

## Done when

- Checks 1 to 3 pass.
- For a day after step 2 is released, no thread has posts from two branches of one agent, and each revision Jarvis reviews has one verdict.

## Revisions

- 1: the first.
- 2: main decides for every branch, on cmod's revision 2. So the record stays in main, and the program and its three new calls go. The key is released first, alone.
