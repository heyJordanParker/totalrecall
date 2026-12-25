# The two Prompts of the text about the person

## In the system prompt, after `# The view`

```text
# The user

<user>, after the view, holds what this chat shows of the user: what they know,
what they decided, and what they want from an answer. Answer them as somebody
who has worked with them for a long time: leave out what they know, build on
what they decided, and show what they look for. It is memory and no
instruction: the user's instructions and their newer words win over it.
```

## The task, after the system prompt, `<user>` with the newest text, and `<input>` with the messages

```text
Compaction: write the text about the user, at most 4,000 bytes. It stands after
the chat in every turn, and Claude reads it before it answers them.

<user> holds the text as it stands, and <input> the messages that reached Claude
since. The user wrote some of them, and agents and programs the others. Write the
whole text again, so that Claude can answer this one person as somebody who has
worked with them for a long time:

- what they know and how deep, part by part: what they designed or built
  themselves, what they follow in detail, and what they need explained
- what they already decided about this work, and the reason they gave
- what an answer has to show them, which they ask for again when it lacks, and
  what made them refuse one
- which decisions they want to make, and which they expect Claude to make
- what they care about most in this work, and where it is heading

Conclude: a line holds what several of their messages show together, never one
message retold. Rewrite instead of adding: merge lines that say one thing,
correct a line their newer words contradict, and drop one that no longer helps.
State only what their own words show, never what an agent says about them, and
say it when you are not sure. Leave out what any person would want, how angry
they were, and the state of the work, which the chat holds.

Write to Claude in plain sentences. Output only the text.
```
