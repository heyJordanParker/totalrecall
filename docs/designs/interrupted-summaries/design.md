# A session that ends hands its summaries on

## Problem

The computer's sessions write the chat's summaries, one session at a time. When that session ends or reloads its plugins, every summary it was writing is lost for good. The chat keeps the first 512 bytes of the message in the summary's place, so an agent that reads the line may miss what is under it.

On 12-22 at 15:47Z Jarvis's session went away with 72 summaries in its hands, and 34 of their lines are now cut text. The other 38 had an earlier draft over 512 bytes, and that draft became the line. Three more summaries were lost the same day, one at a time.

Source: the program's log on dev-nbg-1, in #th_ido466ezdrb7. In the same minute, cmod's Log on the Mac names the cause: `$.model.complete: the session moved, ended or failed meanwhile`.

What happens today:

- `model.complete` never rejects for what the model did. A call that never got an answer, as when its session ends, rejects.
- The mod reports each rejection to the program as `refused`.
- `Compactor.patiently` in `cli/src/compactor.ts` never asks a `refused` summary again, and cuts the message to 512 bytes.

## The program, `cli/`

### Capabilities

No change to its [Capabilities.md](../../../cli/Capabilities.md). The mod's "A person can work on without the session's context ever filling up" keeps its summaries.

### Precedent

No change. The pull already copies Kafka's consumer, where a record a consumer did not finish goes to the next one. The program breaks that, as it takes a lost call for a finished one.

### API changes

None. The mod keeps sending `refused`.

### Depends on

Nothing new.

## Overlaps

None.

## UX changes

None.

## Architecture

1. **One Precedent?** Yes, UniiChat for the chat, with the pull from Kafka.
2. **Does it still hold?** Yes.
3. **From first principles:** the work needs one fact: whether the model answered. A lost call is no answer.
4. **Does today's Architecture support it?** Yes. `patiently` already waits and asks again after every other failure, and `Folds` hands the summary to whichever session pulls next.

`Compactor.patiently` will stop on nothing but the API's own lasting refusals:

```diff title="cli/src/compactor.ts"
-if (answer.reason === 'refused' || (answer.reason === 'api-error' && ... LASTING_STATUSES.has(answer.status))) {
+if (answer.reason === 'api-error' && ... LASTING_STATUSES.has(answer.status)) {
```

A message the model's API refuses still arrives as status 400 or 413, and is still cut and not asked again.

The code cut a lost call on purpose, so that one summary nobody can ask for never holds a turn. After the change such a summary is asked again after 1 s, 2 s, and so on, up to 60 s apart, and a turn that needs it waits up to oneclaude's 120 s. Each cause cmod's Log on the Mac holds is a session that ended, and the next session can ask.

The fix is only in the program, so one install on the computer that holds the chat covers every open session.

The 34 cut lines stay. Each holds the start of its message, `zoom` opens the whole message, and the chat's log is never rewritten, as in UniiChat.

## Verification

1. `bun test tests/filter.test.ts` in `cli/`: the test "a fold the session could not ask the model for at all gets its source cut to 512 bytes" becomes one where the first answer is `refused` and the second is a summary. The line is the summary, after 2 calls. It fails on today's code.
2. The same file's test of a message the API refuses with status 400 still passes unchanged.

## Done when

- Both tests pass, and the first fails without the change.
- After the release, the session that writes the summaries is reloaded while it holds some. The program's log on dev-nbg-1 shows no `refused the compaction` and no `wrote no line` from it, and the summaries it held are written.

## Revisions

- 1: the mod reports a lost call as `aborted`.
- 2: the program asks again after a lost call. One install fixes every open session, and the mod does not change.
- 3: what became of the other 38 lines.
