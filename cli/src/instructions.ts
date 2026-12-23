import { blocksOf, type ApiMessage } from './history.ts'
import type { Block } from './pool.ts'

type Part = { readonly source: string; readonly key: string; readonly text: string }
type Sent = { readonly words: string; readonly parts: readonly Part[] }

const REMINDER = /^\s*<system-reminder>\n([\s\S]*?)\s*<\/system-reminder>\s*$/
const FILES = /\n\n(?=(?:Contents of|Instructions no longer present:) \/)/
const PATH = /^(?:Contents of|Instructions no longer present:) (\/.*?)(?: \([^()\n]*\))?:?(?:\n|$)/
const AUTO_MEMORY = /^Contents of [^\n]* \(user's auto-memory, persists across conversations\):/
const OPENS_NOTE = /<(?:cmod-message|cross-session-message|task-notification|[a-z0-9-]+_mod)\b[^>\n]*>\n/
const MESSAGES = /<(cmod-message|cross-session-message|task-notification)\b[^>\n]*>\n[\s\S]*?\n<\/\1>(?=\n|$)|^<board-event>\{.*\}<\/board-event>$/gm
const NOTES = /<([a-z0-9-]+_mod)>\n([\s\S]*?)\n<\/\1>/g

const filesIn = (parts: readonly string[]): Part[] =>
  parts.filter((part) => !AUTO_MEMORY.test(part)).map((part) => {
    const path = PATH.exec(part)![1]!
    return { source: path, key: path, text: part.trimEnd() }
  })

const notesIn = (text: string): Part[] =>
  [...text.replace(MESSAGES, '').matchAll(NOTES)].filter(([, , said]) => said!.trim() !== '').map(([note, mod]) => ({ source: mod!, key: note, text: note }))

const sentIn = (message: ApiMessage): Sent[] =>
  blocksOf(message).flatMap((block) => {
    if (block.type !== 'text') return []
    const text = String(block['text'])
    const reminder = REMINDER.exec(text)?.[1]
    if (reminder === undefined && message.role !== 'system') return []
    const [words, ...files] = `\n\n${reminder ?? text}`.split(FILES)
    return [files.length > 0 && !OPENS_NOTE.test(words!) ? { words: words!.trim(), parts: filesIn(files) } : { words: '', parts: notesIn(reminder ?? text) }]
  })

export const changedSince = (messages: readonly ApiMessage[], at: number, start: number): Block[] => {
  const from = messages[at + 1]?.role === 'system' ? at + 2 : at + 1
  const last = new Map(messages.slice(at, from).flatMap(sentIn).flatMap(({ parts }) => parts.map(({ source, text }) => [source, text])))
  const sent = messages.slice(from, Math.max(from, start)).flatMap(sentIn)
  const newest = new Map<string, Part>()
  for (const part of sent.flatMap(({ parts }) => parts)) {
    if (last.get(part.source) !== part.text) newest.set(part.key, part)
    last.set(part.source, part.text)
  }
  return sent.flatMap(({ words, parts }) => {
    const kept = parts.filter((part) => newest.get(part.key) === part).map(({ text }) => text)
    return kept.length === 0 ? [] : [{ type: 'text', text: `<system-reminder>\n${[words, ...kept].filter((each) => each !== '').join('\n\n')}\n</system-reminder>` }]
  })
}
