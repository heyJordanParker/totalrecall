# How the text about the person is written

- Each line of the `person` file is one version: its date, the last message it read, and its text. The last line is in use.
- The writer gets the history's `user` and `work` messages after that one, oldest first, up to 256 KB. Each is whole, however long. Only one over 256 KB is split, over two writes. A Board post of the person can reach the history as `work` today, and the post itself names its author.
- An old history is read from its first message, one 256 KB part at each turn that opens.
- One text is written at a time. A write that fails or that a restart cuts off starts again at a later turn, and the newest text stays in use.
- The task asks for at most 8,000 bytes, and a text of up to 10,000 is used as it is. A longer one goes back to the model with its size, up to 5 times. When none fits, the shortest is used, as it is for a line over 512 bytes. The model writes a little over what it is asked: four first drafts had 8,754 to 9,433 bytes. Sending those back until they had 8,192 took up to five more calls and made them only about 500 bytes shorter.

## What it costs

- Nobody waits on it. A write takes 24 to 33 seconds beside the turns.
- Each history gets one write per 256 KB of messages or 8 hours. On 25 December all histories together got about 19 MB of them, so about 6 million tokens a day. Their turns read 214 to 353 million an hour that day.
- Reading the old histories takes about 82 MB once, about 27 million tokens.
- It runs on the person's Claude subscription, as the summaries do.

## The text knows more after each rewrite

The text was written 12 times over from Dent's history up to 24 December, twice in each way. A second Opus then read what Jordan wrote in Dent after that day, as 81 things he expected, and counted twice how many of them each text already said. These are the means of the first, the third, the sixth, and the last version:

- The task in [prompts.md](prompts.md): 13%, 27%, 30%, 39%.
- The same task without the words that name each part, at 8,000 bytes: 10%, 25%, 32%, 38%.
- The same task without them, at 4,000 bytes: 10%, 18%, 23%, 31%.
- An earlier task, which asked what he had decided, at 4,000 bytes: 5%, 20%, 19%, 19%.

The earlier task filled the text with decisions about Dent's parts, so new ones pushed out what earlier messages had shown about him. This task asks how he decides, and leaves the decisions to the chat.

A rewrite still loses some of it. From the sixth version to the last, the text kept or sharpened 147 of its 214 lasting statements, and lost 67. What it gained outweighed that, so it knew more at the end than at any earlier count. The longest text had 9,833 bytes.

## What a run showed

Four posts of 22 and 23 December that Jordan refused were written again by Opus from their drafts, eight times in each way, with only what he had said by then. The text was written four times over for each post, and each text served two of the eight. A second Opus, which did not know the way, looked twice at each for six faults he had named.

**Explains his own system to him**, the fault this design is for:

- The first post, from before he had objected to it: 88% with the history alone, 88% with the text. The text can hold only what he has shown.
- The other three, after he had: 46% with the history alone, 8% with the text. The four texts had 8%, 25%, 0%, and 0%.

**All six faults together:** 24% with the history alone, 16% with the text.

**Each other fault,** with the history alone, then with the text:

- Presents a part of the original design as new: 9%, then 6%.
- Leaves out what changes against today: none, then none.
- Leaves out how the architecture changes: 47%, then 34%.
- Needs another post to be read first: 2%, then none.
- Asks him to approve a detail an agent can decide: 30%, then 25%.

**The paragraph on `<user>` keeps the change in the post.** An earlier wording told the agent to leave out what the person knows, and no more. Posts then left out what changes against today in 30%. The wording in [prompts.md](prompts.md) says that a change is always new to them. It was written after that fault showed in these same four posts, so they can't prove it for others.

**Three tasks for the writer did equally well on these posts:** what he decided at 4,000 bytes, how he decides at 8,000, and how he decides with each part named, the one in [prompts.md](prompts.md). All three explained his system in 8% after he had objected, and had 15%, 19%, and 16% of all faults. So the posts don't choose between them. What the text knows after many versions does.

**A text written from the view's lines** instead of whole messages still explained his system in 50% of all posts in an earlier run, against 25% with whole messages. It never said that he designed it.

It is four posts, so it shows that the text removes this one fault, and not that posts get better as a whole. Until 22 December most of his Board posts reached a history only as the output of a command an agent ran, so the run added those the history lacked. Since 23 December his posts reach the agent as messages: 87 of 88 in the channels of cmod, dent, and totalrecall. The writer reads those.
