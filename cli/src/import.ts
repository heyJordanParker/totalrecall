import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync, writeFileSync, renameSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { parseArgs } from 'node:util'
import { inflateRawSync } from 'node:zlib'
import { LINE_BYTES, type Chat, type Entry, type Kind } from './chat.ts'
import { pages } from '../../src/clip.ts'
import { imageBlock, itemsOf, type AgentNames, type ApiMessage } from './history.ts'
import type { Block } from './pool.ts'
import type { Sessions } from './sessions.ts'

export type Source = { readonly key: string; readonly name: string; readonly app: string; readonly where: string; readonly lastAt?: string; readonly read: () => Entry[] }
export type Device = { readonly id: string; readonly name: string }
export type Listed = { readonly id: string; readonly harness: string; readonly title?: string; readonly project: string; readonly lastAt: string; readonly device: Device }
type Picture = { readonly mediaType?: string; readonly data?: string }
export type Message = {
  readonly type: string
  readonly at: string
  readonly task?: string
  readonly text?: string
  readonly images?: readonly Picture[]
  readonly from?: { readonly type: string; readonly id?: string }
  readonly callId?: string
  readonly name?: string
  readonly args?: string
  readonly input?: unknown
  readonly output?: unknown
  readonly loadedTools?: readonly string[]
  readonly isError?: boolean
  readonly result?: string
  readonly cwd?: string
}
export type Cmod = { readonly device: () => Device; readonly sessions: () => Listed[]; readonly messages: (session: string) => Message[] }
export type Want = { readonly since: string; readonly tools: boolean }
export type ImportState = { readonly done: Readonly<Record<string, string>>; readonly logged: readonly string[]; readonly total: number; readonly waiting: number }
export type Imported = { readonly key: string; readonly entries: readonly Entry[] }

