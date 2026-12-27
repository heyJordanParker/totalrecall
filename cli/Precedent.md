# Precedent

The program copies UniiChat, as the mod's [Precedent](../src/Precedent.md) says.

- Deviation: the command line copies apt's `install`: it lists what will change, asks `[Y/n]`,
  and takes `--yes` <- UniiChat's import is typed into its chat, and this one runs in a terminal.
- Deviation: with nobody to answer, it lists and ends with 0, where apt ends with 1 <- an agent
  has no terminal, and the list is what it asked for.
- Deviation: a session pulls the summaries to write, as a Kafka consumer fetches records. One answer
  holds up to a set size, as `fetch.max.bytes` sets, and a first summary over it still goes out.
  Each pull carries the lines finished since the last, as a Kafka poll commits what the last one brought
  <- UniiChat calls the model itself, and here a session's login does.
- Deviation: a turn never waits for a summary. A message without one shows its first 512 bytes,
  marked as not summarized yet, and the view stays within 128,000 bytes. The cache mark ends the last
  whole block before the first such line, as UniiChat's ends the last summarized one <- UniiChat's chat has one
  user, and here branches and agents write to one chat at once, so a turn would wait for work that
  is not its own.
- Deviation: the tools, the instruction files, the lists, and the notes of a session without
  branches before the view are one text the program keeps for an agent, also through a /compact,
  and an agent's branches share one system prompt on each model. What differs in a turn follows the view, until another text would
  have saved as much as writing the prompt again costs <- UniiChat has one session, never empties
  it, and writes its one text itself.
- Deviation: a turn's view has a block for each 8 lines, where UniiChat has 4 <- the cache finds the
  last mark only within 20 blocks, and here branches log more than 80 lines between two turns.
- Deviation: a turn is opened again inside, once an answer reads 130,000 tokens more than its first.
  The next request holds the newest view, the turn's prompt, the Skills it loaded, and its newest steps,
  up to 80,000 characters and without their thinking, which the API ties to the text before it. It waits
  until the steps that go have their summaries <- UniiChat's turns are short, and agents here work for
  hours in one.
- Deviation: who writes in a Board thread, and which branch gets a mail, follows Cloudflare's Durable
  Objects. The program holds each object and orders what reaches it, outside the sessions that call it.
  It follows the sessions as a Kubernetes informer does, and decides from what it already knows
  <- a session that gets no processor still posts.
