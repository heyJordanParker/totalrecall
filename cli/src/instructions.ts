import { blocksOf, mailOnly, withoutMail, type ApiMessage } from './history.ts'
import { LISTS, differenceOf, piecesOf, type List } from './lists.ts'
import type { Block } from './pool.ts'

type Part = { readonly source: string; readonly key: string; readonly text: string }
type Sent = { readonly words: string; readonly parts: readonly Part[] }
export type Rules = { readonly words: string; readonly files: ReadonlyMap<string, string> }
export type Lists = ReadonlyMap<List, string>
export type Shared = { readonly rules: Rules; readonly lists: Lists; readonly notes?: readonly string[] | undefined }
export type OwnShared = Shared & { readonly resent?: ReadonlySet<string> }

const REMINDER = /^\s*<system-reminder>\n([\s\S]*?)\s*<\/system-reminder>\s*$/
export const FILES = /\n\n(?=(?:Contents of|Instructions no longer present:) \/)/
const PATH = /^(?:Contents of|Instructions no longer present:) (\/.*?)(?: \([^()\n]*\))?:?(?:\n|$)/
const KIND = /^Contents of \/[^\n]* \([^()\n]*\):/
const AUTO_MEMORY = /^Contents of [^\n]* \(user's auto-memory, persists across conversations\):/
const OPENS_NOTE = /<(?:cmod-message|cross-session-message|task-notification|[a-z0-9-]+_mod)\b[^>\n]*>\n/
const MESSAGES = /<(cmod-message|cross-session-message|task-notification)\b[^>\n]*>\n[\s\S]*?\n<\/\1>(?=\n|$)|^<board-event>\{.*\}<\/board-event>$/gm
const NOTES = /<([a-z0-9-]+_mod)>\n([\s\S]*?)\n<\/\1>/g

const EMPTY = /^(?:Note from the [^\n]* plugin, not from the user:)?\s*$/
const REPLACES = 'These instruction files differ from their copies before the chat, and each replaces its copy there:'

export const reminder = (parts: readonly string[]): Block => ({ type: 'text', text: `<system-reminder>\n${parts.filter((part) => part !== '').join('\n\n')}\n</system-reminder>` })

const filesIn = (parts: readonly string[]): Part[] =>
  parts.filter((part) => !AUTO_MEMORY.test(part)).map((part) => {
    const path = PATH.exec(part)![1]!
    return { source: path, key: path, text: part.trimEnd() }
  })

const notesIn = (text: string): Part[] =>
  [...text.replace(MESSAGES, '').matchAll(NOTES)].filter(([, , said]) => said!.trim() !== '').map(([note, mod]) => ({ source: mod!, key: note, text: note }))

const opened = (piece: string): List | undefined => LISTS.find(({ opens }) => opens.test(piece))

const listsIn = (text: string): Part[] =>
  piecesOf(text, [MESSAGES, NOTES]).flatMap((piece) => {
    const list = LISTS.find(({ opens, changes }) => opens.test(piece) || changes.test(piece))
    return list === undefined ? [] : [{ source: list.name, key: piece.trimEnd(), text: piece.trimEnd() }]
  })

const sentBy = (text: string): Sent => {
  const [words, ...files] = `\n\n${text}`.split(FILES)
  return files.length > 0 && !OPENS_NOTE.test(words!) ? { words: words!.trim(), parts: filesIn(files) } : { words: '', parts: [...notesIn(text), ...listsIn(text)] }
}

const CLOSES = '\n</system-reminder>'
const OPENS = '<system-reminder>\n'

const listsAtEnd = (text: string): Part[] => {
  const end = text.trimEnd()
  const from = end.lastIndexOf(`\n\n${OPENS}`)
  const at = from < 0 ? (end.startsWith(OPENS) ? 0 : -1) : from + 2
  return at < 0 || !end.endsWith(CLOSES) ? [] : [...listsAtEnd(end.slice(0, at)), ...listsIn(end.slice(at + OPENS.length, -CLOSES.length))]
}

const listsAfter = (result: Block): Part[] => {
  const content = result['content']
  return (Array.isArray(content) ? (content as Block[]).map((part) => String(part['text'] ?? '')) : [String(content ?? '')]).flatMap(listsAtEnd)
}

const remindedBy = (block: Block): string | undefined => (block.type === 'text' ? REMINDER.exec(String(block['text']))?.[1] : undefined)

const sentIn = (messages: readonly ApiMessage[], from: number, to: number): Sent[] => {
  const hasSystem = messages.some(({ role }) => role === 'system')
  return messages.slice(from, Math.max(from, to)).flatMap((message) =>
    blocksOf(message).flatMap((block) => {
      if (block.type === 'tool_result') return hasSystem ? [] : [{ words: '', parts: listsAfter(block) }]
      const text = remindedBy(block) ?? (block.type === 'text' && message.role === 'system' ? String(block['text']) : undefined)
      return text === undefined ? [] : [sentBy(text)]
    }),
  )
}

const isFile = ({ source, key }: Part): boolean => source === key

const startFiles = (block: Block): Sent | undefined => {
  const text = remindedBy(block)
  const sent = text === undefined ? undefined : sentBy(text)
  return sent?.parts.some(({ text }) => KIND.test(text)) === true ? sent : undefined
}

const partsOf = (sent: readonly Sent[]): Part[] => sent.flatMap(({ parts }) => parts)

const wholeLists = (parts: readonly Part[]): Map<List, Part> => {
  const whole = new Map<List, Part>()
  for (const part of parts) {
    const list = opened(part.text)
    if (list !== undefined && !whole.has(list)) whole.set(list, part)
  }
  return whole
}

const startEnd = (messages: readonly ApiMessage[], at: number): number => (messages[at + 1]?.role === 'system' ? at + 2 : at + 1)

export const sentBefore = (messages: readonly ApiMessage[], at: number, start: number): Part[] => partsOf(sentIn(messages, at, Math.max(startEnd(messages, at), start)))

const changesIn = (messages: readonly ApiMessage[], at: number, start: number) => {
  const from = startEnd(messages, at)
  const begun = partsOf(sentIn(messages, at, from))
  const sent = sentIn(messages, from, start)
  const whole = wholeLists([...begun, ...partsOf(sent)])
  const wholes = new Set(whole.values())
  const last = new Map(begun.map(({ source, text }) => [source, text]))
  const newest = new Map<string, Part>()
  for (const part of partsOf(sent)) {
    if (last.get(part.source) !== part.text && !wholes.has(part)) newest.set(part.key, part)
    last.set(part.source, part.text)
  }
  return { sent, newest, last, whole, late: [...whole.values()].filter((part) => !begun.includes(part)) }
}

const changedSince = ({ sent, newest }: ReturnType<typeof changesIn>, rules?: Rules): Block[] =>
  sent.flatMap(({ words, parts }) => {
    const kept = parts.filter((part) => newest.get(part.key) === part)
    return kept.length === 0 ? [] : [reminder([words, ...kept.map(({ key, text }) => (rules?.files.get(key) === text ? `Contents of ${key}: the copy before the chat, which replaces every earlier one.` : text))])]
  })

export const rulesOf = (messages: readonly ApiMessage[], at: number, sent: readonly Part[]): Rules | undefined => {
  const opening = blocksOf(messages[at]!).map(startFiles).find((sent) => sent !== undefined)
  if (opening === undefined) return undefined
  const files = new Map<string, string>()
  for (const { key, text } of sent.filter(isFile)) {
    if (KIND.test(text)) files.set(key, text)
    else if (!text.startsWith('Contents of')) files.delete(key)
  }
  return { words: opening.words, files }
}

export const listsOf = (sent: readonly Part[]): Lists =>
  new Map([...wholeLists(sent)].map(([list, { text }]) => [list, text]))

export const toolsRun = (messages: readonly ApiMessage[], at: number, start: number): number =>
  messages.slice(at, start).flatMap(blocksOf).filter(({ type }) => type === 'tool_result').length

const asText = (text: string): Block => ({ type: 'text', text })

const goneFrom = (path: string): string => `Instructions no longer present: ${path}`

const notePieces = (note: string): string[] => piecesOf(REMINDER.exec(note)?.[1] ?? note, [MESSAGES, NOTES]).map((piece) => piece.trim())

const noteDifferences = ({ notes: kept, lists }: Omit<Shared, 'rules'>, { notes, resent, lists: ownLists }: Omit<OwnShared, 'rules'>): string[] => {
  if (kept === undefined || notes === undefined) return []
  const known = new Set(kept.flatMap(notePieces))
  const mine = new Set([...notes.flatMap(notePieces), ...(resent ?? [])])
  const awaitsLists = lists.size > 0 && ownLists.size === 0
  const gone = kept.filter((note) => !awaitsLists || REMINDER.test(note)).flatMap(notePieces).filter((piece) => !mine.has(piece))
  const fresh = notes.flatMap((note) => {
    const pieces = notePieces(note).filter((piece) => !known.has(piece))
    return pieces.length === 0 ? [] : [REMINDER.test(note) ? String(reminder(pieces)['text']) : pieces.join('\n\n')]
  })
  if (gone.length === 0) return fresh
  return [String(reminder([[`These notes before the chat no longer hold${fresh.length === 0 ? '' : ', and what replaces them follows'}:`, ...gone.map((piece) => `- ${piece.split('\n')[0]}`)].join('\n')])['text']), ...fresh]
}

export const differences = (shared: Shared, mine: OwnShared): string[] => [
  ...(shared.rules.words === mine.rules.words ? [] : [mine.rules.words]),
  ...[...mine.rules.files].flatMap(([path, text]) => (shared.rules.files.get(path) === text ? [] : [text])),
  ...[...shared.rules.files.keys()].filter((path) => !mine.rules.files.has(path)).map(goneFrom),
  ...[...mine.lists].flatMap(([list, text]) => (shared.lists.has(list) ? differenceOf(list, shared.lists.get(list)!, text) : [text])),
  ...noteDifferences(shared, mine),
]

export const withoutInstructions = (block: Block): Block[] => {
  const text = remindedBy(block)
  const parts = text === undefined ? [] : sentBy(text).parts
  if (parts.length === 0) return [block]
  const left = parts.some(isFile) ? '' : parts.reduce((said, part) => said.replace(part.text, () => ''), text!)
  return EMPTY.test(left) ? [] : [reminder([left.trim()])]
}

const ownStart = (block: Block, lists: ReadonlySet<string>, isLogged: (key: string) => boolean): Block[] => {
  if (block.type !== 'text') return [block]
  const reminded = remindedBy(block)
  const text = reminded ?? String(block['text'])
  const own = piecesOf(text, [MESSAGES, NOTES]).filter((piece) => !lists.has(piece.trimEnd())).join('\n\n')
  const kept = withoutMail(own, isLogged)
  if (EMPTY.test(kept)) return []
  return [kept === text ? block : reminded === undefined ? { ...block, text: kept } : reminder([kept])]
}

const isOwn = (block: Block): boolean => startFiles(block) === undefined

export const notesOf = (instructions: readonly Block[], lists: Lists): string[] =>
  instructions.filter((block) => isOwn(block) && block.type === 'text').flatMap((block) => ownStart(block, new Set(lists.values()), () => true)).map((block) => String(block['text']))

export const resentIn = (messages: readonly ApiMessage[], at: number, start: number): Set<string> =>
  new Set(messages.slice(startEnd(messages, at), Math.max(startEnd(messages, at), start)).flatMap((message) => (message.role === 'system' ? blocksOf(message).flatMap((block) => (block.type === 'text' ? notePieces(String(block['text'])) : [])) : [])))

const mailLeft = (block: Block, lists: ReadonlySet<string>, isLogged: (key: string) => boolean): Block[] => {
  if (block.type !== 'text' || ownStart(block, lists, () => true).length === 0) return ownStart(block, lists, isLogged)
  const mail = mailOnly(String(block['text']), isLogged)
  return mail.length === 0 ? [] : [reminder(mail)]
}

export const arranged = (instructions: Block[], messages: readonly ApiMessage[], at: number, start: number, shared: Shared | undefined, isLogged: (key: string) => boolean, hasBranches = true, cut = start): { readonly before: Block[]; readonly keptBlocks: number; readonly after: Block[] } => {
  const changes = changesIn(messages, at, cut)
  if (shared === undefined) {
    const before = [...instructions, ...changes.late.map(({ text }) => reminder([text]))]
    return { before, keptBlocks: before.length, after: changedSince(changes) }
  }
  const { rules, lists } = shared
  const opening = instructions.map(startFiles)
  const words = opening.flatMap((sent) => (sent === undefined || sent.words === rules.words ? [] : [sent.words]))
  const unlike = opening.flatMap((sent) => sent?.parts ?? []).filter(({ key, text }) => !changes.newest.has(key) && changes.last.get(key) === text && rules.files.get(key) !== text)
  const gone = [...rules.files.keys()].filter((path) => !changes.last.has(path))
  const differing = [...unlike.map(({ text }) => text), ...gone.map(goneFrom)]
  const mine = new Map([...changes.whole].map(([list, { text }]) => [list, text]))
  const other = [...words, ...(differing.length === 0 ? [] : [REPLACES, ...differing]), ...[...lists].flatMap(([list, text]) => (hasBranches || mine.has(list) ? differenceOf(list, text, mine.get(list)) : [])), ...[...mine].flatMap(([list, text]) => (lists.has(list) ? [] : [text]))]
  const own = instructions.filter(isOwn)
  const sent = new Set(mine.values())
  const isInChat = start === at ? (): boolean => false : isLogged
  const kept = [reminder([rules.words, ...rules.files.values()]), ...[...lists.values()].map((text) => reminder([text]))]
  const notes = hasBranches ? undefined : notesOf(instructions, mine)
  const keptNotes = notes && (shared.notes ?? notes)
  return {
    before: [...kept, ...(keptNotes ?? []).map(asText)],
    keptBlocks: kept.length,
    after: [...(other.length === 0 ? [] : [reminder(other)]), ...noteDifferences({ lists, notes: keptNotes }, { lists: mine, notes, resent: resentIn(messages, at, cut) }).map(asText), ...own.flatMap((block) => (hasBranches ? ownStart : mailLeft)(block, sent, isInChat)), ...changedSince(changes, rules)],
  }
}
