# Recall knows no harness and no client (not built)

A person can run agents in Claude Code, in another harness, or in any client, and recall has to work the same in each. So totalrecall reads sessions, messages, and requests only in cmod's own terms, and the harness's adapter turns that harness's texts and names into them.

Rejected: reading a harness's texts in totalrecall, because recall then breaks when that harness changes a sentence, and each new harness needs a second reader here.
