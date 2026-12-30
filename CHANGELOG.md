# Changelog

What changed in each version of totalrecall, for the people who use it. cmod publish releases the section for the version, and the Updated toast and Settings show it.

## [0.12.43]

### Removed
- A long turn with recall is no longer refreshed while it runs, which 0.12.42 did each time a turn had grown by 130,000 tokens. Claude reads the chat's newest summary where a turn begins, and then every step of that turn whole, as in UniiChat, whose design recall copies.

## [0.12.42]

### Fixed
- A long session with recall compacts at the end of the turn that filled it, also when the next message comes right after the answer. totalrecall worked out the session's size only after the turn, so a message that came within seconds went first, and a session Claude Code had compacted in the middle of a turn was counted too small. The `totalrecall` program now reads the size from each request while the turn runs.
- A turn reads the chat's view also when the answer before it was lost, as when the program restarts while Claude writes it. That turn read the session's whole conversation, up to 656,776 tokens with almost none of them in the cache, so its answer came late.
- A summary Claude Code writes itself is never logged as your words. When the conversation held an Artifact with other people's text, Claude Code puts a note before its summary, and the chat took both for a message of yours.
- `zoom` gives an agent an earlier message also when Claude writes the message's number as text. It answered "No agent is named 214.", and the agent went on without the message.

### Changed
- A long turn with recall is refreshed while it runs. Each step added to what Claude reads, up to about 567,000 tokens, so steps came later and later. Now, each time a turn has grown by 130,000 tokens, Claude goes on from the chat's newest summary, your message, and its newest steps. `zoom` still reads every earlier step whole.
- A session with recall compacts once its conversation passes 1,000,000 characters, pictures included. It was 80% of the model's window, about 3,200,000 characters. Claude Code uploads that conversation at every step, so each step of a long session starts sooner.

## [0.12.41]

### Fixed
- An agent with branches posts on the Board at its first try while your computer is busy. totalrecall asked the session that posts whether another branch holds the thread. That session waited for a processor, and after 10 seconds the Board refused the post. The `totalrecall` program decides it now, and no session takes part. It needs cmod 38.0.0 or later.

## [0.12.40]

### Changed
- An agent with branches asks cmod less while they work. To never send a message to a branch that stands at a question, it read a branch again after each of its tool calls, up to 49 times a minute. cmod now sends the new status along, so those reads are gone.

## [0.12.39]

### Fixed
- A long session with recall compacts at 80% of its window also while your computer is busy. At the end of each turn it read its whole conversation again to learn its size, and one read that took over 30 seconds meant no compaction, so each step started later and later. Now it reads only what is new, and the Log says when a read failed.
- The program's log names a fold of the chat's view as the reason a turn read less from the cache. For a turn that read a little less than its unchanged start, it said only that nothing before the view changed.

## [0.12.38]

### Changed
- totalrecall needs cmod 36.0.0 or later. The next major version of cmod refuses to start a session for a mod that doesn't say who asks, so an agent would get no branch for a post. totalrecall now says it, and its branches start on both.

## [0.12.37]

### Fixed
- A long session with recall no longer pays for its whole conversation a second time. Before the context is full, Claude Code writes a summary in the background, and that request held the whole conversation, which the cache did not have. It now holds the chat's view and the running turn, which the cache has. Claude Code still has a summary when totalrecall does not answer at a compaction.
- What you write is in the chat once. When Claude Code wrote that summary while your message was being answered, the chat held the message twice.

## [0.12.36]

### Fixed
- A session with recall and no branches reads its chat from the cache when a file was added or git's status changed since its last compaction. Its next turn wrote the whole view of the chat again. Now the text before the chat stays as it was, and Claude reads the new status after it, with a line that names the old one.

## [0.12.35]

### Fixed
- An agent with recall reads which tools it can load in every turn again. The list was missing once Claude Code had written the summary of a compaction itself, in a session that had loaded a tool before. Claude Code opens the list in other words then, and totalrecall took it for no list.

## [0.12.34]

### Fixed
- An agent with branches no longer answers one Board thread twice when its main session is too slow. A post of a main session that did not answer within 10 seconds went into the thread, also when a branch worked there. Now it is refused, and the agent posts again. A slow branch's post is refused the same way, and so is one of a session that is still starting. A session with no branches still posts when it is slow.

## [0.12.33]

### Fixed
- An agent with branches posts in a Board thread its other branch wrote in earlier but doesn't work on now. The post was refused for as long as that branch worked on anything. Now the agent reads the thread once and posts. A branch keeps the thread its turn is about.

## [0.12.32]

### Fixed
- An agent no longer reads text as your words that you never wrote. When a session compacted before its turn was saved, the chat got its own view and that turn's steps a second time, as a message from you. A turn that goes on after a compaction still reads its steps so far whole.

## [0.12.31]

### Fixed
- An agent with branches answers a post in a long conversation sooner. A branch never compacted, so its conversation kept growing, and each step of an answer waited up to 5 seconds for the upload. Now a branch compacts past 80% of its window, as every other session with recall does.

## [0.12.30]

### Changed
- A session you reopen starts sooner. totalrecall no longer redraws its whole conversation each time it starts.

## [0.12.29]

### Fixed
- A long session with recall no longer keeps growing when its compaction was lost. It asked for one compaction in each context and never again, so every step uploaded the whole conversation and waited 4 to 12 seconds. Now it asks again at the first turn that ends 11 minutes later.

## [0.12.28]

### Changed
- An agent with branches answers the next message of a conversation sooner. A branch stays open for 10 minutes after its last turn, and a message in that time starts there at once. Before, the branch closed with its answer, and the next message waited about a minute for it to open again. An open branch takes 220 to 460 MB of memory in that time.
- An agent's other sessions can still post in a thread such an idle branch answered. As after the branch closed, the session reads the thread first, and then has it.

