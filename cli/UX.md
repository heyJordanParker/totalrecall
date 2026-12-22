# A terminal

## Run `totalrecall import`
Sees: how many sessions and messages it found in each app, how many summaries they take, then `Do you want to import them? [Y/n]`
Goes to: the import on Enter or `y`, or nothing imported on `n`

## Run it from an agent's shell
Sees: the same list, then `Nothing imported yet. Add --yes to import them.`
Goes to: stays

## Add `--yes`
Sees: the same list, then the import, with no question
Goes to: the import

## Add `--since <day>`, `--tools`, or an export file
Sees: the list with only chats from that day on, with what Claude's tools did, or with the export's chats
Goes to: the question

## Run `totalrecall import --help`
Sees: every flag, with what it does
Goes to: stays
