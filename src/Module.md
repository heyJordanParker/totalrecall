# The totalrecall mod

The mod is the part of totalrecall that runs in each Claude Code session: it turns recall on, gives Claude the tools that read the history, and routes a branched session's mail.

## Public API

- `/totalrecall`: turns recall on or off in a session, and sets where its history lives.
- An agent file's recall settings: the recall that agent's sessions start with.
- `totalrecall/Recall`: whether a session has recall, its scope, and whether it is branched, for other mods.
- `src/protocol.ts`: the types the mod and the `totalrecall` program share.

## Depends on

- [cmod](https://github.com/heyJordanParker/cmod): the mod runtime, sessions, mail, the Board, and agent settings, all from `@cmodjs/core`.
- [oneclaude](https://github.com/heyJordanParker/oneclaude): the proxy that sends each request of a recall session through the program's filter.
- `cli/`, the `totalrecall` program: the chat, its views, its summaries, when a session compacts, and who holds each Board thread and conversation.