## [0.12.27]

### Fixed
- An agent whose tools change no longer writes its whole prompt again, about 143,000 tokens. That happened when it loaded a tool, and when two of its sessions held different tools. Now each turn sends the same list of tools, and what differs in its session follows the chat. The list takes the change in once sending it has cost as much as writing the prompt again, or an hour after the agent's last turn.

## [0.12.26]

### Fixed
- An agent whose branches wrote more than 80 lines since its last turn no longer writes the whole chat again, about 70,000 tokens. Its next turn reads the chat from the cache after up to 159 new lines.
- The program's log has a line for each turn that wrote the chat again, with its tokens and the cause: the chat folded, a line changed, the last turn's place in the cache was too far back, or nothing in the turn changed.

## [0.12.25]

### Fixed
- An agent posts in a Board thread also while the branch that worked there stands at a question on its screen, such as Claude Code's question about a model. That branch kept its threads, so every other session of the agent was refused there until a person answered. Now the next one reads the thread and has it, as with a branch that ended.
- A new message reaches a session that can answer it while a branch stands at a question. The message waited at that branch, and now goes to a new one. When the main session stands at a question, a post in a thread it works on goes to the branch of that thread's channel.

## [0.12.24]

### Fixed
- An agent that runs branches reads a Board thread also on a full computer. Each read waited for the session that made it, and was refused when that one took longer than 10 seconds. Now a read asks its session only where the Board refused that session's write before, as that read takes the thread over.

## [0.12.23]

### Fixed
- An agent with an older session, or with one on another model, no longer writes its whole prompt again, about 150,000 tokens. The text before the chat moves to another version only once that version would have saved as much as the move costs, and each model has its own. Every session still has its own rules, lists, and system prompt in each turn.

## [0.12.22]

### Fixed
- An agent that changes its folder in the middle of a turn no longer writes the whole turn again, up to 160,000 tokens. The turn keeps the folder it began in at its start, Claude Code tells the agent the new one, and the next turn starts with it.
- A session asks cmod once for the address of the computer that holds the chat, where it asked before every request, about 260 times a minute with 31 sessions open.

## [0.12.21]

### Fixed
- An edited rule, Skill, or agent file no longer makes each agent write its whole prompt again, about 110,000 tokens. Each turn still has the newest version: what changed follows the chat, and moves to the front once sending it has cost as much as writing the prompt again. A restart of the program no longer moves it either.

## [0.12.20]

### Fixed
- An agent that runs branches reads the chat from the prompt cache also when its sessions started with different versions of its agent file. Each switch between two of them wrote the whole prompt again, about 125,000 tokens. The sessions now share one system prompt, and a session with another one reads its own after the chat.

## [0.12.19]

### Fixed
- The first turn after a `/compact` in a session without branches reads your instruction files and the lists of tools and Skills from the prompt cache. It wrote about 50,000 tokens again each time, though they had not changed.

## [0.12.18]

### Fixed
- A session without branches keeps the start of its prompt through a `/compact`, so the next turns read it from the cache. The message that started the turn stood before your instruction files, and the lists of tools and Skills came one turn late, so the whole prompt was written again, twice.
- The program's log says why a turn missed the prompt cache also for the first turn after a restart, and how long ago the last one was.

## [0.12.17]

### Fixed
- An agent that runs branches reads its inbox and posts on the Board at the first try, also on a full computer. Each of its Board calls waited for its main session, and was refused when that one took longer than 10 seconds. Now each session decides its own. This needs cmod 33.21.0.

## [0.12.16]

### Fixed
- A branch you have open no longer closes under you. A branch ended itself seconds after its answer, also while you read it or typed in it. Now it stays while a pane shows it or it holds text you have not sent, and it ends once you close its last pane. A branch nobody opened still ends after its answer. This needs cmod 33.20.1.

## [0.12.15]

### Fixed
- A tool an agent loaded stays in its list of tools, also after a `/compact` and in each of its branches. The list changed each time, and the next turn wrote its whole prompt again, about 120,000 tokens.
- A turn you stop with Esc never starts a compaction, also in a session past 80% of its context. The next answered turn compacts it.
- A message to an agent that runs branches reaches its running turn sooner. total recall asked cmod up to twice whether the agent was in a turn, which could take seconds on a busy computer. It now knows that from the session's own turn events.
- A long session with recall compacts in any harness, not only in Claude Code. total recall typed Claude Code's `/compact`, and now asks cmod to compact the session.
- `totalrecall import` records each session under the harness that ran it, such as `opencode`. It recorded every session cmod lists as one of Claude Code's. A session you imported before is not imported again.

## [0.12.14]

### Added
- The program's log says why a turn missed the prompt cache. It names the first part of the request that changed since the agent's last turn, such as a tool that was loaded or an instruction file. It keeps hashes of that turn, and at most 60 characters of the part that changed.

### Fixed
- A restart of total recall no longer makes a session at work send its whole conversation to the cache again. The turn's next step got another view of the chat than its first one, and the agent read its own turn twice. Now a turn keeps the view it started with through a restart. A turn that runs while you update to this version is the last one it happens to.
- An agent that runs branches gets the answer of each task it started. The answer came as a note, which waited until something else started a turn in the agent's main session, and its new prompts all go to branches. Now the answer starts a turn, as in every other agent.

## [0.12.13]

### Fixed
- A session no longer looks frozen when total recall's program does not answer. Each step of a turn could wait 120 seconds for it. Now a step waits at most 30, which still covers a restart of the program, and then goes on without the chat. Open sessions take the new limit when they load this version.

