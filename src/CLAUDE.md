@Module.md
@Capabilities.md
@UX.md
@Precedent.md

# Facts

- A session's `memory` (`global`, `user`, `project`, `local`, or `off`), `team`, and `history` (`linear` or `branched`) come from its metadata's `totalrecall` entry, which `/totalrecall` writes, over its agent file's `recall`, `team`, and `history`, which `package.json` declares and `agents.get()` answers as `settings`. The file's key is `recall` because Claude Code reads a top-level `memory` there as its own agent memory. The entry's `agent` names who the session speaks as and whose agent file it reads. No `memory` means no recall. `/totalrecall` writes the entry, and a branch's start gives the new session its own. It holds nothing else. `sessions.current.agentType` fills at SessionStart.
- The recall a session has lives only in oneclaude's `oneclaude/Filters`: `saved` is the filter it keeps and brings to the pool, which `zoom`, `date`, and compaction follow, and `taken` is the one the pool last took, which the footer shows. `reconcile` in `src/mod.tsx` alone calls `addFilter`, and rests between tries until `saved` matches the recall the session should have.
- Other mods read a session's recall only through `totalrecall/Recall`'s `state()` and `Change` (`protocol.ts`).
- `beforeMail` in `src/mod.tsx` decides which of a branched session's mail stays, joins its running turn as a Note, or goes to a branch. The session's `conversations` state names the branch of each conversation: a Board event's thread, or the agent that sent other mail. `beforeMail` reads and writes it with no await between, so one conversation never gets two branches.
- Mail to a new branch is answered with an id the mod picks before that branch starts, and waits for it at cmod, so a slow start holds no other mail. A branch is a fork of a session of its own agent (cmod's `forkedFrom` and `agent`). It ends after a turn with no background work or mail on its way, or 10 minutes after start with none.
- With recall on, Claude Code counts its context from the rewritten request's usage, so it never compacts on its own. The mod runs `/compact` once the session's own messages pass 80% of its window. Its `beforeContextEnd` answers every compaction of a recall session with the program's `view` as `{ summary }`, so no model runs and the next context starts from the chat's view. While the program doesn't answer, it leaves the compaction to Claude Code, whose request the filter logs before passing it, and the filter opens the next context from the chat's view.
- `src/holder.ts` finds the one copy of the program that holds the chat among cmod's `devices()`. While that copy does not answer, no other starts a chat: turns pass with the session's own context, and zoom and date say the chat on that computer does not answer.
- Every session's mod pulls the program's folds (`/fold`), asks each of `model.complete` as `haiku`, and posts the answer with its usage (`/line`) until it reaches the program.
