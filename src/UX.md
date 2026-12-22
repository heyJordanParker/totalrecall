# The prompt

## Run `/totalrecall`
Sees: a reply that says whether recall is on, and which history the session uses
Goes to: stays

# An agent file

## Set the agent's recall
Sees: the front matter keys `memory` (`global`, `user`, `project`, `local`, or `off`), `history` (`linear` or `branched`), and `team`, under `metadata`, then `totalrecall`
Goes to: every new session of that agent, which starts with that recall