const CHUNK = 16 * 2 ** 20
const PART = 8 * 2 ** 20
const LINE = 480
const INJECTED = /^(<[a-z_]+[ >]|# AGENTS\.md)/
const SAYS = new Set<Kind>(['user', 'claude', 'work'])
const unnamed: AgentNames = { nameAgent: (_id, task) => task, agentName: () => undefined }

function* linesOf(path: string): Generator<string> {
  const fd = openSync(path, 'r')
  try {
    const chunk = Buffer.alloc(CHUNK)
    let rest = Buffer.alloc(0)
    for (let read = readSync(fd, chunk); read > 0; read = readSync(fd, chunk)) {
      const content = Buffer.concat([rest, chunk.subarray(0, read)])
      let at = 0
      for (let newline = content.indexOf(10, at); newline !== -1; newline = content.indexOf(10, at)) {
        yield content.subarray(at, newline).toString()
        at = newline + 1
      }
      rest = Buffer.from(content.subarray(at))
    }
    if (rest.length > 0) yield rest.toString()
  } finally {
    closeSync(fd)
  }
}

const parsed = (line: string): Record<string, any> | undefined => {
  try {
    const value = JSON.parse(line) as unknown
    return typeof value === 'object' && value !== null ? (value as Record<string, any>) : undefined
  } catch {
    return undefined
  }
}

const dateOf = (at: unknown, last: string): string => {
  const ms = typeof at === 'number' ? at * 1000 : Date.parse(String(at))
  return Number.isNaN(ms) ? last : new Date(ms).toISOString()
}

const partsText = (content: unknown): string => {
  if (typeof content === 'string') return content
  const parts = Array.isArray(content) ? content : []
  return parts
    .map((part: any) => (typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : String(part?.type ?? part?.content_type).includes('image') ? '[image]' : ''))
    .join('\n')
}

const entryOf = (kind: Kind, text: string, date: string): Entry[] => (text.trim() === '' ? [] : [{ kind, text, date }])

const withDevice = (input: unknown, device: string): string => {
  const value = typeof input === 'string' ? parsed(input) : input
  return JSON.stringify(typeof value === 'object' && value !== null && !Array.isArray(value) ? { ...value, device } : { input, device })
}

const imageBlocks = (images: readonly Picture[] = []): Block[] =>
  images.flatMap((image) => (image.mediaType === undefined || image.data === undefined ? [] : [imageBlock({ media_type: image.mediaType, data: image.data })]))

const outputBlocks = (message: Message): Block[] => {
  const output = typeof message.output === 'string' ? message.output : JSON.stringify(message.output ?? '')
  const loaded = (message.loadedTools ?? []).map((name) => ({ type: 'tool_reference', tool_name: name }))
  return [...(output === '' ? [] : [{ type: 'text', text: output }]), ...loaded, ...imageBlocks(message.images)]
}

const apiOf = (message: Message): ApiMessage | undefined => {
  switch (message.type) {
    case 'prompt':
      return { role: 'user', content: [{ type: 'text', text: String(message.text ?? '') }, ...imageBlocks(message.images)] }
    case 'reply':
      return { role: 'assistant', content: [{ type: 'text', text: String(message.text ?? '') }] }
    case 'toolCall':
      return { role: 'assistant', content: [{ type: 'tool_use', id: message.callId, name: message.name, input: message.input }] }
    case 'toolResult':
      return { role: 'user', content: [{ type: 'tool_result', tool_use_id: message.callId, is_error: message.isError === true, content: outputBlocks(message) }] }
  }
  return undefined
}

const reportOf = (message: Message, names: ReadonlyMap<string, string>): Entry[] => {
  if (message.type !== 'note' || message.from?.type !== 'task') return []
  const name = names.get(message.from.id ?? '') ?? message.from.id ?? String(message.text ?? '')
  return message.result === undefined ? entryOf('echo', String(message.text ?? ''), message.at) : entryOf('work', `[${name}] ${message.result}`, message.at)
}

const APPS: Readonly<Record<string, string>> = { 'claude-code': 'Claude Code' }

const sessionOf = (key: string): string => key.slice(key.indexOf(':') + 1)

const listedSession = (session: Listed, cmod: Cmod): Source => ({
  key: `${session.harness}:${session.id}`,
  name: session.title || session.id,
  app: APPS[session.harness] ?? session.harness,
  where: `session in ${session.project} on ${session.device.name}`,
  lastAt: session.lastAt,
  read: () => {
    const calls = new Map<string, Block>()
    const names = new Map<string, string>()
    const agents: AgentNames = { nameAgent: (id, task) => (names.set(id, task), task), agentName: () => undefined }
    const messages = cmod.messages(session.id)
    return messages.flatMap((message, k) => {
      if (message.task !== undefined) return []
      if (message.type === 'command') return messages[k + 1]?.type === 'skill' && `/${messages[k + 1]!.name}` === message.name ? entryOf('user', `${message.name} ${message.args ?? ''}`.trim(), message.at) : []
      const api = apiOf(message)
      if (api === undefined) return reportOf(message, names)
      if (Array.isArray(api.content)) for (const block of api.content) if (block.type === 'tool_use') calls.set(String(block['id']), block)
      const device = `${session.device.name}:${message.cwd ?? session.project}`
      return itemsOf(api, device, (id) => calls.get(id), agents).map((item) => ({ kind: item.kind, text: item.text + '\n[image]'.repeat(item.images.length), date: message.at }))
    })
  },
})

const codexItem = (payload: Record<string, any>, date: string, device: string): Entry[] => {
  switch (payload['type']) {
    case 'message': {
      const kind = payload['role'] === 'user' ? 'user' : payload['role'] === 'assistant' ? 'claude' : undefined
      const parts = (Array.isArray(payload['content']) ? payload['content'] : []).filter((part: any) => !INJECTED.test(part?.text ?? ''))
      return kind === undefined ? [] : entryOf(kind, partsText(parts), date)
    }
    case 'function_call':
      return entryOf('tool', `${String(payload['name'])} ${withDevice(payload['arguments'], device)}`, date)
    case 'custom_tool_call':
      return entryOf('tool', `${String(payload['name'])} ${JSON.stringify({ input: payload['input'], device })}`, date)
    case 'local_shell_call':
      return entryOf('tool', `shell ${JSON.stringify({ command: payload['action']?.command, device })}`, date)
    case 'function_call_output':
    case 'custom_tool_call_output':
      return entryOf('echo', partsText(payload['output']), date)
  }
  return []
}

const codex = (path: string, host: string): Source => {
  let where = ''
  const read = (): Entry[] => {
    const entries: Entry[] = []
    let date = ''
    let device = ''
    for (const line of linesOf(path)) {
      const record = parsed(line)
      if (record === undefined) continue
      const payload = (record['payload'] ?? {}) as Record<string, any>
      date = dateOf(record['timestamp'], date)
      if (record['type'] === 'session_meta') {
        const isAgent = payload['source']?.subagent !== undefined || payload['source']?.internal !== undefined
        where = isAgent ? '' : `session in ${String(payload['cwd'] ?? '')} on ${host}`
        device = `${host}:${String(payload['cwd'] ?? '')}`
      }
      if (record['type'] === 'response_item' && where !== '') entries.push(...codexItem(payload, date, device))
    }
    return entries
  }
  return {
    key: `codex:${basename(path, '.jsonl')}`,
    name: basename(path, '.jsonl'),
    app: 'Codex',
    get where() {
      return where
    },
    read,
  }
}

const zipEntry = (zip: Buffer, name: string): Buffer | undefined => {
  let tail = zip.length - 22
  while (tail >= 0 && zip.readUInt32LE(tail) !== 0x06054b50) tail -= 1
  if (tail < 0) return undefined
  const isWide = tail >= 20 && zip.readUInt32LE(tail - 20) === 0x07064b50
  const wide = isWide ? Number(zip.readBigUInt64LE(tail - 12)) : 0
  const count = isWide ? Number(zip.readBigUInt64LE(wide + 32)) : zip.readUInt16LE(tail + 10)
  let at = isWide ? Number(zip.readBigUInt64LE(wide + 48)) : zip.readUInt32LE(tail + 16)
  for (let k = 0; k < count; k += 1) {
    const nameLength = zip.readUInt16LE(at + 28)
    const extraLength = zip.readUInt16LE(at + 30)
    const entry = zip.subarray(at + 46, at + 46 + nameLength).toString()
    const short = [zip.readUInt32LE(at + 20), zip.readUInt32LE(at + 42)]
    let extra = at + 46 + nameLength
    while (extra + 4 <= at + 46 + nameLength + extraLength && zip.readUInt16LE(extra) !== 1) extra += 4 + zip.readUInt16LE(extra + 2)
    const wanted = [zip.readUInt32LE(at + 24), ...short]
    let next = 0
    const [, packed, local] = wanted.map((value) => (value === 0xffffffff ? Number(zip.readBigUInt64LE(extra + 4 + 8 * next++)) : value)) as [number, number, number]
    if (entry === name || entry.endsWith(`/${name}`)) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
      const data = zip.subarray(start, start + packed)
      return zip.readUInt16LE(at + 10) === 8 ? inflateRawSync(data) : data
    }
    at += 46 + nameLength + extraLength + zip.readUInt16LE(at + 32)
  }
  return undefined
}