## [0.12.12]

### Fixed
- The session that writes the summaries loads your computer less. It sent each finished line in a request of its own, up to about 700 a minute at two messages a second, and every other session waited in line behind them. It now makes at most 240, each with every line finished since the last, and a line is in the chat as soon as before.

### Changed
- An agent that runs branches answers all Board threads of a project in one branch. Each thread had a branch of its own, so one project ran many sessions at once. A post now goes to the branch of its channel, at work or asleep, and never to the branch of another project.

## [0.12.11]

### Fixed
- An agent with recall keeps the lists of its Skills, agents, and tools. After a compaction Claude Code sends them once, after Claude's first reply, and every later turn dropped them, so the agent guessed which Skills exist, or skipped them. Now every turn holds each list, with every change since. The branches of one agent share them, so they stay in the prompt cache.
- A message that reaches an agent while it works is in the chat. Claude read it in the running turn, and no later turn and no other branch did. Messages from cmod and from another session's SendMessage now log once each, under their sender's name. A running session's missed messages are logged at its next request, under a note that says they came earlier.

## [0.12.10]

### Fixed
- The branches of one agent pay for the same view of the chat once. Each branch sent its own git status, hooks' text, and mods' notes before the view, so the prompt cache could not give it the view another branch had already sent. Now the instruction files the branches share come first, and what belongs to one branch follows the view. Every branch still reads everything it was told. A session without branches is as before.

## [0.12.9]

### Fixed
- A rule you change stays changed. A running session with recall followed the new text for one turn, then went back to the text from its start, with nothing that showed it. Now every later turn holds each instruction file that changed, each file that is gone, and each rule a mod sent, until the session compacts.

## [0.12.8]

### Fixed
- A turn with recall reads more of the chat from the prompt cache, where a token costs a tenth of a new one. The cache mark sat after messages that still waited for their summary, so each summary that arrived made the next turn pay for the view again. The mark now sits after the last summarized line. In a replay of two agents with many branches, the share of the view read from the cache rose from 36% to 46% and from 19% to 23%.

## [0.12.7]

### Fixed
- A branch that has ended is no longer started again only to post words another branch finished. A branch with something to say in its thread now reads that thread, takes it over, and writes there itself. In one busy evening, up to 8% of all branch runs did little but carry such words. A branch still at work keeps its thread.

## [0.12.6]

### Fixed
- A session starts lighter. totalrecall read the saved values of every past session at each start, about 5 seconds of processor time with 800 of them. Each session's values now live in its own file, and a start reads only that one.

## [0.12.5]

### Fixed
- A turn with recall starts at once. It waited until every message in the chat had its summary, also the ones other agents and branches had just written, for up to two minutes. Now a message with no summary yet shows its first 512 bytes, marked `(not summarized yet: zoom it)`, and the next turn shows its summary.
- Claude's view of the chat stays within 128,000 bytes, also while thousands of messages wait for their summaries. The oldest of them share lines that Claude opens with `zoom`.

## [0.12.4]

### Fixed
- A web search no longer enters the chat as your words, and no longer makes the session log its turn again. Each search also sent the whole chat with it, about 145,000 tokens in a full one, and now sends only its query.
- A branch no longer logs its session's conversation again when it starts. Some branches did, and waited up to two minutes for new summaries of it before Claude's first word.

### Removed
- totalrecall no longer works in a session that has been open since before version 0.9.3. Reload its plugins with `/reload-plugins`, or restart it.

## [0.12.3]

### Fixed
- A branch, or a session you resume, no longer logs old messages again when Claude Code rebuilds its conversation with a parallel tool call missing, or from before a compaction. Each repeat needed a summary, so every later turn waited longer.

## [0.12.2]

### Fixed
- A session keeps its recall when cmod or oneclaude stalls or is force quit. It comes back by itself, also in sessions you don't type in. Before, it could stay off until you ran `/totalrecall` again.
- The footer shows the recall the session really has, also right after a restart.
- Claude can open its history with `zoom` and `date` while oneclaude does not answer. Before, both failed after a reload until it did, so an agent lost its whole memory.
- `/totalrecall` answers after 1 second when oneclaude stalls, and says that your choice is saved. Typed while the footer is still empty, it no longer turns off a recall you set.

It needs oneclaude 0.15.1.

## [0.12.1]

### Fixed
- A session that ends or reloads while it writes summaries loses none of them. Another session writes them. Before, the chat kept the first 512 bytes of each message in its summary's place.

## [0.12.0]

### Changed
- An agent that runs branches is one agent on the Board. Each branch's inbox lists only the threads it works on, and a post, a label, a claim, or a block in a thread another branch works on is refused, with the command that hands that branch the words. Before, a branch opened the whole inbox, and several could give a verdict on one plan. It needs cmod 33.8.

## [0.11.3]

### Fixed
- A turn is no longer logged twice when Claude Code's recap, or a message you rewound past, had given up waiting for its summaries. Each message is now logged as it arrives, before the wait.
- While a turn waits for summaries, the rest of it reads every earlier message, with the missing ones marked as not summarized yet. It read the chat as it was one turn before.

## [0.11.2]

### Fixed
- An agent that runs branches answers each Board thread in one branch. Every post in a thread, by you or by an agent, reaches the branch that works on it. Before, each post you wrote started another branch, and several answered the same thread.
- The chat holds each message once. A turn that waited two minutes for its summaries logged its messages again once they came, so every later turn waited longer. On one day a quarter of a busy chat was repeats.
- A turn stays whole when Claude loads a Skill in it. The Skill's text opened a new turn, which cut what Claude did before it to summary lines.

## [0.11.1]

