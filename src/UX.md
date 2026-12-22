# The prompt

## Run `/totalrecall`
Sees: a reply that says whether recall is on, and which history the session uses. When the pool does not have the change after 1 s, a reply that the choice is saved and applies as soon as it does
Goes to: stays

# An agent file

## Set the agent's recall
Sees: the top-level front matter keys `recall` (`global`, `user`, `project`, `local`, or `off`), `history` (`linear` or `branched`), and `team`
Goes to: every new session of that agent, which starts with that recall
