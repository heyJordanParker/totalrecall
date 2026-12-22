# The totalrecall program

The program keeps the chat every recall session shares, and brings past chats into it.

## Public API

- `totalrecall import [--since <day>] [--tools] [--yes] [<export>…]`: brings past chats in.
- `totalrecall import --help`: prints the flags.
- `totalrecall serve`: keeps the chat, for cmod to run.
- `totalrecall/Filter`: writes each recall turn's request, for oneclaude.

## Depends on

- [cmod](https://github.com/heyJordanParker/cmod): the sessions an import reads, and the link to the computer that holds the chat.
- [The mod](../src/Module.md): the types both share.