### Fixed
- An agent with recall no longer waits two minutes before Claude's first word in a long chat. Its summaries stopped being written once many waited together, as they went out in one answer larger than cmod carries.

## [0.11.0]

### Changed
- `totalrecall import` lists what it found and asks before it imports. The word `go` is gone, and `since` and `tools` are flags: `totalrecall import --since 2026-06-01 --tools`. Add `--yes` to import without the question, as a script or an agent does.

### Fixed
- `totalrecall import --help` prints how to use it. It failed, as it looked for a file with that name.

## [0.10.0]

### Changed
- An agent file sets its recall in top-level keys: `recall: project`, `history: branched`, and `team: <name>`. Move `memory` from `metadata:` then `totalrecall:` to `recall`, and `history` and `team` to the top level. total recall no longer reads the old place. It needs cmod 33.1.

### Fixed
- An agent that cmod starts or resumes has the recall its file sets. Since cmod 32, only an agent you started by hand had it.

## [0.9.3]

### Fixed
- Sessions with recall answer sooner while many of them work at once. Every summary that waits now goes out together, up to 64 at a time. They went out one by one, and a turn could wait more than a minute for the ones before it.

## [0.9.2]

### Fixed
- Mail to a branched session no longer waits while a branch for another conversation starts. A branch that started slowly held every later message for up to 16 minutes, and some messages were answered twice.
- Sessions with recall answer again within seconds after the connection to the chat's computer drops. Each drop, however short, stopped the summaries for 30 seconds, and every turn waits for them.

## [0.9.1]

### Fixed
- `totalrecall import` no longer stops when one session cannot be read, such as one you deleted. It names each session it left out, imports the rest, and tries the left-out ones again next time.

## [0.9.0]

### Changed
- total recall reaches its chat only through cmod, so it opens no address on your network and works wherever cmod links your computers. `totalrecall import` works as before. It needs oneclaude 0.14.0.
- While the computer that holds the chat is off, zoom and date say so by its name, and no other computer starts a second chat.

### Fixed
- A reply that reaches total recall after Claude's next request is kept once, not twice.

## [0.8.11]

### Fixed
- A recall turn no longer stands still for up to 2 minutes when a summary gets lost on its way between a session and total recall's program. The summary goes again within seconds instead of 10 minutes later.

## [0.8.10]

### Fixed
- A branched session's turn no longer fails with "This model does not support assistant message prefill" when a branch opens while it runs.

## [0.8.9]

### Changed
- total recall's log on the computer that holds the chat reports each hour how many recall turns and summaries ran, and how much of their input the cache held.

## [0.8.8]

### Changed
- Summaries now come from the model through Claude Code's own login, asked by one open session with total recall installed at a time, so total recall's program no longer reaches the model itself. They still see a message's images and still read the chat from the cache.

## [0.8.7]

### Fixed
- A recall session could not compact while total recall's program was out of reach, such as when another machine holds the chat and the link to it is down, so the session stopped at its context limit. Claude Code now compacts it itself, and the chat, which logged every turn already, opens the next context with its view.

## [0.8.6]

### Fixed
- A branch that came back as a new process, after a plugin reload or a wake, lost track of which session it works for, so it stayed up after its turn and missed that session's cache. totalrecall now runs on the current cmod core, which reads that from cmod.

## [0.8.5]

### Changed
- The summarizer's prompt and totalrecall's own notes name no particular person, agent, machine or project, only the ones in this repository.

## [0.8.4]

### Fixed
- A branch could stay up long after its turn: totalrecall looked again only once a look finished, so one cmod call that never answered stopped every later look, and a branch could sit idle for 43 minutes. Each look now sets the next before it asks cmod anything.

## [0.8.3]

### Fixed
- Every session without recall asked oneclaude to remove totalrecall's filter each time it started, and since 0.8.0 asked again until that worked, so a slow oneclaude got these calls from every such session over and over. A session whose recall was already off now asks oneclaude for nothing.

## [0.8.2]

### Fixed
- A reply to a branched session asked cmod twice for the mail it answers, and each ask took up to 3 seconds on a busy computer. It now asks once.

## [0.8.1]

### Fixed
- A mail for a conversation whose branch slept could fork a second branch when cmod was slow to wake the first, and 0.8.0 then deleted the first one. A prompt now goes straight to its conversation's branch, which cmod wakes as it delivers, so a conversation keeps one branch and no branch is deleted for being slow to wake.
- A branch's routing asks cmod about the session itself once, shared with the sender lookups, so mail waits on one fewer cmod call.

## [0.8.0]

### Fixed
- A session could lose its recall settings: whenever totalrecall wrote its own status, it rewrote the whole entry from the session's copy, and right after a reload that copy can read empty. `/totalrecall` is now the only writer of the entry, and it writes over the copy cmod stores, so a reload never erases what the person set.
- A session whose recall came from its entry no longer turns recall off when the entry reads empty for a moment. Recall stays until the entry says otherwise.
- A recall change that failed when a session started, as when cmod or oneclaude ran past a deadline, was never tried again, so a new branch could run its turns without recall and the chat never logged them. A failed change is now tried again after 1, 2, 4, 8, 16, then every 30 seconds until it lands.
- Ended branches piled up as sessions: a branch that no longer opens is replaced, and deleted once the chat has logged it, and a branch whose mail went elsewhere is deleted at once.

### Changed
- totalrecall's entry in a session's metadata holds only the person's settings: `memory`, `history`, `team` and `agent`. Its `status`, `copyOf` and `conversation` are gone. Other mods read a session's recall through `totalrecall/Recall`, and a branch knows itself from cmod's record, as a fork of a session of its own agent.
- totalrecall draws no badge of its own. cmod-claude-code draws the recall badge.

