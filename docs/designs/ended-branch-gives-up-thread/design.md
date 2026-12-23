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

Cloudflare's Durable Objects, as today. An idle object is removed from memory, and its name stays. The next request to that name starts an instance again, and the storage makes it the same object. Here the shared history is the storage, so any branch of the agent can be the next instance.

```diff title="src/Precedent.md"
 - Deviation: a session can be branched, and each conversation is one Durable Object: its name leads to one
-  instance, which gets every event of it in order, and wakes for the next one
+  instance, which gets every event of it in order, and wakes for the next one. Once that instance has ended,
+  a branch that writes there is the next one, as they share one history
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
3. **From first principles:** two facts are needed, which session holds a thread, and whether that session still runs. The mod stores the first in `conversations`. cmod knows the second, so the mod asks and stores nothing new.
4. **Does today's Architecture support it?** Yes. `decideCall` in `src/mod.tsx` already decides every write, in one place for all branches, and the mod already asks cmod with `sessions.get` whether a branch runs or is starting.

One cell of the routing table changes, a write in a thread that another branch holds:

| That branch | Today | With this design |
| --- | --- | --- |
| runs, or is starting | refused, with the command that sends it the words | the same |
| has ended | the same refusal | the thread moves to the writer. This first write is refused with "Another branch of you worked on #<thread> and has ended, so the thread is yours now. Read its newest replies, then write what they still lack." The next write goes through |

- **The first write is refused, so nothing is said twice.** The writer may not know what the ended branch posted. Two mails between branches in the window say that the words were already posted, #th_zpvlha3ovosy-3l4m and the verdict on #th_amuc4okbcwuv. One read of the thread takes the place of two runs.
- **The next post in the thread goes to the writer,** because mail follows `conversations` too. The ended branch hears nothing more of that thread, and keeps its others.
- **The agent's own session follows the same rule.** It takes the thread of an ended branch, and gives it up when its turn ends, as today.
- **Two branches write at once in the thread of an ended one:** the mod looks at `conversations` again after cmod answers. The first gets the thread, and the second meets a holder that runs, so it is refused as today.
- **cmod does not answer whether the branch runs:** the mod treats it as running, so the write is refused as today, and no thread gets a second holder.
- **A branch with a command in the background** still runs, so it keeps its threads.

What stays: 25 hand-overs in the window went to a branch at work. They are right, because that branch may be writing the same answer.

## Verification

1. `bun test tests/mod.test.ts tests/threads.test.ts`, with one test for each of these. The first two fail on today's code:
   - a write in an ended branch's thread is refused once, and the same write then goes through
   - the next post in that thread reaches the writer
   - a write in a running or starting branch's thread is refused as today
   - two writers at once leave one holder
   - no answer from cmod leaves the holder as it is
2. In a test instance with its own Board, on the code of the release: one branch answers a thread and ends, and a second branch replies there.

## Done when

The thread's first post holds this same list. Both are checked before the release.

- `bun test tests/mod.test.ts tests/threads.test.ts` passes, with the tests named under Verification.
- In a test instance, a second branch's reply in the thread of an ended branch is posted by the second branch, once. The first branch is not started again, and no mail goes between the two.

## Revisions

- 1: the first.
