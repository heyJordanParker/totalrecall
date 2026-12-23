# A script of ours on devbox runs under a memory limit

## Problem

devbox has 7.6 GB for constructor, Dent, and the login every agent calls a model through. At #time:2026-12-23T06:32Z two replays of totalrecall's prompt cache held about 2.6 GB there with no limit. The server ran out of memory and ended ten programs of constructor's Chrome, then the login.

The orchestrator typed those replays by hand over ssh. No command in this repository starts them, so there is no command to put a limit in. What can hold the limit is the check every agent's shell command passes.

## The project's own checks, `.claude/rulebook/`

### Capabilities

None change.

### Precedent

constructor's `rulebook.config.ts`: a project keeps its own rules in one folder, and rulebook runs them on each command an agent sends.

### API changes

```diff
+ rulebook.config.ts                                     <- names the folder of rules
+ .claude/rulebook/require-memory-limit-on-devbox.ts     <- refuses the command
+ .claude/rulebook/tests/require-memory-limit-on-devbox.sh
```

It refuses an ssh command to devbox that runs bun, node, deno, or python without `MemoryMax`, and names the command that has it: `systemd-run --scope -q -p MemoryMax=1G -p MemorySwapMax=0 <command>`.

### Depends on

rulebook, which every agent session already runs.

## Overlaps

None.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes, a project's own rulebook rules, as constructor and Dent have them.
2. **Does each Module's Precedent still hold?** Yes.
3. **From first principles:** the command an agent sends is the one place every such script passes.
4. **Does today's Architecture support that?** Yes. rulebook reads the nearest `rulebook.config.ts`.
5. **One call per action?** Yes.

Rejected: a limit on every ssh session, set on the server itself. It would also limit other projects' builds and deploys, and only totalrecall's scripts caused this.

## Verification

1. `rulebook check .claude/rulebook/tests/require-memory-limit-on-devbox.sh` passes.
2. `rulebook check --command="ssh devbox 'bun test'"` exits 1. It exits 0 before the change.
3. A bun program on devbox with `MemoryMax=300M` that asks for 2 GB ends with exit 137, and `cliproxyapi.service` keeps its process id.

## Done when

- A command that runs a script on devbox without a limit is refused, and the same one with the limit passes: checks 1 and 2.
- A program that passes its limit there ends alone: check 3.