## [0.7.56]

### Fixed
- The recall badge could stay empty after a session's plugins reloaded, though recall still ran: when the first recall change after the reload failed, as when cmod or oneclaude ran past a deadline, totalrecall left the badge's state empty until a later change succeeded. The badge now shows the recall the session still runs, with whether it is branched.

## [0.7.55]

### Fixed
- A session could turn its recall off when its plugins reloaded: for a moment cmod handed totalrecall an empty entry for the session, and totalrecall read that as no recall. A branched session then got its mail in its main session instead of its branches. A session whose recall is on now keeps it, and keeps its entry, when its entry reads empty, and the Log names the empty read.

## [0.7.54]

### Fixed
- Mail reached a branched session seconds late, and each mail queued behind the one before: totalrecall asked cmod about the sender and its parents again for every mail, and each answer took 0.3 to 8 seconds. It now asks about each session once, so later mail from the same sender routes in about 2 ms.
- Mail could wait seconds after any agent file changed, while totalrecall read the agent files again. Mail now routes on the agent's settings it already has until the new ones are read.

## [0.7.53]

### Fixed
- A branch could keep running after its turn when the end of that turn was missed, as when its plugins reloaded at that moment or a cmod call timed out: nothing looked at it again. A branch now looks every 10 minutes for its whole life, and ends once its own turn has closed and no work or mail is on its way.

## [0.7.52]

### Fixed
- A branch that never got a message of its own could run for hours: it waited 10 minutes from its last plugin reload, and plugins reloaded more often than that, or it gave up if it was busy at that moment. The 10 minutes now count from the branch's start, and a branch busy at that moment looks again 10 minutes later.

## [0.7.51]

### Fixed
- Branches stayed running for hours: a branch that took its first message before its own settings loaded treated itself as the main session, started a branch of its own that never ran, and then waited on it forever. A message the main session already routed now runs where it was routed, so a branch never starts another.

## [0.7.50]

### Fixed
- The chat's host filled its memory with cmod calls that never ended when a message came from another session on a computer cmod could not reach: it asked that computer which agent sent the message, waited with no limit, and asked again on every later request. Each cmod call now ends after 10 seconds, the message is then logged under its sender's own name, and lookups of one computer share one call.

## [0.7.49]

### Fixed
- A branch stayed running when its mods reloaded during its turn, which happens whenever a plugin it loads changes: it took the turn for one it was forked with and kept it. A branch now tells its own turns from a forked one by its process's start, which a reload keeps, so it ends after every turn it ran.

## [0.7.48]

### Fixed
- A mail routed to a running branch could still be dropped when the branch's turn ended while the mail was being routed, which can take tens of seconds under load: the branch ended, and cmod found no session to take the mail. A branch is now opened as the mail is handed to it, which brings back one that ended a moment before.

## [0.7.47]

### Fixed
- Branches piled up after 0.7.44: a branch only released its process after its turn, and the release could fail, so branches stayed running, 61 of them at once, and slowed every agent. A branch ends after its turn again, unless a mail is still on its way to it, and a branch that never gets its mail ends when cmod's 10-minute redirect window closes, as before 0.7.44.

## [0.7.46]

### Fixed
- A recall session's compaction ran as Claude Code's own when totalrecall's program did not answer within 10 seconds, so a model summarized the session instead of the chat's view. A compaction now waits for the view as long as a turn does, 2 minutes, and is refused when the program still does not answer.

## [0.7.45]

### Fixed
- Mail a branched session asked for in its running turn, such as a reply to its own mail or a post in a thread it answered, waited as a prompt for that turn to end, and cmod dropped it when the turn ran past 10 minutes. It now joins the running turn as a note, between tool calls. With no turn running it starts one, as before.

## [0.7.44]

### Fixed
- A mail routed to a branch as its turn ended was dropped, because the branch ended itself the moment its turn ended, so cmod found no session to take it and dropped it after 10 minutes. A branch now releases its process instead: cmod keeps it when a mail reaches it first, and starts it again for its next mail. A branch that never gets its mail goes when cmod's idle release takes it, with no timer of its own.

## [0.7.43]

### Changed
- A branched session no longer looks back through its last 200 mails to route mail. It notes each mail it sends as it sends it, so mail from an agent it wrote to in its running turn stays in it however much mail came between, and a reply reaches the branch whose mail it answers.
- A branched session gives a mail as long as cmod allows to find or start its branch, instead of 25 seconds, so a branch that starts slowly under load still gets its mail.

## [0.7.42]

### Fixed
- A branched session finds each agent's branch again after a reload of its mods, from its saved session state. 0.7.41 looked it up in cmod's session list, which shows one row per agent, so after a reload it found the main session itself and could bounce the mail as a loop. A branch that is gone or will not open gets a new fork, and the Log says why.

## [0.7.41]

### Changed
- A branched session gives each agent it hears from one branch. Mail from an agent, from the workers and subagents it started, and Board posts in the threads it owns all reach that agent's branch, so an orchestrator, its children, and its tasks share one conversation instead of waking a new copy each time.
- A branch that finished its turn and ended wakes for its agent's next message, with its earlier work and a warm cache, instead of a fresh fork starting cold. A note that starts no turn leaves a sleeping branch asleep.
- A Board post in a thread the main session replied to in its running turn runs in the main session, as mail from an agent it wrote to already did.

## [0.7.40]

### Added
- A session's `totalrecall` metadata entry holds `status`: the recall the session runs, or `off`. Only totalrecall writes it, and only when it changes, so a hook or another program reads whether recall is on from that one key, with `cmod sessions read state <session> --json`.

## [0.7.39]

