# A copy of an agent stays open while a person has it open

## Problem

A branched agent answers each conversation in a copy of itself, a branch, which ends its own session seconds after its answer. A person can open such a branch in an app such as Herdr and read or type in it, and it closes under them. The maintainer hit it on 23 December: "OR THEY AUTO FUCKING CLOSE". From 12:20 to 13:22 UTC that day 26 branches ended this way.

The cause is one call. When its turn is over, a branch calls `sessions.current.end()`, which ends it whoever has it open.

## The totalrecall mod, `src/`

### Capabilities

```diff title="src/Capabilities.md"
+- A person can keep a branch open after its answer, until they close it.
```

The other lines stay:

- A person can turn recall on or off in one session.
- A person can keep one history for every session, for one agent, for one agent in one project, or for one agent on one computer.
- A person can set the recall an agent's sessions start with in that agent's file.
- A person can give several agents one shared history.
- A person can have each Board thread, and each other conversation with a session, answered in one branch of its own, while the session goes on.
- A person can talk to an agent as one agent, however many branches it runs.
- A person can work on without the session's context ever filling up.
- An agent can read any earlier message whole.
- An agent can read a subagent's whole conversation.
- An agent can read when a message was sent.
- A mod author can show whether a session has recall.

### Precedent

Cloudflare's Durable Objects, as today. An idle object is evicted by the platform, never by itself, and stays while a client is connected. The branch says it is done, and cmod decides when it goes.

### API changes

None.

### Depends on

cmod, as today, and its `sessions.current.release()` in the version that waits while a pane holds the session. `package.json` and the plugin's minimum version name that version.

## Overlaps

Whether a person has a session open is cmod's fact alone. totalrecall never asks for it.

## UX changes

None in `UX.md`. A branch a person has open stays after its answer, which is how every other session behaves.

## Architecture

1. **One Precedent?** Yes, Durable Objects.
2. **Does it still hold?** Yes, better than before: a branch no longer evicts itself.
3. **From first principles:** one fact, that the branch's work is done, which totalrecall knows, and one, that a person has it open, which cmod knows.
4. **Does today's Architecture support it?** Yes. The call exists.
5. **One simple call?** Yes, `release()`.

```diff title="src/mod.tsx, endBranch"
-      if (!waiting) await sessions.current.end()
+      if (!waiting) await sessions.current.release()
```

- **A branch nobody has open ends at once, as today.** `release` ends it as soon as it is ready for a prompt, and its turn is over by then.
- **A person who types in it** starts a turn. That cancels the release, and the end of that turn releases it again.
- **A branch that stays open can still get its thread's next post.** It answers there, as a running branch does today.
- **A branch a person resumed in their own terminal** is not cmod's to end, and `release` fails for it. It stays, and the failure is not logged as a fault.

**The order of the releases:** until cmod waits, `release` ends an open branch as `end` does. So this version ships after that cmod version, never before.

**Undo:** revert the commit and release.

## Verification

1. `bun run check`, with these tests in `tests/branch-end.test.ts`, each failing on 0.12.11:
   - a branch whose turn is over is released, and does not end itself
   - a branch whose release is refused stays, and logs no fault
   - a branch that answers a second prompt is released again after it
2. Live, before the release, on the cmod version that waits, in a throwaway branched session: a branch open in a pane is still there after its answer and ends when the pane closes, and a branch nobody opened is gone after its answer.

## Done when

- The tests above pass.
- Both live cases hold.

## Revisions

1. The first design.
