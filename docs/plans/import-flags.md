# `totalrecall import` asks before it imports, and takes flags

Version: 0.11.0.

## Problem

`totalrecall import` lists the past chats it found and imports nothing. The person then runs `totalrecall import go`. `since <day>` and `tools` are bare words too, which other terminal commands take as flags. `totalrecall import --help` fails with `ENOENT`, as every word the command does not know is read as an export file.

The words come from UniiChat's `/import [since <day>] [tools] [go]`. That is a command typed into its chat, where there are no flags. This one runs in a terminal.

Source: the report of the word `go` that the work's thread links, and a run of `totalrecall import --help`.

## The program, `cli/`

It has no Module files, so the work adds four. Three are here whole, and its `UX.md` is under UX changes.

### Capabilities

Each is a thing the program does today and keeps doing:

```diff title="cli/Capabilities.md"
+# Capabilities
+
+- A person or an agent can bring past Claude Code and Codex chats into the history.
+- A person or an agent can bring a Claude.ai or ChatGPT export into the history.
+- A person or an agent can see what an import will bring in before it runs.
+- A person or an agent can leave out chats from before a day.
+- A person or an agent can bring in what Claude's tools did, beside what was said.
```

### Precedent

```diff title="cli/Precedent.md"
+# Precedent
+
+The program copies UniiChat, as the mod's [Precedent](../src/Precedent.md) says.
+
+- Deviation: the command line copies apt's `install`: it lists what will change, asks `[Y/n]`,
+  and takes `--yes` <- UniiChat's import is typed into its chat, and this one runs in a terminal.
+- Deviation: with nobody to answer, it lists and ends with 0, where apt ends with 1 <- an agent
+  has no terminal, and the list is what it asked for.
```

cmod's own commands already read flags with Node's `parseArgs`, `publish --dry-run` among them, so this one does too. A search of cmod, oneclaude, and rulebook found no command that asks before it acts, so the question follows apt.

### API changes

```diff title="cli/Module.md"
+# The totalrecall program
+
+The program keeps the chat every recall session shares, and brings past chats into it.
+
+## Public API
+
+- `totalrecall import [--since <day>] [--tools] [--yes] [<export>…]`: brings past chats in.
+- `totalrecall import --help`: prints the flags.
+- `totalrecall serve`: keeps the chat, for cmod to run.
+- `totalrecall/Filter`: writes each recall turn's request, for oneclaude.
```

`import` takes `since <day>`, `tools`, and `go` as bare words today. Those go.

### Depends on

- [cmod](https://github.com/heyJordanParker/cmod): the sessions an import reads, and the link to the computer that holds the chat
- [The mod](../../src/Module.md): the types both share

## Overlaps

none. The mod's Capabilities are what a session does with the history. The program's are what is run in a terminal.

## UX changes

```diff title="A terminal"
-$ totalrecall import since 2026-06-01 tools
+$ totalrecall import --since 2026-06-01 --tools
 Claude Code: 212 sessions, 18,204 new messages
 About 2,300 summaries for the compactor, 64 at once. Turns never wait on them.
-Run the same command with go to import them.
-$ totalrecall import since 2026-06-01 tools go
+Do you want to import them? [Y/n] y
 Imported 18,204 messages. Their summaries run in the background.
```

```diff title="cli/UX.md"
+# A terminal
+
+## Run `totalrecall import`
+Sees: how many sessions and messages it found in each app, how many summaries they take, then `Do you want to import them? [Y/n]`
+Goes to: the import on Enter or `y`, or nothing imported on `n`
+
+## Run it from an agent's shell
+Sees: the same list, then `Nothing imported yet. Add --yes to import them.`
+
+## Add `--yes`
+Sees: the same list, then the import, with no question
+
+## Add `--since <day>`, `--tools`, or an export file
+Sees: the list with only chats from that day on, with what Claude's tools did, or with the export's chats
+
+## Run `totalrecall import --help`
+Sees: every flag, with what it does
```

An agent has no terminal, so it is never asked:

```diff title="An agent's shell"
-$ totalrecall import since 2026-06-01
+$ totalrecall import --since 2026-06-01
 Claude Code: 212 sessions, 18,204 new messages
-Run the same command with go to import them.
+Nothing imported yet. Add --yes to import them.
```

Both end with 0, as today.

A word that is no flag and no file, `go` included, answers `There is no file named go.` and the usage.

## Architecture

- `cli/src/import.ts`: `importOptions(args)` reads the flags with Node's `parseArgs`. `runImport` takes the options and an `ask`, and calls it where it now looks for `go`.
- `cli/src/main.ts`: answers `--help` before it connects to cmod, so it works while cmod is down. It passes an `ask` that reads the terminal.
- `cli/Module.md`, `cli/Capabilities.md`, `cli/UX.md`, `cli/Precedent.md`: added, and imported in `cli/CLAUDE.md`, whose line on the import takes the flags.

What is read, sent, and stored does not change, so a computer on 0.11.0 imports into a chat held on 0.10.0.

## Verification

- `cli/tests/import.test.ts`: the answer `n` sends nothing to the chat. Enter sends every session. `--yes` sends them and never asks. No terminal and no `--yes` sends nothing, prints the line that names `--yes`, and ends with 0.
- The same file: `--since` and `--tools` pick what the words picked, and `go` answers that no such file exists.
- `totalrecall import --help` prints the flags with cmod stopped.
- `totalrecall import --since <today> --yes` on a computer with new sessions, and `zoom` in a recall session finds one of them.

## Done when

- `totalrecall import` lists what it found and asks before it imports.
- `totalrecall import --yes` imports with no question.
- `totalrecall import --help` prints every flag.