### Changed
- While cmod-claude-code runs in a session, it draws the recall badge from `totalrecall/Recall`, and totalrecall draws none of its own, so the row below the prompt shows one recall badge. With cmod-claude-code off, totalrecall's badge shows as before.

## [0.7.38]

### Changed
- totalrecall is built on cmod 21.13.0, so the Log names any of its hooks that holds a session's hooks worker past 200 ms, with how long it held it. A held worker delays every mod's hooks and Escape in that session.

## [0.7.37]

### Changed
- Another mod reads a session's recall from `totalrecall/Recall`: `state()` answers its scope and whether it is branched, or nothing while recall is off, and `Change` tells each change. The interface carries nothing else.
- `zoom`, `date`, and a compaction's view reach the chat's program on the computer that serves it through cmod's forwarded program address, instead of a provider every mod could list and call. totalrecall needs cmod 21.12.0.

## [0.7.36]

### Fixed
- `/totalrecall` turns recall on again in the session `/clear` starts. It failed with "the tool zoom is already added", and recall stayed off though its setting was saved.
- A note to a branched session, such as cmod's bounce of a mail it sent, no longer starts a branch that sits idle for 10 minutes. It goes to the branch already talking to its sender, or waits in the session for its next turn.
- A branch's name no longer ends in a space inside the quotes of its heading and zoom call when its first line is cut at 80 characters.

## [0.7.35]

### Changed
- In a branched session, an agent's reply to a mail the session sent runs in the session itself, as does mail from an agent it wrote to during the turn it is running. Before, each opened a new branch that did not know why the question was asked. Other mail still goes to a branch.
- A branch that opens while the session's turn runs shows in that turn, at the end of its newest message, with the zoom call that reads it. Before, the session saw it only at its next turn.
- A finished branch lands in the session's history under a heading, `Branch "<name>" ran beside the main session, 01:02 to 01:09:`, so the session no longer reads a branch's work as its own.

## [0.7.34]

### Fixed
- A branch that answers a Board post is titled with the post's first line. It was titled with the start of the Board event's raw JSON, which its Board replies and the session list showed.

## [0.7.33]

### Changed
- A branch of a branched session is now that session's agent at work, as cmod 21.9 makes it, instead of its task with an id of its own. The mail it sends comes from its session, so answers return to that session, which hands them to the branch. A branch that already ran before its session restarted still gets the answers to its own mail.

## [0.7.32]

### Fixed
- A branch that never receives its message ends even when its copy of the conversation ends in a turn its parent still had open. That copied turn kept it open before.

## [0.7.31]

### Fixed
- A branch that never receives its message ends instead of running forever. When a branched session's answer to cmod came too late, the message failed but the branch it had started stayed open, idle, as one more Claude Code process. A branch now ends at once when its answer is late, and any branch with no turn 10 minutes after it starts, the longest cmod waits to redirect a message to it, ends too.

## [0.7.30]

### Fixed
- A branched session with a long history opens a branch for an agent's message in seconds. The branch copies only the start of the session's current context, since recall gives it everything after. Before, copying the whole context of a long session took about 40 seconds, so cmod gave up: the message landed in the main session or failed, and the branch started anyway and sat idle.
- Messages an agent sends a branched session in quick succession reach the one branch working on its first message. Before, a message that arrived while that branch was still starting opened a second branch.

## [0.7.29]

### Fixed
- A recall session resumed after totalrecall emptied Claude Code's copy of it, as after a restart, keeps CLAUDE.md and the startup notes on every turn. Before, the first turn after the resume put them after the chat's view, and every later turn left them out.
- The first turn after totalrecall empties Claude Code's copy of a recall session reads the chat's view once. Before, it also carried the view the new context opened with.

## [0.7.28]

### Changed
- On the global history each message names the agent that wrote it, as a team's history already does, and each turn tells the session its own agent name. Every session of one agent is one agent with one memory: a session reads its agent's messages from any of its sessions as its own, and another agent's as that agent's.
- A session's recall entry can name the agent it is, such as `{"memory":"global","agent":"reviewer"}`, for a session that runs another agent file. It then writes under that name and takes that agent's recall settings.
- A message from another session names the sender's agent, never its session title.

### Fixed
- A message another session sends with SendMessage is no longer recorded as the person's words. It logs as that session's message, under its agent's name.

## [0.7.27]

### Fixed
- Recall stays on in an open session while cmod or oneclaude installs. Before, the install could turn recall off until `/totalrecall` turned it on again.

## [0.7.26]

### Fixed
- The recall badge always shows the recall the session really runs. Before, when a change to recall failed, such as while oneclaude was installing, the badge disappeared and the session stopped compacting from the chat, though its turns were still recalled.
- A failed recall change, and a change to recall made by anything other than `/totalrecall`, now shows in the Log with what set it off, so `cmod log totalrecall` says why recall changed.

## [0.7.25]

### Fixed
- An idle session with totalrecall uses less CPU: it checks on the totalrecall program once a minute instead of every 5 seconds, and still hears at once when the program moves.

## [0.7.24]

### Fixed
- An idle recall session no longer reads cmod's program file every 5 seconds. This needs cmod 20.17.16.

## [0.7.23]

### Fixed
- A recall setting changed from outside the session, such as with `cmod sessions update --metadata`, takes effect at once. Before, the filter kept the old setting until totalrecall restarted. This needs cmod 20.17.10.

## [0.7.22]

### Fixed
- Changing effort mid-session in a recall session works. Claude Code states the new effort in a message with no text, and the rewrite dropped the effort from it, so every request failed with "system content must contain at least one block" until a restart. 0.7.21's workaround of leaving that message out is gone, since it also dropped the effort.

## [0.7.21]