const claudeChat = (chat: Record<string, any>): Entry[] => {
  let date = dateOf(chat['created_at'], '')
  const calls = new Map<string, Block>()
  return (chat['chat_messages'] ?? []).flatMap((message: Record<string, any>) => {
    date = dateOf(message['created_at'], date)
    const role = message['sender'] === 'human' ? 'user' : 'assistant'
    const blocks: Block[] = Array.isArray(message['content']) ? message['content'] : [{ type: 'text', text: String(message['text'] ?? '') }]
    const files: Block[] = [...(message['attachments'] ?? []), ...(message['files'] ?? [])].map((file: any) => ({ type: 'text', text: `[file ${String(file.file_name)}]` }))
    for (const block of blocks) if (block.type === 'tool_use') calls.set(String(block['id']), block)
    return itemsOf({ role, content: [...blocks, ...files] }, '', (id) => calls.get(id), unnamed).map((item) => ({ kind: item.kind, text: item.text, date }))
  })
}

const chatgptChat = (chat: Record<string, any>): Entry[] => {
  const nodes: Record<string, any>[] = []
  for (let id = chat['current_node']; id; id = chat['mapping'][id]?.parent) nodes.unshift(chat['mapping'][id]?.message)
  let date = dateOf(chat['create_time'], '')
  return nodes.flatMap((message) => {
    const role = message?.author?.role
    const type = String(message?.content?.content_type)
    const kind: Kind | undefined = role === 'user' ? 'user' : role === 'assistant' ? (message.recipient === 'all' ? 'claude' : 'tool') : role === 'tool' ? 'echo' : undefined
    date = dateOf(message?.create_time, date)
    const isHidden = kind === undefined || message.metadata?.is_visually_hidden_from_conversation === true || type === 'thoughts' || type === 'reasoning_recap'
    return isHidden ? [] : entryOf(kind, (kind === 'tool' ? `${String(message.recipient)} ` : '') + partsText(message.content.parts ?? [message.content.text]), date)
  })
}

