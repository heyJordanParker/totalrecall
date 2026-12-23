# Precedent

The mod copies UniiChat: https://github.com/VictorTaelin/uniichat.

- Deviation: Claude Code runs the turns, so the mod only turns the filter on and hands Claude `zoom` and `date` <- a person keeps Claude Code's tools and sessions.
- Deviation: one loop compares the recall a session should have with the filter oneclaude saved, and acts until they match, as a Kubernetes controller does <- cmod and oneclaude can stall.
- Deviation: a session can be branched, and each conversation is one Durable Object: its name leads to one
  instance, which gets every event of it in order, and wakes for the next one. Once that instance has ended,
  a branch that has words for the thread is the next one, and it reads the thread before it writes
  <- a session answers several conversations at once.
- Deviation: a history can belong to one agent, project, or computer <- agents keep their own memory.