### Fixed
- A recall turn no longer fails with "system content must contain at least one block" when Claude Code's request carries an empty message. The rewrite leaves it out, so the session keeps working without a restart.

## [0.7.20]

### Fixed
- A recall session compacts once when it fills, not twice in a row. The turn that delivers the compaction's summary ended before the new context began, so it measured the full context again and asked for a second compaction.

## [0.7.19]

### Fixed
- A session whose recall is set by `/totalrecall`, not by its agent file, keeps recall on when totalrecall restarts. Before, a restart could turn it off until the next `/totalrecall`. This needs cmod 20.17.6.

## [0.7.18]

### Changed
- The recall badge draws as cmod's pill-shaped badge, with rounded ends where the terminal has a Nerd Font. This needs cmod 20.17.0.

## [0.7.17]

### Changed
- The prompt's recall badge shows the memory as a colored chip after a dim `recall`: magenta for global, blue for user, green for project, yellow for local, with a dim `branched` after a branched session's.

## [0.7.16]

### Added
- The prompt shows `recall: <memory>` in every session with recall on, such as `recall: global` or `recall: project, branched`, and nothing once it is off.

## [0.7.15]

### Changed
- A session with totalrecall on redraws the conversation only when something it shows changed, so an idle session uses less CPU. This needs cmod 20.16.0.

## [0.7.14]

### Changed
- An idle session with totalrecall on no longer polls for Skill, file, and agent changes, so it costs almost no CPU. This needs cmod 20.13.0.

## [0.7.13]

### Changed
- A branched session's children start on the same Claude account as their parent, so each child reads the parent's cached chat instead of writing it again. This needs oneclaude 0.13.0 on the pool.

## [0.7.12]

### Fixed
- Each recall turn reads Claude Code's startup notes from the cache again. 0.7.11 moved them after the chat's view, so the first request of every turn wrote about 30,000 tokens to the cache again. They sit before the view again, as they did through 0.7.10.

## [0.7.11]

### Fixed
- A new recall session's first turn reads the chat's view from the cache. Claude Code's startup notes, such as cmod's note of when the session started, differ in every session and sat before the view, so each new session paid to write the whole view again. They now follow the view, beside the `device:` line, and the instruction files stay before it.

### Changed
- totalrecall needs cmod 20.10.0 or later.

## [0.7.10]

### Changed
- totalrecall needs cmod 20.9.3 or later. A forked session, such as a branched session's child, starts with its parent's recall state, so cmod's Log no longer warns that totalrecall starts without the session values of the conversation it was forked from.

## [0.7.9]

### Changed
- Subagents run without recall. Their requests reach Claude unchanged, with Claude Code's own subagent prompt and no view, and totalrecall keeps no log of their steps. A subagent's report still lands in the chat under its name, and `zoom("<name>")` reads that subagent's whole session through cmod.

## [0.7.8]

### Fixed
- A recall turn's view shows every imported line that is summarized, as UniiChat's does. It hid the whole import while the view was over 128 KB, so a large import could vanish from the view.

## [0.7.7]

### Fixed
- A branched session's child now ends after it answers. When the mail's prompt opened before the child's session start was heard, 0.7.5 took the child's own turn for the copied one, and the child stayed running.

## [0.7.6]

### Fixed
- A recall turn waits until every earlier message is summarized, however long that takes, so its view never shows a line as "(not summarized yet: zoom it)". It gave up after 100 seconds before.

## [0.7.5]

### Fixed
- A branched session mailed right after its turn ended now answers the mail. Its forked child could end on the turn it copied from the session, before the mail ran, and the mail came back as "Its session ended before it answered".

## [0.7.4]

### Fixed
- A compaction of a recall session no longer logs the chat's view as your words. Since cmod hands Claude the view as the new context's first prompt, each compaction logged the whole view, about 70 KB, into the chat.

## [0.7.3]

### Fixed
- A branched agent's new child answers as the agent and ends from its first turn, on cmod 20.8.3, which waits for the child's mods to start before it hands the child its mail.

## [0.7.2]

### Fixed
- A branched agent's child answers as the agent and ends after its turn as soon as its mods run, without waiting for its history to be set up.

## [0.7.1]

### Changed
- totalrecall needs cmod 20.7.0 or later, which waits for a session's mods to start before it hands the session mail.

## [0.7.0]

### Changed
- A branched agent is one address to every other agent. Each new agent's mail starts a background child that forks the agent, so its terminal stays free, and a reply reaches the child still working on that thread. A child answers as the agent, logs its turn into the agent's history, and ends once its turn lands with no background work left.
- A child's report reaches its agent as a note, which starts no turn.

### Fixed
- A message another session mails is logged as that session's words, where the chat logged only Claude Code's "The cmod plugin sent a message" line and lost what was asked.

## [0.6.0]

### Changed
- `zoom`, `date`, and a compaction's view reach the chat through cmod, on whichever computer runs the pool, so a session no longer reads the pool's address from Claude Code's settings to find it.

## [0.5.2]

### Fixed
- totalrecall runs on cmod 20.3.0 or later, which keeps the copy of a busy branched session marked as a copy, so the copy ends once its turn lands and never logs the copied conversation again.

## [0.5.1]

### Fixed
- totalrecall runs on cmod 20.2.0 or later, which lets a busy branched session hand new mail to a copy of itself.
- A running session takes up a change to its agent's file, such as a new `memory`, without a restart.

## [0.5.0]