const exported = (path: string): Source[] => {
  const file = readFileSync(path)
  const json = file.subarray(0, 2).toString() === 'PK' ? zipEntry(file, 'conversations.json') : file
  if (json === undefined) throw new Error(`${path} holds no conversations.json.`)
  const chats = parsed(json.toString()) as unknown
  if (!Array.isArray(chats) || !chats.every((chat) => chat?.mapping !== undefined || Array.isArray(chat?.chat_messages))) throw new Error(`${path} is not a Claude or ChatGPT export.`)
  return chats.map((chat: Record<string, any>) => {
    const isChatgpt = chat['mapping'] !== undefined
    const title = String(chat['title'] ?? chat['name'] ?? '')
    const id = String(chat['id'] ?? chat['conversation_id'] ?? chat['uuid'] ?? `${title} ${String(chat['create_time'] ?? chat['created_at'])}`)
    return { key: `${isChatgpt ? 'chatgpt' : 'claude'}:${id}`, name: title || id, app: isChatgpt ? 'ChatGPT' : 'Claude', where: `chat "${title}"`, read: () => (isChatgpt ? chatgptChat(chat) : claudeChat(chat)) }
  })
}

const sessionFiles = (folder: string): string[] => {
  if (!existsSync(folder)) return []
  return (readdirSync(folder, { recursive: true }) as string[])
    .filter((path) => path.endsWith('.jsonl'))
    .map((path) => join(folder, path))
    .filter((path) => statSync(path).isFile())
}

const cmodJson = (args: readonly string[]): unknown => {
  const run = Bun.spawnSync(['cmod', ...args, '--json'])
  if (run.exitCode !== 0) throw new Error(run.stderr.toString().trim() || `cmod ${args.join(' ')} exited with ${run.exitCode}.`)
  return JSON.parse(run.stdout.toString())
}

export const cmod: Cmod = {
  device: () => cmodJson(['device']) as Device,
  sessions: () => cmodJson(['sessions', 'list', '--every-project']) as Listed[],
  messages: (session) => cmodJson(['sessions', 'read', 'messages', session]) as Message[],
}

export const sources = (exports: readonly string[], claude: Cmod = cmod, home = homedir(), environment = process.env): Source[] => {
  const device = claude.device()
  const codexHome = environment['CODEX_HOME'] ?? join(home, '.codex')
  return [
    ...claude.sessions().filter((session) => session.device.id === device.id).map((session) => listedSession(session, claude)),
    ...[join(codexHome, 'sessions'), join(codexHome, 'archived_sessions')].flatMap(sessionFiles).map((path) => codex(path, device.name)),
    ...exports.flatMap(exported),
  ]
}

