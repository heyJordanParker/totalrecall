# The totalrecall program

The program keeps the chat every recall session shares, brings past chats into it, has a full session compacted, and decides which session of an agent answers a Board thread or a message.

## Public API

- `totalrecall import [--since <day>] [--tools] [--yes] [<export>…]`: brings past chats in.
- `totalrecall import --help`: prints the flags.
- `totalrecall serve`: keeps the chat, for cmod to run.
- `totalrecall/Filter`: writes each recall turn's request, for oneclaude.
- `totalrecall/Threads`: decides who writes in a thread, and which branch gets a mail.
  - `decide(call)`: the Board's answer, for cmod.
  - `route(mail, newBranch)`: the session that gets it, for the mod.
  - `release(session)`: gives up its names, for the mod.

## Depends on

- [cmod](https://github.com/heyJordanParker/cmod): the sessions an import reads, the link to the computer that holds the chat, every change of a session, its turn and mail, a full session's compaction, and the Board.
- [The mod](../src/Module.md): the types both share.
