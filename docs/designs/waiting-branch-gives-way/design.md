# An agent goes on answering while one of its branches stands at a question

## Request

None. Agents with branches lost work to it on 24 December.

## Related requests

The maintainer, about branches: to everyone else, an agent with branches is one agent.

## Problem

An agent has branches, and one of them stops at a question on its screen that only a person can answer. The branch keeps every thread it wrote in, and every new message of its project goes to it. So the agent can't answer there from any other session, until somebody finds that screen.

On 24 December six branches of one agent stopped at Claude Code's question about the Opus model. The agent had two urgent verdicts ready in its running session, and the Board refused both: "another branch of you works on it". Follow-ups in those threads went to the stopped branches too.

### Cause

Two places in `src/mod.tsx` take a session at a question for one that works.

1. A Board write asks `mayRun` whether the thread's holder still runs. A session at a question runs.
2. `beforeMail` sends each new message of a conversation to the branch that holds it, whatever that branch does.

I ran one test for each on a copy of the code, with a branch whose `process.status` is `waiting`:

With it taken away: the running session's write says to read the thread, the read takes it, and the next write goes through. A new post starts a new branch. One other test of the two files fails, because my trial asked cmod before it routed a message. The design below asks nothing there.
With it back: the write is refused with "another branch of you works on #php-1", also after a read. The post goes to the waiting branch.

## Why

The people and agents that wait for an agent get its answer, and do not have to know that a branch of it stopped.

## Goal

none

## Current state

A verdict that is ready can't be posted. A new message waits at a branch that does not read it.

## Solution

A branch that stands at a question gives way. The next session of its agent that writes in one of its threads takes that thread, and the next message of its project or agent goes to a new branch.

The main session gives way in the same case. While it stands at a question, a post in a thread it wrote in during its open turn goes to its channel's branch. While it works, that post joins its turn as a note, as today. After the answer, the posts of the threads it still holds join its turn again.

## User's perspective

- An agent posts in a thread that a stopped branch held, after it reads the thread once.
- Whoever writes to the agent gets an answer from a session that runs.
- Two sessions of one agent still never write in one thread at once.
- Once somebody answers the question, the branch goes on with its turn. In a thread another session took, its next write is refused, as in any thread another session holds.
- A message that already waits at the stopped branch stays there. cmod hands it back once it ends that branch, which is cmod's own work.

## UX

1. A branch of a reviewer stands at a question, and holds the thread of a design.
2. The reviewer's running session posts its verdict there. The Board answers: "Another branch of you worked on it. Read it with cmod board read, and it is yours."
3. It reads the thread and posts the verdict.
4. The design's author answers in the thread. A new branch of the reviewer gets that post, takes the thread by the same read, and answers.

No UX.md changes.

## Architecture

```
the mod, in each session of an agent with branches
├── decides a Board write
│     the holder has ended                 → the writer reads, then has the thread   as today
│   + the holder waits at a question       → the same
│     the holder works, starts, or rests   → refused                                 as today
└── the agent's main session, decides a message
      the conversation's branch            → that branch, also one that ended        as today
    + that branch waits at a question      → a new branch, which gets the conversation
      a thread the main session works on   → a note in its turn                       as today
    + the main session waits at a question → the channel's branch
    + follows itself and each branch that holds a conversation, to know which one waits
```

1. **One Precedent?** Yes, Cloudflare's Durable Objects. A name leads to one instance, and when that instance can not answer, the next request gets a new one.
2. **Does it still hold?** Yes. One session holds each name at any moment.
3. **From first principles:** two facts are needed. Who holds a name is stored in `src/holders.ts`. Whether that session waits is cmod's `process.status`, so totalrecall stores nothing about it.
4. **Does today's Architecture support it?** Yes. A thread can already move from an ended branch, by a refusal and a read. A conversation can already move to a new branch, when one did not start.
5. **One call per action?** Yes. Nothing is added.

### How the mod does it

- `yields` asks cmod for the holder already. It now also yields when that answer has the status `waiting`, for a branch and for the main session.
- `beforeMail` must ask cmod nothing, because those calls took up to 9 seconds on a full computer. So the main session keeps a set of the sessions that wait, in memory, and reads it there.
- It fills the set from `Session.subscribe()`, one for itself and one for each branch that holds a conversation. The first event is a snapshot, which covers a question that stood before the mod started. A later event names only the part that changed, so after a `status` or `running` one the mod reads that session again. It runs one read at a time, and the changes that come during it cause one more.
- `providers('cmod/Sessions')` answers an empty list in a session. Only a program can listen there with a matcher and get the status in the event.
- A subscription that fails starts again after 1 to 30 seconds, as the recall filter does. One for a session cmod has no record of does not.
- A new branch is followed once it started. A branch that holds no conversation any more is followed no longer.
- When the main session's question is answered, it drops each thread another session took meanwhile, so the posts there go to the channel's branch.
- A reply to a mail a waiting branch sent takes the same way as a new message. A note for one stays in the main session.
- Mail that a waiting branch itself sent is still its own agent's mail, so it stays in the main session.
- While cmod does not answer, nothing changes: the branch keeps its threads and its messages, as today.

