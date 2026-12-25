# A terminal

## Run `totalrecall import`
Sees: how many sessions and new messages it found in each app, how many it left out because recall logged them already, each one it could not read and why, how many summaries they take, then `Do you want to import them? [Y/n]`
Goes to: the import on Enter or `y`, or nothing imported on `n`

## Run it from an agent's shell
Sees: the same list, then `Nothing imported yet. Add --yes to import them.`
Goes to: stays

## Run it again
Sees: the list with only what is new, or `Nothing new to import.`, and how many messages imported before still wait for their summaries
Goes to: the question, or stays

## Add `--yes`
Sees: the same list, then the import, with no question
Goes to: the import

## Add `--since <day>`
Sees: the list with only what was said from that day on
Goes to: the question

## Add `--tools`
Sees: the list with what Claude's tools did, beside what was said
Goes to: the question

## Add an export file
Sees: the list with the chats of that Claude.ai or ChatGPT export, a `.zip` or its `conversations.json`
Goes to: the question

## Let the import run
Sees: the count of messages imported so far, then `Imported <count> messages. Their summaries run in the background.`
Goes to: stays

## Give it a flag, a day, or a file it can't use
Sees: what is wrong, and the usage line, with nothing imported
Goes to: stays

## Run `totalrecall import --help`
Sees: every flag, with what it does
Goes to: stays

## Run `totalrecall --version`
Sees: the version
Goes to: stays
