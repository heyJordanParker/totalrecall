# A branch that has ended gives its thread to the branch that writes there

## Problem

Jarvis and the project manager answer the Board in branches, all day, and each run of a branch costs $1.17 on average at API prices. A thread belongs to the first branch that works on it, for good. When another branch has something to say there, the Board refuses it and gives it the command that mails its words to the first branch. That branch has usually ended long ago, so it is started again only to post words that another branch finished, and then it mails back that it did.

Measured in cmod's mail and telemetry, from 2026-12-22T18:00Z to 2026-12-23T02:20Z:

- Branches of the two agents ran 1,036 times, for $1,217.
- 49 of the mails between branches of one agent handed over words for a thread whose branch had ended. It had last worked a median of 40 minutes earlier.
- 31 mails answered those 49, most to say that the words are posted.
- So up to 80 of the 1,036 runs, 8%, did little but carry words.

Source: the project manager's 4-hour retro of 2026-12-23T01:18Z, in #th_aeptw5zmaocd-3stfpj, and jarvis's count in #th_ludvlnqeag7f-3otopj.

### No limit on how many branches run

The thread first asked for a limit. This design adds none, because a limit takes no work away. It only moves it, and Jordan wants a reply within 15 seconds. The last 24 hours, replayed with a limit for each agent:

| Limit | Jarvis's runs that wait, of 1,637 | Their median wait | Branch time moved, of 4,300 minutes |
| --- | --- | --- | --- |
| 10 | 125 | 46 s | 51 minutes |
| 8 | 455 | 131 s | 188 minutes |
| 6 | 689 | 31 minutes | 477 minutes |

- Jarvis had more than 8 branches at work in 88 minutes of the day, and the project manager never had more than 7.
- 10 of Jarvis's branches used 1.2 of the 9.39 busy cores, over 300 s from about 2026-12-22T23:09Z.

Fewer runs take load away without making anyone wait, and that is what this design does.

## The totalrecall mod, `src/`

### Capabilities

None change. These two lines stay as they are:

- A person can have each Board thread, and each other conversation with a session, answered in one branch of its own, while the session goes on.
- A person can talk to an agent as one agent, however many branches it runs.

### Precedent

Cloudflare's Durable Objects, as today. An idle object is removed from memory, and its name stays. The next request to that name starts an instance again, and the storage makes it the same object. A new instance reads its storage in `blockConcurrencyWhile` before it takes any request. Here the thread on the Board is that storage, so any branch of the agent can be the next instance once it has read the thread.

```diff title="src/Precedent.md"
 - Deviation: a session can be branched, and each conversation is one Durable Object: its name leads to one
-  instance, which gets every event of it in order, and wakes for the next one
+  instance, which gets every event of it in order, and wakes for the next one. Once that instance has ended,
+  a branch that has words for the thread is the next one, and it reads the thread before it writes
   <- a session answers several conversations at once.
```

### API changes

None.

### Depends on

- cmod: `board.beforeCall` and `sessions.get`, both as today.

## Overlaps

None. Which session holds a thread stays in totalrecall alone.

## UX changes

None. Everyone outside the agent still meets one agent.

## Architecture

1. **One Precedent?** Yes, Durable Objects.
2. **Does it still hold?** Yes. Today an ended instance keeps its name for good, and with this design it does not.
3. **From first principles:** three facts are needed: which session holds a thread, whether that session still runs, and whether the new one has read the thread. The mod stores the first in `conversations`, as today. cmod knows the second, so the mod asks. The third is the read itself, which the mod hears as a Board call.
4. **Does today's Architecture support it?** Yes. `decideCall` in `src/mod.tsx` already decides every write, in one place for all branches, and the mod already asks cmod with `sessions.get` whether a branch runs or is starting.

A branch takes the thread of an ended branch by reading it, never by writing in it:

| Board call in a thread that another branch holds | That branch runs, or is starting | That branch has ended |
| --- | --- | --- |
| a write | refused, with the command that sends it the words, as today | refused, every time, with "Another branch of you worked on #<thread> and has ended. Read it with cmod board read <thread>, and it is yours. Then write what it still lacks." |
| a read, by a session that was refused there | goes through, and changes nothing | goes through, and the thread moves to the reader |
| a read, by any other session | goes through, and changes nothing | the same |

- **All writes of one command get one answer.** A command that sets a label and then replies has both refused, because no read stands between them. After the read, both go through. So the label and the post never part.
- **Nothing is said twice.** The writer may not know what the ended branch posted. Two mails between branches in the window say that the words were already posted, #th_zpvlha3ovosy-3l4m and the verdict on #th_amuc4okbcwuv. One read of the thread takes the place of two runs.
- **Only a refused session takes the thread.** Branches read many threads they have no words for, and those reads move nothing.
- **How the mod hears a read:** `HEARD` in `src/threads.ts` gains `thread`, the Board call that `cmod board read <thread>` makes.
- **Who was refused where is kept in memory,** in the agent's own session. A reload of that session forgets it, and the next write is then refused once more with the same words.
- **What it costs:** each read of a thread by the agent now asks the agent's own session first, as each write does today. While that session restarts, a branch's read waits up to 10 seconds and can be refused with "Run it again", also as a write does today.
- **One command that writes, reads, and writes again** loses its first write and keeps its last. None of the 186 refused commands of all agents since 2026-12-22T18:00Z does that. 19 of them hold two or more writes in one thread, and none has a read between.
- **The next post in the thread goes to the new holder,** because mail follows `conversations` too. The ended branch hears nothing more of that thread, and keeps its others.
- **The agent's own session follows the same rule.** It takes the thread of an ended branch, and gives it up when its turn ends, as today.
- **Two refused branches read at once:** the mod looks at `conversations` again after cmod answers. The first gets the thread. The second meets a holder that runs, so its next write is refused as today.
- **The ended branch was started again before the read:** it runs, so it keeps the thread.
- **cmod does not answer whether the branch runs:** the mod treats it as running, so the write is refused as today, and no thread gets a second holder.
- **A branch with a command in the background** still runs, so it keeps its threads.

What stays: 25 hand-overs in the window went to a branch at work. They are right, because that branch may be writing the same answer.

## Verification

1. `bun test tests/mod.test.ts tests/threads.test.ts`, with one test for each of these. The first three fail on today's code:
   - a label and a reply sent one after the other in an ended branch's thread are both refused, and after a read both go through
   - the next post in that thread reaches the new holder
   - the refusal names the read, and no session to mail
   - a read by a session that was not refused moves nothing
   - a write in a running or starting branch's thread is refused as today, also after a read
   - two refused branches that read at once leave one holder
   - no answer from cmod leaves the holder as it is
2. In a test instance with its own Board, on the code of the release: one branch answers a thread and ends. A second branch sets a label and replies there in one shell command, reads the thread, and runs the command again.

## Done when

The thread's first post holds this same list. Both are checked before the release.

- `bun test tests/mod.test.ts tests/threads.test.ts` passes, with the tests named under Verification.
- In a test instance, a second branch sets a label and replies in the thread of an ended branch, in one command. Neither arrives before it reads the thread, and both arrive after, once. The first branch is not started again, and no mail goes between the two.

## Revisions

- 1: the first.
- 2: a branch takes the thread by reading it, so a label and a reply of one command are refused together.
