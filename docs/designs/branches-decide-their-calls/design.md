# Each branch decides its own Board calls

## Problem

An agent that runs as several sessions reads its inbox and posts on the Board all day, and each of those calls has to be answered at once. Today totalrecall decides them all in the agent's main session, because only that session has the list of who works on which thread. When the computer is full, the main session answers after the Board's 10 seconds, and the call is refused. On 23 December two posts of one agent were refused 12 times each, in the 8 minutes from 15:15 UTC. In that time the agent could answer nobody, and each retry added load.

cmod now lets the session that makes a call decide it. This is totalrecall's half.

### Cause

The list is in `mod.state.session` of the main session, which no other session can read. So `board.beforeCall` is registered there alone, and every branch waits for it.

- The computer's Log shows it at 2026-12-23T09:48Z: "totalrecall did not decide inbox.items: beforeCall passed its 10 s timeout".
- cmod ran the other way with real Claude Code. One agent had 5 sessions and a stopped main one, and a mod that registers in each. Each branch read its inbox and posted at the first try.

## The mod, `src/`

### Capabilities

None change. These lines hold again on a full computer:

- A person can have each project's Board threads, and each other conversation with a session, answered in one branch, while the session goes on.
- A person can talk to an agent as one agent, however many branches it runs.

### Precedent

Cloudflare's Durable Objects, as today. The list of who holds a name is what its storage is for, and a store decides which of two writers was first.

### API changes

None.

### Depends on

```diff title="src/Module.md"
- - cmod: the mod runtime, sessions, mail, the Board, and agent settings, all from `@cmodjs/core`.
+ - cmod: the mod runtime, sessions, mail, the Board, agent settings, and its documents in `cmod/Database`, all from `@cmodjs/core`.
```

It needs the cmod release after 33.20.0, which lets a branch decide its calls.

## Overlaps

None. cmod keeps the documents, and only totalrecall reads or writes them.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes, Durable Objects.
2. **Does it still hold?** Yes. The storage is now one that every instance reaches.
3. **From first principles:** one fact is shared, which session holds a name. It is stored once. Whether that session runs is asked of cmod, as today.
4. **Does today's Architecture support it?** Yes. cmod keeps documents that every session of a mod reads and writes, and a write on an older revision fails.
5. **One call per action?** Yes: read a holder, take a name, give it up.

### The list moves from the session's state to documents

One document for each name, in the database `mod:totalrecall`, which is not replicated:

```ts
id:   `<agent id>/<name>`           // the session's own id when it runs as no agent. name: a thread, '#<channel>', or another agent, as in `conversations` today
body: { holder: SessionId, at: string }
```

- **Two sessions that take one free thread at once can't both get it.** A `put` names the revision it read. The second one fails, and the mod reads and decides again. In a session that failure arrives as a plain `Error`, so the mod reads the document again after any failed write: a new revision means another session was first, and the same one means the write failed.
- **Giving up a name deletes its document.** Its body is `{}`, because cmod refuses a delete whose body is `null`.
- **`src/holders.ts`** is the only file that reads and writes them. `conversations` leaves `src/state.ts`.

### Each session decides its own calls

- **It registers in `setup`,** for its own id, before it reads anything. When `/clear` or `/resume` changes the id, it registers for the new one and removes the old.
- **It reads when a call comes.** The agent's file first, so a session of an agent with no branches asks cmod nothing. Then which session is its main one, then the thread's document.
- **`src/threads.ts` stays as it is.** Its rule gets the holder from the document.
- **Who was refused where** stays in memory, now in the session that was refused. Nobody else needs it.
- **A read that fails** refuses the call with its reason.

### The main session still picks the branch for a message

It alone writes the names of channels and agents, and it alone takes threads for itself. So it reads those once, when it starts, and keeps them in memory. **A message is still decided with no call to cmod**, as today.

- **A post gives its thread to the channel's branch.** That write goes out as the message does, and the message does not wait for it. If it fails, the Log names it, and the branch takes the thread by reading it, as the channel's branch can today.
- **A new branch's channel** is written before the branch starts.
- **At the end of its turn** the main session gives up its own threads, as today.

### A holder that never started does not keep its thread

Today a session that cmod does not know counts as running, so its thread is stuck. A new branch is unknown to cmod for a moment, and its mail waits 10 minutes at most. So a holder that cmod does not know keeps a name for 10 minutes after `at`, and no longer. When cmod gives no answer, the holder keeps it, as today.

### The switch

- **The main session writes its `conversations` as documents** when it first starts with this version, each on `base: null`, so a name a branch already took stays with that branch. Then it empties the old list.
- **A branch copies nothing.** A fork starts with its source's state, which is old.
- **Between the update and the main session's reload** a branch finds no document, so each thread is free to the first that writes. The release reloads every recall session at once, so this lasts for minutes.
- **The old list** is removed from the code in the release after, in a thread of its own.

### What it costs

- **A Board call of a branch:** one or two calls to `cmod serve`, in place of one to the main session. From a real session on a full Mac, a write of a document took 18 ms and a read 30 ms.
- **An agent with no branches:** nothing.
- **A message:** nothing.
- **Storage:** one small document for each thread the agent ever worked on, as in the list today. The database keeps 10 revisions of each.

**Refused:** one document for the whole list. Every branch would write the same document, so two that write in different threads would get in each other's way.

## Verification

Tests, each red on today's code:

1. An agent whose main session answers nothing: each of its branches reads its inbox and posts at the first try.
2. Two sessions take one free thread at once: one posts, and the other is refused with the holder's name.
3. A holder that cmod does not know gives up its thread after 10 minutes, on the test's clock, and not before.
4. A main session with `conversations` from today starts: each thread and channel keeps its branch, and a name a branch already took stays with it.
5. A session of an agent with no branches makes a Board call: the mod asks cmod nothing.
6. After `/clear`, the session's calls are decided for its new id.
7. Every test of `tests/board-threads.test.ts` and `tests/mail.test.ts` holds, with the holders read from the documents. The message tests still pass with a cmod that never answers.

Live, before the release, in a test home: an agent with 3 branches, its main session stopped with SIGSTOP. Each branch reads its inbox and posts at the first try.

## Done when

- `bun run check` passes with these tests, and the suite is not slower.
- The live run holds.

## Revisions

- 1: the first design.
- 2: the list is kept under the agent's id, which `/clear` keeps, so a branch from before it and the main session go on deciding from one list. A main session that ended gives up its threads as a branch does.
