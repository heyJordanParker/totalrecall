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

## The program opens the turn again, tried

Two throwaway sessions on Claude Code 2.1.358 and Opus 5.6 read 12 files, one a step. A relay between Claude Code and oneclaude opened the running turn again four times, each time after about 24,000 characters of steps. It put the older steps into one message, shortened to 60 characters for each answer.

- **Both finished** with the right sum of all 12 files, though the first ones were gone.
- **Claude's API took the shortened turn.** One request in each session failed first, because the relay had put a message between a system message and Claude's answer. The design puts all of it before.
- **Kept steps without their thinking went through,** and so did the thinking that came after. In the second session one kept step still had its thinking at the last opening, and that went through too. Anthropic's documentation says Opus 5.6 can refuse it, so the program removes it.
- **A file read again came back whole.** Both read the first file again at the end and quoted its last line letter for letter.

Anthropic's documentation: [Prefix checks on thinking blocks](https://platform.claude.com/docs/en/build-with-claude/preserved-thinking/prefix-checks), and [When your code writes the summary](https://platform.claude.com/docs/en/build-with-claude/compaction-thinking-blocks).

Not tried: an opening in the program itself, a branch, and a turn with pictures. The tests and the throwaway sessions of the build do that.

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
