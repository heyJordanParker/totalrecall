# The prompt

## Run `/totalrecall`
Sees: recall turned on, or off when it was on, then a reply, such as `Total recall is on. This session's history is project/reviewer/~/shop, branched.` or `Total recall is off in this session.` When the change takes longer than 1 s, a reply that says what recall is set to, that it applies as soon as oneclaude has it, and why the last try failed
Goes to: stays

## Run `/totalrecall global`, `user`, `project`, `local`, or `off`
Sees: the same reply, with recall on in the history named, or off
Goes to: stays

## Run `/totalrecall linear` or `branched`
Sees: the same reply, which ends in `, branched` while the session answers in branches
Goes to: stays

## Run `/totalrecall` with a word it does not know
Sees: a reply that names the words it takes and the one it got, with nothing changed
Goes to: stays

## Turn recall on in a session that already said something
Sees: the session go on as before, then answer from the whole history once its earlier messages are summarized
Goes to: stays

## Run `/clear` with recall on
Sees: an empty session with the recall its agent's file sets. A session whose recall was set with `/totalrecall` needs it once more, and then reads the same history
Goes to: the new session

## Work past a full context
Sees: the session compact after a turn, then go on from its history
Goes to: stays

# An agent file

## Set the agent's recall
Sees: the top-level front matter key `recall`: `global`, `user`, `project`, `local`, or `off`
Goes to: every session of that agent, which has that recall unless the session was set to another

## Set how the agent answers
Sees: the key `history`: `linear`, where one session answers everything in order, or `branched`, where each conversation gets a branch
Goes to: every session of that agent

## Share a history between agents
Sees: the key `team`, with the same name in each agent's file
Goes to: every session of those agents, which read one history that names who said each message

# A shell

## Set a session's recall from outside it
Sees: `cmod sessions update <session> --metadata totalrecall='{"memory":"project","history":"branched"}'`, which also takes `team`, and `agent` for the agent whose history the session uses
Goes to: that session, where the change applies at once

## Run `cmod log totalrecall`
Sees: each recall change that failed and why, each branch that did not start, and each time the chat did not answer, with the computer it is on
Goes to: stays

## Read the program's log on the computer that holds the chat
Sees: each hour's count of turns and summaries with the share of their input the cache held, each turn that missed the cache with what changed, and each summary the model refused
Goes to: stays

# A branched session

## Send it a message as another agent
Sees: the answer come from a branch, under the agent's own name, while the session goes on
Goes to: the branch that already talks with that agent, or a new one

## Post in a Board thread it follows
Sees: the answer in the thread, from the one branch that answers that channel
Goes to: that channel's branch

## Find a branch in the list of sessions
Sees: a session under the agent's session, titled with the first line of the message it answers
Goes to: the branch

## Open a branch
Sees: the branch stay open after its answer. One nobody opened closes 10 minutes after its last turn
Goes to: the branch

# Claude's turn

## Read the history
Sees: before the new message, the whole history as one line per message or group of messages, the newest ones finest, each with its number and who said it, then the computer and folder, and the agent's name when several agents share the history
Goes to: stays

## Call `zoom` with a line
Sees: the two lines it was made from, or one message whole with its pictures and PDFs, in pages when it is long
Goes to: stays

## Call `zoom` with the name of a subagent or an open branch
Sees: the subagent's whole conversation, or what the branch did so far
Goes to: stays

## Call `date` with a message's number
Sees: the day and time it was sent, with the time zone
Goes to: stays

## Read about a branch that opens during the turn
Sees: a line with the branch's name, when it opened, and the `zoom` call that reads it. Once it ends, its messages stand in the history under a line with its name and times
Goes to: stays

## Write in a Board thread another branch holds
Sees: a refusal with the command that hands that branch the words, or, when that branch no longer works on it, one that says to read the thread first
Goes to: the thread, which is its own once it read it

## Read the Board inbox
Sees: the threads this branch holds, and in the main session also those nobody holds
Goes to: stays