### What it costs

Three calls to cmod and one listener at start for each session it follows. The agent with the most has 51 branches that hold a conversation. Their calls took 0.8 to 1.3 seconds together, at a load of 115. Then one read after a status change, of which a turn with six commands made 17. No message and no Board call waits for one more answer. While a question stands, a new message can start a new branch, and when that one stops at a question too, the next message starts another. A message to a branch that works never does.

No data and no file moves. No Decision is added.

## The mod, `src/`

### Capabilities

None change. These are all of them:

- A person can turn recall on or off in one session.
- A person can keep one history for every session, for one agent, for one agent in one project, or for one agent on one computer.
- A person can set the recall an agent's sessions start with in that agent's file.
- A person can give several agents one shared history.
- A person can have each project's Board threads, and each other conversation with a session, answered in one branch, while the session goes on.
- A person can keep a branch open after its answer, until they close it.
- A person can talk to an agent as one agent, however many branches it runs.
- A person can work on without the session's context ever filling up.
- An agent can read any earlier message whole.
- An agent can read a subagent's whole conversation.
- An agent can read when a message was sent.
- A mod author can show whether a session has recall.

### Precedent

UniiChat, and for branches Cloudflare's Durable Objects. One deviation in `src/Precedent.md` gets one more case:

```diff
-  wakes for the next one. A branch that has words for a thread of its own channel, or for one whose last
-  writer has ended, reads the thread before it writes
+  wakes for the next one. An instance that waits at a question gives way to a new one. A branch that has
+  words for a thread of its own channel, or for one whose last writer has ended or waits at a question,
+  reads the thread before it writes
```

`src/CLAUDE.md` gets the same case in its two Facts about `beforeMail` and `board.beforeCall`.

### API

None change. These are all of them:

- `/totalrecall`: turns recall on or off in a session, and sets where its history lives.
- An agent file's recall settings: the recall that agent's sessions start with.
- `totalrecall/Recall`: whether a session has recall, its scope, and whether it is branched, for other mods.
- `src/protocol.ts`: the types the mod and the `totalrecall` program share.

### Depends on

- cmod
- oneclaude
- `cli/`, the `totalrecall` program

## Related work

- [An ended branch gives up its thread](../ended-branch-gives-up-thread/design.md) made the refusal and the read that take a thread over. This adds the second case for it.
- [Mail asks no turn](../mail-asks-no-turn/design.md) took cmod's answers out of the way of a message. This keeps them out.
- [totalrecall alone sends each message to its branch](../../architecture/decisions/0004-totalrecall-routes-to-branches-itself.md) holds.
- cmod's own work on a session that waits tells the agent that a session waits, ends such a session at once on `cmod sessions end`, and gives a question before the first turn the status `waiting`. This design needs none of it to ship, and covers that last case once cmod has it.

## Overlaps

Which session waits is cmod's fact. Which session holds a thread or a conversation is totalrecall's. Neither changes.

## Plan

1. The tests, red on today's code.
2. The thread: `yields` in `src/mod.tsx`. After it, an agent posts where a stopped branch held the thread. Push this first, because agents are held up by it now.
3. The message: the subscriptions and `beforeMail`, for a waiting branch and for a waiting main session. After it, a new message reaches a session that can answer.
4. The two lines in `src/Precedent.md` and `src/CLAUDE.md`.

## Verification

In `tests/board-threads.test.ts`:

- A thread whose holder waits: a write of the main session, and one of another branch, is told to read, the read takes the thread, and the next write goes through.
- The main session waits and holds a thread: a branch takes it in the same way.
- A branch whose question was answered: its next write in a thread another session took is refused.
- A holder with the status `running`, `ready`, or `starting` keeps its thread.

In `tests/mail.test.ts`:

- A branch that starts to wait after the mod loaded, and one that waited before: the next post in its channel starts one new branch, and two posts sent together start one.
- A reply to a mail the waiting branch sent goes to a session that does not wait.
- A branch whose question was answered before the next post gets that post.
- A post makes no call to cmod before it is routed, as the test there checks today.
- The main session comes to a question, or stood at one before: a post in a thread it wrote in during its open turn goes to the channel's branch.
- The main session works: that post joins its turn as a note.
- The main session's question was answered: a post in a thread it still holds joins its turn, and one in a thread a branch took goes to the channel's branch.
- A subscription fails while the branch comes to a question: once it starts again, the next post goes to a new branch.

In real sessions with cmod: a branch asks with `AskUserQuestion`, and stands at it. The main session writes in the thread that branch holds, reads it, and writes again. A new post in that channel starts a new branch. Then the question is answered, and the first branch ends its turn. The same with a restart of `cmod serve` before the question.

## Done when

- `bun run check` passes with these tests, and the suite is not slower.
- The run in real sessions holds.

## Revisions

- 1: the first design.
- 2: the main session follows sessions with `Session.subscribe()`, because a session has no provider of `cmod/Sessions` to listen to. A waiting main session gives way too.