### Added
- Each agent can keep its own recall. An agent file sets it in its frontmatter, as `metadata:` then `totalrecall:` then `memory: project`. `global` is the one chat every session shared until now. `user` is one history per agent, `project` one per agent and project on every computer, and `local` one per agent and folder on one computer. Each agent keeps its own instructions, its agent file's body.
- `team: <name>` in the same place lets several agents share one history inside that scope, such as an architect and an orchestrator. Each message in it names the agent that wrote it.
- `history: branched` lets an agent take a new message while it works. cmod hands the message to a copy of the busy session, which answers it at once and ends once its turn lands. Each turn of a branched session lands in the history as one block when it ends, in the order they finish. Every other turn lists the turns still open, and `zoom("<its first line>")` reads one.
- `/totalrecall global|user|project|local|off` and `/totalrecall linear|branched` set the session's own value, over its agent's.

### Changed
- The `agents` option is gone: an agent file's `memory` replaces it. A session that had recall on keeps it, on the `global` history.
- The import reads Claude Code sessions through cmod. A message another session sent imports as the person's words, as live turns log it, and a background subagent's report is named by its Agent call.
- totalrecall runs on cmod 20.1.0 or later, and bundles cmod's 20.1.0 library. A recall turn that mail from another session starts now compacts the session at 80%, as a typed prompt's turn does.

## [0.4.2]

### Fixed
- A tool Claude loads, such as the inbox's, stays in the cache from one turn to the next. Each turn wrote it to the cache again, about 8,000 tokens a turn for the inbox, which made a recall agent cost more than one without recall.
- A chat whose program restarted shows the summaries it built. After an import, it could show an empty chat until the next message.

## [0.4.1]

### Fixed
- The chat starts after the pool's computer restarts. Its program kept a lock file naming its process, and once a restart gave that number to another process, the program refused to start, so every recall session ran without its memory.

## [0.4.0]

### Changed
- `/recall` is now `/totalrecall`. Claude Code gives a command's name to the plugin that has it first, so pstack's `recall` Skill made it refuse `/recall`.

## [0.3.0]

### Added
- The `agents` option turns recall on by itself in every session that runs one of the agents it lists, as `claude --agent` starts one, so an orchestrator started in the background or on another computer has its memory without `/recall`.

### Changed
- cmod runs the chat's program as a service of each computer, and it serves the chat only on the computer the pool runs on. The service totalrecall installed itself goes away on update.
- totalrecall runs on cmod 8 and names each computer as cmod does.

## [0.2.2]

### Changed
- A recall turn reads one memory, the chat. Claude Code's auto memory stays out of it: its MEMORY.md index leaves your instructions, and its instructions to save memory files leave the system prompt. Sessions without recall keep auto memory as it is.

### Fixed
- Summaries read 95% of their input from the cache, up from 87% during an import, and write a fifth as much to it: each one reads the whole summary view, and its task is never written to the cache.
- A subagent's recall requests keep the five-minute cache Claude Code gives them, instead of an hour's, which costs more to write.

## [0.2.1]

### Fixed
- Summaries start as soon as the program starts or an import lands. They no longer wait for the first recall turn after each restart.

## [0.2.0]

### Added
- `totalrecall import` brings your past Claude Code and Codex sessions into the chat, on each computer you run it on, and Claude.ai and ChatGPT exports too. It lists what it found and how many summaries that takes; add `go` to import. `since <day>` limits it to recent sessions, and `tools` brings tool calls too. Running it again adds only what is new, and a session total recall logged as it ran is left out. Turns never wait on an import's summaries.
- Claude reads an imported AI's replies and tool calls as `ai`, not as its own.
- `zoom` pages through a long message or a subagent's chat.
- A subagent reads a subagent's prompt: do what its task says, not what your last message says.

### Changed
- Summaries run 64 at once for the chat, and 64 more for an import, at high effort.
- A busy or unreachable pool only delays a summary: it is tried again until it goes through.
- The chat keeps an index beside its logs, so the program holds only what a turn reads and starts fast however long the chat grows. A chat from before builds its index at its first start.

### Fixed
- A message the model won't summarize gets its own text, cut to 512 bytes, as its summary, so turns never wait on it.
- A failed tool result is logged as an error.
- A subagent's report says how to open its whole chat.
- A log line a crash cut short is skipped, so the chat still starts.
- A long message is split where a line ends.
- A notice Claude Code adds without a task, such as a fork's, is never logged as your words.
- A summary the model stopped before its end is never kept.
- A session you imported logs only what follows when you turn recall on in it.
- While a large import's summaries catch up, turns read the live chat without it.

## [0.1.1]

### Changed
- A compaction in a session with total recall on costs no tokens. In place of Claude Code's summary, the session's history becomes the chat's view, so a session you turn recall off in still remembers the whole chat.

### Fixed
- A summary that failed is tried again as the next turn starts, so the turn never sits through its wait.
- A long tool output is logged as one message, its head and tail together.
- A restarted chat pays for each summary once.

## [0.1.0]

### Added
- `/recall` turns total recall on or off in a session. Every session it's on in, on every computer that shares your oneclaude pool, shares one chat that never ends.
- Claude reads the whole chat as summary lines, recent ones fine and old ones coarse, and opens any line with `zoom`. `date` gives a message's date and time. Both tools are always loaded, so Claude never searches for them first.
- Turning it on in a session that already has a history brings that history into the chat. The session works as before until that history is summarized.
- A subagent's report joins the chat as one message under the subagent's name, and `zoom` with that name opens the subagent's whole chat.
- Pictures and PDFs stay in the chat. Claude reads a summary of each, and `zoom` opens the picture itself.
- Each turn, and each step Claude took, names the computer and folder it ran in.
- The chat runs in the background on the computer your oneclaude pool runs on. Installing the mod starts it there, and removing the mod stops it.
- A long session with total recall on compacts its own history the usual way, so turning recall off leaves a normal session. If the chat doesn't answer, the session waits to compact, so nothing is lost.
