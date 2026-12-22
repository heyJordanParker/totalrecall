# One branch works on each Board thread

## Problem

Jarvis and the project manager answer many threads at once, so each runs branches, and several branches work on one thread. On 12-22 three branches of Jarvis accepted one Plan in 4 minutes, two asked cmod the same question, and one thread got 7 branches for 7 events in 21 minutes. Jordan reads each answer twice, and pays for each branch.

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

Cloudflare's Durable Objects route each request by a name to the one object with that name. cmod's `asAgent` already copies them for a branch.

### API changes

None.

### Depends on

- cmod: `beforeMail`, with the Board event as data in `mail.event`, and `board.beforeCall`, both from #th_5vhp6shbvruq.
- The program, for the record of who holds a thread.

## The program, `cli/`

### Capabilities

No change.

### Precedent

No change. The record is the Durable Objects part of the mod's Precedent.

### API changes

```diff title="src/protocol.ts, the types both share"
+/hold     { agent, conversation, session }  ->  { session }   takes it if it is free, and answers who holds it
+/held     { agent }                         ->  { [conversation]: session }
+/release  { agent, conversation, session }  ->  {}
```

### Depends on

Nothing new.

## Overlaps

Who works on a thread is kept in totalrecall alone. The Board gets no holder, as cmod's design says too.

## UX changes

None in totalrecall. In a thread, a person's second message reaches the branch that has the first, in the middle of its work.

## Architecture

1. **One Precedent?** Durable Objects, for a branch's life, its order, and its name. Nothing comes from a second system.
2. **Does it still hold?** Yes. Today's deviation had no Precedent, and now it has one.
3. **From first principles:** one fact is needed, which session holds a conversation. The branch to send mail to, the inbox a branch sees, and the writes it may make are all worked out from it.
4. **Does today's Architecture support it?** No. The fact is in the main session's state, which no branch can read. It moves to the program on the computer the agent runs on. That is one process, so two takes at once get one answer.

| Fact | Store | Writer |
| --- | --- | --- |
| which session holds a conversation | a file per agent, in the program's data folder | the program, on `/hold` and `/release` |

A conversation is a thread's id, or for other mail the agent that sent it, as today.

### What each event does

| Event | Free | Held by this session | Held by another session of the agent |
| --- | --- | --- | --- |
| mail reaches the main session, its turn on that conversation open | main takes it | main gets it | the holder gets it |
| any other mail reaches the main session | a new branch takes it | a new branch takes it, as main's turn is over | the holder gets it, and wakes |
| `inbox.items` | listed in main only | listed | left out |
| a write in a thread: a post, a label, a claim, a block | the writer takes it | goes through | refused, with the command that sends the holder the words |
| main's turn ends | | main releases it | |
| a branch's turn ends | | it keeps it, asleep | |
| the holder is deleted, or does not start | | | released, and the mail takes the first column |

- **Every kind of Board event of a thread takes the same way**, a mention, an unblock, and a finished task alike.
- **Jordan's words typed into the main session** can be about a held thread. The refusal gives main the command to pass them on, so one branch still does the work.
- **The program does not answer:** a write is refused, and mail waits in cmod, so a stall never makes a second branch.

## Verification

1. `bun test tests/mod.test.ts`: one test for each filled cell of the table.
2. `bun test tests/holders.test.ts` in `cli/`: 50 takes of one thread at once get one holder, and it stays after the program starts again.
3. Live, in a test instance with its own Board: two posts and an unblock in one thread, sent in the same second, reach one branch. A second branch asked to label a verdict there is refused.

## Done when

- Checks 1 to 3 pass.
- For a day after the release, no thread has posts from two branches of one agent, and each revision Jarvis reviews has one verdict.

## Revisions

- 1: the first.
