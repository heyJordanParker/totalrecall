# Precedent

The program copies UniiChat, as the mod's [Precedent](../src/Precedent.md) says.

- Deviation: the command line copies apt's `install`: it lists what will change, asks `[Y/n]`,
  and takes `--yes` <- UniiChat's import is typed into its chat, and this one runs in a terminal.
- Deviation: with nobody to answer, it lists and ends with 0, where apt ends with 1 <- an agent
  has no terminal, and the list is what it asked for.
- Deviation: a session pulls the summaries to write, as a Kafka consumer fetches records. One answer
  holds up to a set size, as `fetch.max.bytes` sets, and a first summary over it still goes out
  <- UniiChat calls the model itself, and here a session's login does.
