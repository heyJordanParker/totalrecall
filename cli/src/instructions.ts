import { blocksOf, withoutMail, type ApiMessage } from './history.ts'
import type { Block } from './pool.ts'

type Part = { readonly source: string; readonly key: string; readonly text: string }
type Sent = { readonly words: string; readonly parts: readonly Part[] }
export type Rules = { readonly words: string; readonly files: ReadonlyMap<string, string> }

const REMINDER = /^\s*<system-reminder>\n([\s\S]*?)\s*<\/system-reminder>\s*$/
const FILES = /\n\n(?=(?:Contents of|Instructions no longer present:) \/)/
const PATH = /^(?:Contents of|Instructions no longer present:) (\/.*?)(?: \([^()\n]*\))?:?(?:\n|$)/
const KIND = /^Contents of \/[^\n]* \([^()\n]*\):/
const AUTO_MEMORY = /^Contents of [^\n]* \(user's auto-memory, persists across conversations\):/
const OPENS_NOTE = /<(?:cmod-message|cross-session-message|task-notification|[a-z0-9-]+_mod)\b[^>\n]*>\n/
const MESSAGES = /<(cmod-message|cross-session-message|task-notification)\b[^>\n]*>\n[\s\S]*?\n<\/\1>(?=\n|$)|^<board-event>\{.*\}<\/board-event>$/gm
const NOTES = /<([a-z0-9-]+_mod)>\n([\s\S]*?)\n<\/\1>/g

const LISTS = /(?:^|\n\n)((?:The following (?:tools just became|deferred tools are now) available|Available agent types for|# MCP Server Instructions\n|The following skills are available for use)[\s\S]*?)(?=\n\n[\w:]+ hook (?:additional context|success):|$)/
const EMPTY = /^(?:Note from the [^\n]* plugin, not from the user:)?\s*$/
const REPLACES = 'These instruction files differ from their copies before the chat, and each replaces its copy there:'

const reminder = (parts: readonly string[]): Block => ({ type: 'text', text: `<system-reminder>\n${parts.filter((part) => part !== '').join('\n\n')}\n</system-reminder>` })

const filesIn = (parts: readonly string[]): Part[] =>
  parts.filter((part) => !AUTO_MEMORY.test(part)).map((part) => {
    const path = PATH.exec(part)![1]!
    return { source: path, key: path, text: part.trimEnd() }
  })

const notesIn = (text: string): Part[] =>
  [...text.replace(MESSAGES, '').matchAll(NOTES)].filter(([, , said]) => said!.trim() !== '').map(([note, mod]) => ({ source: mod!, key: note, text: note }))

const sentBy = (text: string): Sent => {
  const [words, ...files] = `\n\n${text}`.split(FILES)
  return files.length > 0 && !OPENS_NOTE.test(words!) ? { words: words!.trim(), parts: filesIn(files) } : { words: '', parts: notesIn(text) }
}

const remindedBy = (block: Block): string | undefined => (block.type === 'text' ? REMINDER.exec(String(block['text']))?.[1] : undefined)

const sentIn = (message: ApiMessage): Sent[] =>
  blocksOf(message).flatMap((block) => {
    const text = remindedBy(block) ?? (block.type === 'text' && message.role === 'system' ? String(block['text']) : undefined)
    return text === undefined ? [] : [sentBy(text)]
  })

const isFile = ({ source, key }: Part): boolean => source === key

const startFiles = (block: Block): Sent | undefined => {
  const text = remindedBy(block)
  const sent = text === undefined ? undefined : sentBy(text)
  return sent?.parts.some(({ text }) => KIND.test(text)) === true ? sent : undefined
}

const changesIn = (messages: readonly ApiMessage[], at: number, start: number) => {
  const from = messages[at + 1]?.role === 'system' ? at + 2 : at + 1
  const last = new Map(messages.slice(at, from).flatMap(sentIn).flatMap(({ parts }) => parts.map(({ source, text }) => [source, text])))
  const sent = messages.slice(from, Math.max(from, start)).flatMap(sentIn)
  const newest = new Map<string, Part>()
  for (const part of sent.flatMap(({ parts }) => parts)) {
    if (last.get(part.source) !== part.text) newest.set(part.key, part)
    last.set(part.source, part.text)
  }
  return { sent, newest, last }
}

const changedSince = ({ sent, newest }: ReturnType<typeof changesIn>, shared?: Rules): Block[] =>
  sent.flatMap(({ words, parts }) => {
    const kept = parts.filter((part) => newest.get(part.key) === part)
    return kept.length === 0 ? [] : [reminder([words, ...kept.map(({ key, text }) => (shared?.files.get(key) === text ? `Contents of ${key}: the copy before the chat, which replaces every earlier one.` : text))])]
  })

export const rulesOf = (messages: readonly ApiMessage[], at: number, start: number): Rules | undefined => {
  const opening = blocksOf(messages[at]!).map(startFiles).find((sent) => sent !== undefined)
  if (opening === undefined) return undefined
  const files = new Map<string, string>()
  for (const { key, text } of messages.slice(at, Math.max(at + 1, start)).flatMap(sentIn).flatMap(({ parts }) => parts.filter(isFile))) {
    if (KIND.test(text)) files.set(key, text)
    else if (!text.startsWith('Contents of')) files.delete(key)
  }
  return { words: opening.words, files }
}

export const areSame = (one: Rules, other: Rules): boolean =>
  one.words === other.words && one.files.size === other.files.size && [...one.files].every(([path, text]) => other.files.get(path) === text)

const partedStart = (block: Block, isLogged: (key: string) => boolean): { readonly lists: Block[]; readonly own: Block[] } => {
  if (block.type !== 'text') return { lists: [], own: [block] }
  const reminded = remindedBy(block)
  const wrapped = (text: string): Block => (reminded === undefined ? { ...block, text } : reminder([text]))
  const text = reminded ?? String(block['text'])
  const lists = LISTS.exec(text)
  const own = lists === null ? text : [text.slice(0, lists.index), text.slice(lists.index + lists[0].length).trimStart()].filter((part) => part !== '').join('\n\n')
  const kept = withoutMail(own, isLogged)
  return { lists: lists === null ? [] : [wrapped(lists[1]!)], own: EMPTY.test(kept) ? [] : [kept === text ? block : wrapped(kept)] }
}

export const arranged = (instructions: Block[], messages: readonly ApiMessage[], at: number, start: number, shared: Rules | undefined, isLogged: (key: string) => boolean): { readonly before: Block[]; readonly after: Block[] } => {
  const changes = changesIn(messages, at, start)
  if (shared === undefined) return { before: instructions, after: changedSince(changes) }
  const opening = instructions.map(startFiles)
  const parted = instructions.filter((_, index) => opening[index] === undefined).map((block) => partedStart(block, start === at ? () => false : isLogged))
  const words = opening.flatMap((sent) => (sent === undefined || sent.words === shared.words ? [] : [sent.words]))
  const unlike = opening.flatMap((sent) => sent?.parts ?? []).filter(({ key, text }) => !changes.newest.has(key) && changes.last.get(key) === text && shared.files.get(key) !== text)
  const gone = [...shared.files.keys()].filter((path) => !changes.last.has(path))
  const differing = [...unlike.map(({ text }) => text), ...gone.map((path) => `Instructions no longer present: ${path}`)]
  return {
    before: [reminder([shared.words, ...shared.files.values()]), ...parted.flatMap(({ lists }) => lists)],
    after: [...(words.length + differing.length === 0 ? [] : [reminder([...words, ...(differing.length === 0 ? [] : [REPLACES, ...differing])])]), ...parted.flatMap(({ own }) => own), ...changedSince(changes, shared)],
  }
}
