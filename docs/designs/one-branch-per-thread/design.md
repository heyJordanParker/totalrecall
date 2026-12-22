# An agent stays one agent, however many branches it runs

## Problem

Jarvis and the project manager answer many threads at once, so each runs branches, and several branches work on one thread. On 12-22 three branches of Jarvis accepted one Plan in 4 minutes, two asked cmod the same question, and one thread got 7 branches for 7 events in 21 minutes. Jordan reads each answer twice, and pays for each branch. It goes on: at 15:50Z four branches of the project manager took one post of his, and two posted a different "revision 5" 12 seconds apart (#th_32xsclgk2zpw-39c8pj).

Source: Jordan in #th_2k3r5e42hgiz, and his correction #th_2k3r5e42hgiz-37tepj: totalrecall keeps its branches to itself and does all the routing.

What happens today, read in `src/mod.tsx`:

- `conversationOf` picks the branch by who owns or wrote the post, never by its thread. A post by a person has no agent as its author, so it starts a new branch each time.
- A branch opens the agent's whole inbox, finds a post that another branch got, and answers it.
- Nothing stops a branch from writing in a thread that another branch works on.

Jordan corrected the first proposal: "This leaks totalrecall internals (the copies) to the broader world", and then: "THE POINT OF BRANCHED HISTORY IS FOR THIS TO BE ONE FUCKIGN AGENT FOR THE OUTER F*CKING WORLD. FUNDAMENTALLY." So one agent to everyone outside is the requirement, and one branch for each thread is only how totalrecall meets it. On 12-22 the session list showed 333 sessions under Jarvis and 183 under the project manager.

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

None in totalrecall's own UX.md. Everyone outside the agent, a person, another agent, the Board, and every list, meets one agent:

| Outside the agent | Today | Once both halves run | Whose half |
| --- | --- | --- | --- |
| a person posts twice in one thread | two branches could answer, until 0.11.2 | one answer, which knows both posts | totalrecall, released in 0.11.2 |
| a plan waits for its verdict | several branches can give one | one verdict | totalrecall, on cmod's `beforeCall` |
| a person types into the agent about a thread a branch has | the main session answers there too | the main session hands the words to that branch, and one answer comes in the thread | totalrecall, on cmod's `beforeCall` |
| a person opens the list of agents | every branch is a row | one row | cmod |
| a person stops the agent | one session stops | every branch stops | cmod |
| anyone writes to a branch's id | the branch answers as a second address | the agent gets it | cmod |

No message, label, refusal, or list outside the agent names a branch. A refused write is seen only by the session that made it.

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
| a branch does not start | | | it releases its threads, and its mail goes back to its sender |

- **Every kind of Board event of a thread goes the same way**, a mention, an unblock, and a finished task alike.
- **Jordan's words typed into main** can be about a held thread. The refusal gives main the command to pass them on, so one branch still does the work.
- **Main restarts while it holds a thread:** the next post there goes to a new branch, which takes the thread, as main has no turn open. Nothing runs at the restart.
- **A session starts a new thread:** the thread is free until a session of the agent writes in it again, or mail about it starts a branch.
- **An agent whose history is linear** registers no `beforeCall` listener, so its Board calls ask nothing and wait for nothing.
- **Main does not answer:** cmod refuses the call after 10 s, and mail waits in cmod, so a stall never makes a second branch.

### Order

1. The key becomes the thread. It needs nothing new from cmod, so it is released first, and one thread stops getting a branch per event.
2. The inbox and the refused writes follow, once cmod's `beforeCall` is out. `beforePost` goes from the mod with them.

## Verification

1. `bun test tests/mod.test.ts`: one test for each filled cell of the table, each failing on today's code where the cell is new.
2. Live, after step 1: two posts by a person and one by an agent in one thread, sent in the same second to a branched test session, reach one branch.
3. Live, after step 2, in a test instance with its own Board: a second branch lists no thread the first one holds, and its verdict label there is refused.

## Done when

The thread's first post holds this same list.

- `bun test tests/mod.test.ts` passes, with one test for each filled cell of the design's routing table.
- Two posts by a person and one by an agent, sent to one thread in the same second, reach one branch of a live session.
- In a test instance, a second branch's inbox lists no thread the first one holds, and its verdict label there is refused.
- No list, inbox, post, or message outside the agent shows more than one of it, and stopping it stops every branch.
- Before the release, on the code it ships, in a test instance: three branches that each hold a thread are let onto one free thread at the same moment, three times over. Each time one branch gives the verdict and the reply, and the other two are refused both.

## Revisions

- 1: the first.
- 2: main decides for every branch, on cmod's revision 2. So the record stays in main, and the program and its three new calls go. The key is released first, alone.
- 3: Jordan's correction is the requirement: one agent to everyone outside. The table under UX changes names every place a branch shows today, and whose half closes it. Step 1 is released in 0.11.2.
- 4: one Done-when list, the same here and in the thread's first post.
- 5: what the build found. `inbox catch-up` is refused in a branch, a linear session registers no listener, and the row for a deleted holder goes, because cmod tells a mod nothing of it and nobody has hit it.
- 6: the last Done-when line counts replies, not posts. A branch may open a thread that another branch then answers, and that is still one answer.
- 7: Jordan asked for fixes only to what we hit, and for no patches (#th_32xsclgk2zpw-3i70pj). Checked on the 78 sessions of Jarvis and the project manager since 0.12.0:
  - `inbox catch-up` in a branch is no longer refused, because no branch ever ran it. A branch that runs it still cannot write in another's thread.
  - Main no longer releases its threads at a restart. No turn of either agent was ever left open, and the next post already goes to a new branch.
  - The `beforeCall` listener is registered inside `pass`, the step that brings a session to its settings, which reports a failure and tries again. It was a separate call that dropped its error.
  - It keeps the rest. All 304 posts in 105 threads went to one branch per thread, 16 writes were refused in another branch's thread, and no thread got one answer twice.
- 8: the last Done-when line is the run with three branches, on the code of the release and before it. It was a day of counting after the release (#th_2k3r5e42hgiz-3iy7pj).
