# How sessions go over to the program

A session runs the version it loaded until its open turn ends. So for up to one turn, both versions run in one agent. Only Jarvis and the project manager have branches.

- A session of the old version goes on deciding from cmod's `mod:totalrecall` database, which the program only reads.
- When a session of the new version asks for the first time, the program takes each holder of that agent there that is newer than its own.
- The release reloads every session of both agents, and ends once each runs the new version. The next release deletes the database and this read.
- **What stays open:** until its turn ends, an old session does not see a thread a new one took, so both can write there. This happens at this release only.