export const noteOf = (source: Source, start: string): Entry => ({
  kind: 'note',
  text: `${source.app} ${source.where}, from ${new Date(start).toLocaleString('sv-SE').slice(0, 16)} (imported)`,
  date: start,
})

export const picked = (source: Source, want: Want, last: string | undefined): Entry[] => {
  if (source.lastAt !== undefined && (source.lastAt.slice(0, 10) < want.since || (last !== undefined && source.lastAt <= last))) return []
  const entries = source.read()
  if (source.where === '' || entries.length === 0) return []
  const fresh = entries.filter((entry) => (want.tools || SAYS.has(entry.kind)) && (entry.date ?? '') >= want.since && (last === undefined || (entry.date ?? '') > last))
  return fresh.length === 0 ? [] : [noteOf(source, entries[0]!.date ?? fresh[0]!.date!), ...fresh]
}

export const summaries = (total: number, sizes: readonly number[]): number => {
  let calls = 0
  let nodes = [...sizes]
  for (let at = total; nodes.length > 0; at = Math.floor(at / 2)) {
    calls += nodes.filter((bytes) => bytes > LINE_BYTES).length
    const line = (k: number): number => (k < 0 || nodes[k]! > LINE_BYTES ? LINE : nodes[k]!)
    const from = Math.floor(at / 2)
    nodes = Array.from({ length: Math.floor((at + nodes.length) / 2) - from }, (_, j) => line(2 * (from + j) - at) + 1 + line(2 * (from + j) + 1 - at))
  }
  return calls
}

export const sizeOf = (entry: Entry): number[] => pages(entry.text).map((page) => Buffer.byteLength(`${entry.kind}: ${page}`))

export class Imports {
  private readonly done: Record<string, string>

  constructor(
    private readonly chat: Chat,
    private readonly sessions: Sessions,
    private readonly path: string,
  ) {
    this.done = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>) : {}
  }

  state(): ImportState {
    return { done: this.done, logged: this.sessions.histories().filter((history) => !history.includes('/')), total: this.chat.total, waiting: this.chat.unbuiltCount(1) }
  }

  has(session: string): boolean {
    return Object.keys(this.done).some((key) => sessionOf(key) === session)
  }

  add(imported: readonly Imported[]): number {
    const logged = new Set(this.state().logged)
    const entries: Entry[] = []
    const lasts = new Map<string, string>()
    for (const { key, entries: given } of imported) {
      if (logged.has(sessionOf(key))) continue
      const last = this.done[key]
      const [note, ...rest] = given
      const fresh = rest.filter((entry) => last === undefined || (entry.date ?? '') > last)
      if (note === undefined || fresh.length === 0) continue
      entries.push(note, ...fresh)
      lasts.set(key, fresh.reduce((latest, entry) => ((entry.date ?? '') > latest ? entry.date! : latest), last ?? ''))
    }
    if (entries.length === 0) return 0
    const ids = this.chat.logImported(entries)
    for (const [key, last] of lasts) this.done[key] = last
    writeFileSync(`${this.path}.tmp`, JSON.stringify(this.done))
    renameSync(`${this.path}.tmp`, this.path)
    return ids.length
  }
}

const counted = (n: number): string => n.toLocaleString('en-US')

const USAGE = 'Usage: totalrecall import [--since <day>] [--tools] [--yes] [<export>…]'

export const HELP = `${USAGE}

Bring past chats into total recall: this computer's Claude Code and Codex sessions,
and each Claude or ChatGPT export you name, as its .zip or its conversations.json.
It lists what it found, and asks before it imports.

  --since <day>  Leave out what was said before a day, such as 2026-06-01.
  --tools        Bring in what Claude's tools did too, beside what was said.
  --yes          Import without the question.
  --help         Print this.`

export type ImportOptions = Want & { readonly isYes: boolean; readonly exports: readonly string[] }

