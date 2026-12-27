# What the design was checked on

From oneclaude's records of 16 sessions with recall, from 25 December 16:28 UTC to 27 December 00:55 UTC, 21,809 requests.

## What Claude reads

- **A turn starts near one size:** the median first request held 120,000 to 150,000 tokens in 15 of the sessions, and 181,000 in cmod's web UI.
- **It grows while the turn runs:** the median request held 235,000 tokens, and 15% held more than 400,000. Turns are told apart here by a drop of 15% or more in the request's size.

## What bounds a running turn

- **Claude Code's setting of 600,000 does.** 72 turns passed 540,000 tokens, and nearly all ended between 541,000 and 567,000. The next request then held 120,000 to 270,000.
- **Five requests in three turns went over 567,000.** One went from 496,000 to 734,551, because a single step added 239,000. One went on for two steps, to 603,598. One sent the whole conversation at 656,776, a fault that has its own thread.
- **A step waits longer in a long turn.** The median of steps that hit the cache was 7.1 seconds from 100,000 to 200,000 tokens, 9.3 to 300,000, 9.9 to 400,000, and 10.6 to 500,000.

## The program opens the turn again, replayed

848 turns of the same sessions, 12,369 requests, on the tokens each step added. A turn's start is taken as 150,000 tokens at most, and an opening misses 75,000 tokens and the kept steps. The cost counts a cached token as 1 and a missed one as 20. "Today" is a model that compacts after 420,000 tokens of steps.

With 20,000 tokens of steps kept:

- **After 100,000 tokens:** 636 openings, 33% fewer tokens read, 5% less cost.
- **After 130,000:** 475, 29%, 7%.
- **After 160,000:** 357, 25%, 8%.
- **After 200,000:** 247, 20%, 8%.
- **After 250,000:** 156, 14%, 6%.

Keeping none costs 1% to 2% less, and keeping 40,000 costs 2% to 6% more. The cost hardly tells 130,000 from 200,000, so the shorter requests decide.

- **How large a turn gets in all:** the median turn added 25,000 tokens, one in ten added 156,000, one in a hundred 614,000, and the largest 1,055,000.

## What Claude Code uploads, with pictures

From the program's own log of every message, 23 to 27 December: 8,242 turns, with the real bytes of each picture. "Today" starts the upload again after 420,000 tokens of steps, and the design never inside a turn. A second carries 5.5 million characters, as measured from the maintainer's Mac.

- **Pictures:** 1,088 turns held one. The median such turn held 2 and 0.5 MB, one in ten 6 and 1.7 MB, and the most 44 pictures or 10.4 MB.
- **What the design adds to a step, on average over a turn:** nothing in 99 of 100 turns, and 0.12 seconds in one of 100 turns with pictures. The most is 0.48, in a turn of 479 steps with 9 pictures of 4.5 MB: 0.37 seconds today, 0.85 then.
- **The largest single upload** is 11.1 MB in both.
- **Not in these numbers:** what the copy held before the turn. The design for the end of a turn keeps that under 1,000,000 characters, about 0.2 seconds.

What a step gains, from oneclaude's records of steps that hit the cache, as the median wait for the first word:

- **cmod's web UI, which takes the most screenshots:** 3.0 seconds from 200,000 to 300,000 tokens, 4.5 from 400,000 up.
- **Dent:** 2.2 and 2.7 to 2.9.
- **All agents on Opus:** 2.2 and 2.8 to 3.0.

## The program opens the turn again, tried

Two throwaway sessions on Claude Code 2.1.358 and Opus 5.6 read 12 files, one a step. A relay between Claude Code and oneclaude opened the running turn again four times, each time after about 24,000 characters of steps. It put the older steps into one message, shortened to 60 characters for each answer.

- **Both finished** with the right sum of all 12 files, though the first ones were gone.
- **Claude's API took the shortened turn.** One request in each session failed first, because the relay had put a message between a system message and Claude's answer. The design puts all of it before.
- **Kept steps without their thinking went through,** and so did the thinking that came after. In the second session one kept step still had its thinking at the last opening, and that went through too. Anthropic's documentation says Opus 5.6 can refuse it, so the program removes it.
- **A file read again came back whole.** Both read the first file again at the end and quoted its last line letter for letter.

Anthropic's documentation: [Prefix checks on thinking blocks](https://platform.claude.com/docs/en/build-with-claude/preserved-thinking/prefix-checks), and [When your code writes the summary](https://platform.claude.com/docs/en/build-with-claude/compaction-thinking-blocks).

Not tried: an opening in the program itself, a branch, and a turn with pictures. The tests and the throwaway sessions of the build do that.

## The program goes away in a long turn, tried

A throwaway session without recall, on Claude Code 2.1.358 and Sonnet 5.6, read 75 files, five a step. A relay kept each request near 180,000 tokens, while Claude Code's own copy grew to 2.6 million characters. Then the relay sent every request on unchanged, as oneclaude does when the program stays away.

- **Claude's API refused the first one:** "prompt is too long: 1358780 tokens > 1000000 maximum".
- **Claude Code compacted by itself.** It wrote its summary in two requests, of 1,738,804 and 1,078,326 characters, and sent the step again. The last tool answer came at 01:57:03.8 UTC and the new context began at 01:57:49.0, 45 seconds later.
- **The turn went on.** All 75 files were read once, none a second time. The next running sum counted the five answers of the refused request, and the last total was right, 4,757.
- **Later steps compacted at Claude Code's own size,** as today.

Not tried: a copy between 567,000 tokens and the window, and a session with recall. With recall, the mod asks the program for the view when Claude Code compacts, and leaves the summary to Claude Code when the program doesn't answer, `src/mod.tsx`.

## Revision 1: a lower Claude Code size, replayed

A turn starts again at 140,000 tokens, once a request passed the size less 33,000. A compaction misses 75,000 tokens. The cost counts a cached token as 1 and a missed one as 20.

- **250,000:** 870 compactions, 35% fewer tokens read, 9% less cost.
- **300,000:** 459, 28%, 11%.
- **400,000:** 137, 17%, 8%.

Claude Code ends a turn with "Autocompact is thrashing" when it fills again within 3 steps, 3 times in a row. A second replay, in which each turn starts again at its own first size, counted 12 such turns at 250,000, and none at 300,000, 350,000, or 400,000.

## Revision 1: a size of its own, tried

In a throwaway session with recall on Claude Code 2.1.358, cmod's `compactAt` was 140,000. Its task was to read eight files of 20,000 tokens each, one for each step, on Haiku.

- **Claude Code compacted inside the turn,** after the third file. The request before it held 101,107 tokens, and the next one 64,342. The turn went on from the view.
- **It then read the third file again, three times.** Claude Code compacts before it sends a tool's answer. The third file was in no request, so the program never had it. Each repeat filled the small size again, and Claude Code stopped the turn.
- **Agents do it in real work too.** On 26 December at 22:41 UTC PHP#'s agent read a Board thread, was compacted, and read the same thread again as its first step.
