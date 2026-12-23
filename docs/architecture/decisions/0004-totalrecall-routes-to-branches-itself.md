# totalrecall alone sends each message to its branch

An agent with branches is one agent to everyone else. totalrecall decides which branch gets a message, and cmod only gives it the places to step in, such as before a message is delivered. No other mod learns that branches exist.

Rejected: routing in cmod or in the Board, because every program that sends a message would then have to know about branches.
