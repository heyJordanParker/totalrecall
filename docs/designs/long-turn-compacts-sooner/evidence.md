# What the design was checked on

From oneclaude's records of 16 sessions with recall, from 25 December 16:28 UTC to 27 December 00:55 UTC, 21,809 requests.

## What Claude reads

- **A turn starts near one size:** the median first request held 120,000 to 150,000 tokens in 15 of the sessions, and 181,000 in cmod's web UI.
- **It grows while the turn runs:** the median request held 235,000 tokens, and 15% held more than 400,000. Turns are told apart here by a drop of 15% or more in the request's size.

## What bounds a running turn

- **Claude Code's setting of 600,000 does.** 72 turns passed 540,000 tokens, and nearly all ended between 541,000 and 567,000. The next request then held 120,000 to 270,000.
- **Five requests in three turns went over 567,000.** One went from 496,000 to 734,551, because a single step added 239,000. One went on for two steps, to 603,598. One sent the whole conversation at 656,776, a fault that has its own thread.
- **A step waits longer in a long turn.** The median of steps that hit the cache was 7.1 seconds from 100,000 to 200,000 tokens, 9.3 to 300,000, 9.9 to 400,000, and 10.6 to 500,000.

## A lower size, replayed on the same requests

A turn starts again at 140,000 tokens, once a request passed the size less 33,000. A compaction misses 75,000 tokens. The cost counts a cached token as 1 and a missed one as 20.

- **250,000:** 870 compactions, 35% fewer tokens read, 9% less cost.
- **300,000:** 459, 28%, 11%.
- **400,000:** 137, 17%, 8%.

Claude Code ends a turn with "Autocompact is thrashing" when it fills again within 3 steps, 3 times in a row. A second replay, in which each turn starts again at its own first size, counted 12 such turns at 250,000, and none at 300,000, 350,000, or 400,000.

## A size of its own, tried

In a throwaway session with recall on Claude Code 2.1.358, cmod's `compactAt` was 140,000. Its task was to read eight files of 20,000 tokens each, one for each step, on Haiku.

- **Claude Code compacted inside the turn,** after the third file. The request before it held 101,107 tokens, and the next one 64,342. The turn went on from the view.
- **It then read the third file again, three times.** Claude Code compacts before it sends a tool's answer. The third file was in no request, so the program never had it. Each repeat filled the small size again, and Claude Code stopped the turn.
- **Agents do it in real work too.** On 26 December at 22:41 UTC PHP#'s agent read a Board thread, was compacted, and read the same thread again as its first step.
