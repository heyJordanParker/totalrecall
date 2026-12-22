# A session that ends hands its summaries on

## Problem

The computer's sessions write the chat's summaries, one session at a time. When that session ends or reloads its plugins, every summary it was writing is lost for good. The chat keeps the first 512 bytes of the message in the summary's place, so an agent that reads the line may miss what is under it.

On 12-22 at 15:47Z one session went away with 72 summaries in its hands, and 34 of their lines are now cut text. It happened once in the 14 hours of the program's log on dev-nbg-1.

Source: the program's log on dev-nbg-1, in #th_ido466ezdrb7.

What happens today:

- `model.complete` never rejects for what the model did. It rejects when the call itself is lost, as when its session ends.
- `fold` in `src/mod.tsx` reports each rejection to the program as `refused`, the word for a model that will not answer.
- The program never asks a refused summary again, and cuts the message to 512 bytes.

## The mod, `src/`

### Capabilities

No change to its [Capabilities.md](../../../src/Capabilities.md). "A person can work on without the session's context ever filling up" keeps its summaries.

### Precedent

No change. The program already works as a Kafka consumer group does: work a consumer did not finish goes to the next one. The mod broke that, as it reported unfinished work as finished.

### API changes

None. `aborted` is already one of `model.complete`'s reasons, and `FoldAnswer.reason` carries it to the program.

### Depends on

Nothing new.

## Overlaps

None.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes, UniiChat for the chat, with the pull from Kafka.
2. **Does it still hold?** Yes.
3. **From first principles:** the work needs one fact from the session: whether the model answered. A lost call is no answer.
4. **Does today's Architecture support it?** Yes. `Compactor.patiently` asks again after every reason but a lasting refusal, first after 1 s and then up to 60 s apart. `Folds` hands the summary to whichever session pulls next.

`fold` will report a lost call as `aborted`:

```diff title="src/mod.tsx"
-        result === undefined ? { isAnswered: false, reason: 'refused' } : ...
+        result === undefined ? { isAnswered: false, reason: 'aborted' } : ...
```

A summary the model does refuse arrives as a result, not a rejection. It is still not asked again.

The 34 cut lines stay. Each holds the start of its message, `zoom` opens the whole message, and the chat's log is never rewritten, as in UniiChat.

## Verification

1. `cmod check`: a new test in `tests/mod.test.ts` makes `model.complete` reject, and the program is told `aborted`. It fails on today's code, which says `refused`.
2. `bun test tests/compactor.test.ts` in `cli/`: a summary answered `aborted` is asked again, and its line is the model's, not the message cut short.

## Done when

- Both tests pass, and the first one fails without the change.
- After the release, reload the session that writes the summaries while it holds some. The program's log on dev-nbg-1 shows no `refused the compaction` and no `wrote no line` in that minute.

## Revisions

- 1: the first.