const flagsOf = (args: readonly string[]) => {
  try {
    return parseArgs({ args: [...args], allowPositionals: true, options: { since: { type: 'string', default: '' }, tools: { type: 'boolean', default: false }, yes: { type: 'boolean', default: false } } })
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : String(error)}\n${USAGE}`)
  }
}

export const importOptions = (args: readonly string[]): ImportOptions => {
  const { values, positionals } = flagsOf(args)
  if (args.some((arg) => arg.startsWith('--since')) && !/^\d{4}-\d{2}-\d{2}$/.test(values.since)) throw new Error(`--since takes a day, such as 2026-06-01.\n${USAGE}`)
  const missing = positionals.find((path) => !existsSync(path))
  if (missing !== undefined) throw new Error(`There is no file named ${missing}.\n${USAGE}`)
  return { since: values.since, tools: values.tools, isYes: values.yes, exports: positionals }
}

export const runImport = async (
  { isYes, exports, ...want }: ImportOptions,
  post: (path: string, body: object) => Promise<unknown>,
  print: (line: string) => void,
  atWork: number,
  ask: ((question: string) => Promise<string>) | undefined,
  listed = sources,
): Promise<void> => {
  const state = (await post('/imported', {})) as ImportState
  const logged = new Set(state.logged)
  const found = listed(exports)
  const unread: string[] = []
  const read = (source: Source): Entry[] => {
    try {
      return picked(source, want, state.done[source.key])
    } catch (error) {
      unread.push(`Left out ${source.name}: ${error instanceof Error ? error.message : String(error)}`)
      return []
    }
  }
  const apps = new Map<string, { sessions: number; messages: number }>()
  const wanted: { source: Source; start: string }[] = []
  const sizes: number[] = []
  let skipped = 0
  found.forEach((source, k) => {
    if (process.stderr.isTTY) process.stderr.write(`\rReading session ${counted(k + 1)} of ${counted(found.length)}…`)
    if (logged.has(sessionOf(source.key))) {
      skipped += 1
      return
    }
    const entries = read(source)
    if (entries.length === 0) return
    const app = apps.get(source.app) ?? { sessions: 0, messages: 0 }
    apps.set(source.app, { sessions: app.sessions + 1, messages: app.messages + entries.length - 1 })
    wanted.push({ source, start: entries[0]!.date ?? '' })
    sizes.push(...entries.flatMap(sizeOf))
  })
  if (process.stderr.isTTY) process.stderr.write('\n')
  for (const [app, { sessions, messages }] of apps) print(`${app}: ${counted(sessions)} sessions, ${counted(messages)} new messages`)
  if (skipped > 0) print(`Left out: ${counted(skipped)} sessions total recall logged as they ran.`)
  for (const line of unread.splice(0)) print(line)
  if (state.waiting > 0) print(`${counted(state.waiting)} messages imported before still wait for their summaries.`)
  if (wanted.length === 0) {
    print('Nothing new to import.')
    return
  }
  print(`About ${counted(summaries(state.total, sizes))} summaries for the compactor, ${atWork} at once. Turns never wait on them.`)
  if (!isYes && ask === undefined) {
    print('Nothing imported yet. Add --yes to import them.')
    return
  }
  if (!isYes && !/^(y|yes)?$/i.test((await ask!('Do you want to import them? [Y/n] ')).trim())) {
    print('Nothing imported.')
    return
  }
  wanted.sort((a, b) => a.start.localeCompare(b.start))
  let part: Imported[] = []
  let bytes = 0
  let sent = 0
  const send = async (): Promise<void> => {
    if (part.length === 0) return
    sent += ((await post('/import', { sessions: part })) as { messages: number }).messages
    part = []
    bytes = 0
    if (process.stderr.isTTY) process.stderr.write(`\rImported ${counted(sent)} messages…`)
  }
  for (const { source } of wanted) {
    const entries = read(source)
    if (entries.length === 0) continue
    part.push({ key: source.key, entries })
    bytes += Buffer.byteLength(JSON.stringify(entries))
    if (bytes >= PART) await send()
  }
  await send()
  if (process.stderr.isTTY) process.stderr.write('\n')
  for (const line of unread) print(line)
  print(`Imported ${counted(sent)} messages. Their summaries run in the background.`)
}
