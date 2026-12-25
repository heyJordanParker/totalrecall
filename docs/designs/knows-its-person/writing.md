# How the text about the person is written

- Each line of the `person` file is one version: its date, the last message it read, and its text. The last line is in use.
- The writer gets the history's `user` and `work` messages after that one, oldest first, up to 256 KB. Each is whole up to 4,096 bytes. A Board post of the person can reach the history as `work` today, and the post itself names its author.
- An old history is read from its first message, one 256 KB part at each turn that opens.
- One text is written at a time. A write that fails or that a restart cuts off starts again at a later turn, and the newest text stays in use.
- A text over 4,096 bytes goes back to the model with its size, up to 5 times, as a line over 512 bytes does.

## What it costs

- Nobody waits on it. A write takes 13 to 19 seconds beside the turns.
- Each history gets one write per 256 KB of messages or 8 hours. On 25 December all histories together got 14.6 MB of them, so about 5 million tokens a day. Their turns read 214 to 353 million an hour that day.
- Reading the old histories takes 62 MB once, about 20 million tokens.
- It runs on the person's Claude subscription, as the summaries do.

## What a run showed

Four posts of 22 and 23 December that Jordan refused were written again by Opus from their drafts, four times in each way, with only what he had said by then. A second Opus, which did not know the way, looked twice at each for six faults he had named.

**Explains his own system to him**, the fault this design is for:

- The first post, from before he had objected to it: 75% with the history alone, 100% with the text. The text can hold only what he has shown.
- The other three, after he had: 46% with the history alone, none with the text.

**All six faults together** stay about the same: 20% with the history alone, 18% with the text. Posts written with it leave out how the architecture changes more often, 41% against 19%. Most of that is one post, a report on the cache.

**A text written from the view's lines** instead of whole messages still explained his system in 50% of all posts, against 25%. It never said that he designed it.

It is four posts, so it shows that the text removes this one fault, and not that posts get better as a whole. The history missed some of his Board posts of those days, so the run added them.
