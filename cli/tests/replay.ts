import { expect, setSystemTime } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chat, type Entry as Imported } from '../src/chat.ts'
import { Compactor } from '../src/compactor.ts'
import type { Model } from '../src/folds.ts'
import { Filter, OWN_TOOLS, type Speaker, type Tool } from '../src/filter.ts'
import type { ApiMessage } from '../src/history.ts'
import type { Block } from '../src/pool.ts'
import { Senders } from '../src/senders.ts'
import { Sessions } from '../src/sessions.ts'

type Entry = { from: number; until: number; ttl: number }
type Use = { read: number; write: number; input: number; n: number }
type Uses = Record<'turn' | 'compaction', Use>
type Step = { tool: string; echo: string; echoMs: number }
type Turn = { at: number; prompt: string; steps: Step[]; reply: string }
type Body = { model: string; tools?: unknown; thinking?: unknown; output_config?: unknown; system?: Block[]; messages: ApiMessage[]; cache_control?: unknown }

const LOOK = 20
const FIRST = 1500
const TTL: Record<string, number> = { '5m': 300e3, '1h': 3600e3 }
const DEVICE = 'mac:/work'
const HEADERS = { 'x-claude-code-session-id': 's1', 'anthropic-beta': 'inline-tools-2026-09-15' }
const DEFERRED: Tool = { name: 'mcp__inbox__propose', description: 'Files a proposal.', input_schema: { type: 'object', description: 's'.repeat(30_000) }, defer_loading: true }
const TOOLS: Tool[] = [
  { name: 'Bash', description: 'Runs a command.', input_schema: { type: 'object' } },
  { name: OWN_TOOLS.zoom, description: 'zoom', input_schema: { type: 'object' } },
  DEFERRED,
]
const systemWith = (prompt: string): Block[] => [
  { type: 'text', text: 'x-anthropic-billing-header: cc_version=2.1.325; cc_entrypoint=cli;' },
  { type: 'text', text: "You are Claude Code, Anthropic's official CLI for Claude.", cache_control: { type: 'ephemeral', ttl: '1h' } },
  { type: 'text', text: prompt, cache_control: { type: 'ephemeral', ttl: '1h' } },
]
const PROMPT = `Claude Code's own prompt. ${'p'.repeat(20_000)}`
export const CONTEXT: Block = { type: 'text', text: `<system-reminder>\nContents of /work/CLAUDE.md (project instructions, checked into the codebase):\n\n${'i'.repeat(30_000)}\n</system-reminder>` }
const NOTE: Block = { type: 'text', text: '<system-reminder>\nNote from the cmod plugin, not from the user:\n<cmod_mod>\nAs of 2026-10-01T00:00:00.000Z, this session runs on mac.\n</cmod_mod>\n</system-reminder>' }
const STARTUP: ApiMessage = { role: 'system', content: [{ type: 'text', text: `SessionStart:startup hook success: ${'s'.repeat(80_000)}` }] }

export let now = Date.UTC(2026, 9, 1)
let seed = 1
const queue: { at: number; go: () => void }[] = []

const rand = (): number => {
  seed = (seed * 48271) % 2147483647
  return seed / 2147483647
}

const span = (a: number, b: number): number => a * (b / a) ** rand()

const text = (a: number, b: number): string => randomBytes(Math.ceil(span(a, b) * 0.75)).toString('base64')

export const later = (ms: number, go: () => void): void => {
  const at = now + ms
  const k = queue.findIndex((event) => event.at > at)
  queue.splice(k < 0 ? queue.length : k, 0, { at, go })
}

const after = (ms: number): Promise<void> => new Promise((resolve) => later(ms, resolve))

const drain = async (): Promise<void> => {
  while (queue.length > 0) {
    const event = queue.shift()!
    now = Math.max(now, event.at)
    setSystemTime(new Date(now))
    event.go()
    for (let k = 0; k < 8; k += 1) await new Promise((resolve) => setImmediate(resolve))
  }
}

export const settle = async (): Promise<void> => {
  setSystemTime(new Date(now))
  for (let idle = 0; idle < 4; idle = queue.length > 0 ? 0 : idle + 1) {
    await drain()
    await new Promise((resolve) => setImmediate(resolve))
  }
}

type Node = { size: number; entry?: Entry; next: Map<string, Node> }

const childOf = (node: Node, key: string, size: () => number): Node => {
  const found = node.next.get(key)
  if (found !== undefined) return found
  const added: Node = { size: size(), next: new Map() }
  node.next.set(key, added)
  return added
}

const isText = (block: object): boolean => Object.keys(block).length === 3 && 'text' in block && 'type' in block && 'role' in block

const ttlOf = (mark: unknown): number => TTL[(mark as { ttl?: string }).ttl ?? '5m']!

const cached = (): ((body: Body) => Use) => {
  const root: Node = { size: 0, next: new Map() }
  return (body) => {
    const tools = (body.tools ?? []) as Tool[]
    const listed = tools.filter((tool) => tool['defer_loading'] !== true)
    const head = JSON.stringify([body.model, listed, body.thinking, body.output_config])
    const definition = new Map(tools.map((tool) => [tool.name, JSON.stringify(tool).length]))
    const loaded = (block: Block): number => {
      const parts = block.type === 'tool_addition' ? [block['tool'] as Block] : Array.isArray(block['content']) ? (block['content'] as Block[]).filter((part) => part.type === 'tool_reference') : []
      return parts.reduce((size, part) => size + (definition.get(String(part['name'] ?? part['tool_name'])) ?? 0), 0)
    }
    const shown = listed.reduce((size, tool) => size + JSON.stringify(tool).length, 0)
    const blocks: Block[] = [...(body.system ?? []), ...body.messages.flatMap((message) => (message.content as Block[]).map((block) => ({ ...block, role: message.role })))]
    const marks = blocks.flatMap((block, k) => (block['cache_control'] !== undefined ? [{ k, ttl: ttlOf(block['cache_control']) }] : []))
    if (body.cache_control !== undefined) marks.push({ k: blocks.length - 1, ttl: ttlOf(body.cache_control) })
    expect(marks.length).toBeLessThanOrEqual(4)
    const path: Node[] = []
    const ends: number[] = []
    let node = childOf(root, head, () => 0)
    for (const { cache_control: _mark, ...block } of blocks) {
      node = childOf(node, isText(block) ? `${block['role']} ${block['text']}` : JSON.stringify(block), () => JSON.stringify(block).length)
      path.push(node)
      ends.push((ends.at(-1) ?? shown) + node.size + loaded(block as Block))
    }
    const live = (k: number): boolean => {
      const entry = path[k]!.entry
      return entry !== undefined && entry.from <= now && entry.until >= now
    }
    let hit = -1
    for (const { k: mark } of marks) {
      for (let k = mark; k > mark - LOOK && k >= 0; k -= 1) {
        if (live(k)) {
          hit = Math.max(hit, k)
          break
        }
      }
    }
    if (hit >= 0) {
      const entry = path[hit]!.entry!
      entry.until = now + entry.ttl
    }
    for (const { k, ttl } of marks) {
      if (k > hit && !live(k)) path[k]!.entry = { from: now + FIRST, until: now + ttl, ttl }
    }
    const read = hit < 0 ? 0 : ends[hit]!
    const last = Math.max(-1, ...marks.map(({ k }) => k))
    const write = Math.max(0, (last < 0 ? 0 : ends[last]!) - read)
    return { read, write, input: ends.at(-1)! - read - write, n: 1 }
  }
}

const count = (use: Use, into: Use, uncacheable = 0): void => {
  for (const key of ['read', 'write', 'input', 'n'] as const) into[key] += use[key]
  into.input -= uncacheable
}

const tokens = (characters: number): number => Math.round(characters / 4)

const usageOf = ({ read, write, input }: Use): object => ({  input_tokens: tokens(input), cache_creation_input_tokens: tokens(write), cache_read_input_tokens: tokens(read) })

const events = (block: Block, stop: string, use?: Use): object[] => [
  { type: 'message_start', message: { id: 'm', role: 'assistant', content: [], ...(use === undefined ? {} : { usage: usageOf(use) }) } },
  { type: 'content_block_start', index: 0, content_block: block.type === 'tool_use' ? { ...block, input: {} } : { type: 'text', text: '' } },
  block.type === 'tool_use'
    ? { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block['input']) } }
    : { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: block['text'] } },
  { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: stop } },
  { type: 'message_stop' },
]

const taskSize = (messages: ApiMessage[]): number => {
  const content = messages[0]!.content as Block[]
  const close = content.findIndex((block) => String(block['text'] ?? '').endsWith('</chat>'))
  return content.slice(close + 1).reduce((size, { cache_control: _mark, ...block }) => size + JSON.stringify({ ...block, role: 'user' }).length, 0)
}

export const replay = () => {
  const folder = mkdtempSync(join(tmpdir(), 'totalrecall-cache-'))
  const uses: Uses = { turn: { read: 0, write: 0, input: 0, n: 0 }, compaction: { read: 0, write: 0, input: 0, n: 0 } }
  const anthropic = cached()
  const model: Model = async (fold) => {
    const body: Body = {
      model: 'haiku',
      thinking: fold.thinking,
      output_config: { effort: fold.effort },
      system: [{ type: 'text', text: "You are Claude Code, Anthropic's official CLI for Claude." }, ...fold.system.map(({ text, cache }) => ({ type: 'text', text, ...(cache === undefined ? {} : { cache_control: { type: 'ephemeral' } }) }))],
      messages: [{ role: 'user', content: [...fold.content] }],
    }
    count(anthropic(body), uses.compaction, taskSize(body.messages))
    const isRetry = fold.content.some((block) => String(block['text'] ?? '').startsWith('Too long:'))
    const line = `user: ${'x'.repeat(!isRetry && rand() < 0.25 ? 600 : 120 + Math.floor(rand() * 330))}`
    await after(span(3000, 9000))
    return { isAnswered: true, text: line }
  }
  const chat = new Chat(join(folder, 'chat'))
  const compactor = new Compactor(chat, model, (ms) => after(ms))
  chat.listen(compactor)
  const filter = new Filter(chat, compactor, new Sessions(join(folder, 'sessions')), new Senders(async (args) => { throw new Error(`no cmod in this test: ${args.join(' ')}`) }))
  const history: ApiMessage[] = []
  const asked: { messages: number; use: Use }[] = []
  let isCounted = false
  let requests = 0

  const claudeCode = (messages: ApiMessage[], prompt = PROMPT): Body => ({
    model: 'claude-opus-5-5',
    system: systemWith(prompt),
    tools: TOOLS,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'high' },
    messages: messages.map((message, index) =>
      index === messages.length - 1
        ? { ...message, content: (message.content as Block[]).map((block, k, all) => (k === all.length - 1 ? { ...block, cache_control: { type: 'ephemeral', ttl: '1h' } } : block)) }
        : message,
    ),
  })

  const ask = async (messages: ApiMessage[], block: Block): Promise<void> => {
    const id = `r${(requests += 1)}`
    const body = claudeCode(messages)
    const answer = await filter.request(DEVICE, { id, path: '/v1/messages', headers: HEADERS, body: { ...body, max_tokens: 64_000, stream: true } })
    const sent = (answer.body ?? body) as Body
    const use = anthropic(sent)
    asked.push({ messages: sent.messages.length, use: { ...use } })
    count(use, uses.turn)
    const all = events(block, block.type === 'tool_use' ? 'tool_use' : 'end_turn', isCounted ? use : undefined)
    await after(span(3000, 9000))
    all.forEach((event, index) => filter.response({ id, body: event, endOfStream: index === all.length - 1 }))
  }

  const turn = async ({ prompt, steps, reply }: Turn): Promise<void> => {
    const isFirst = history.length === 0
    const opening: ApiMessage = { role: 'user', content: isFirst ? [NOTE, CONTEXT, { type: 'text', text: prompt }] : [{ type: 'text', text: prompt }] }
    const done: ApiMessage[] = isFirst ? [STARTUP] : []
    if (isFirst) {
      const search: Block = { type: 'tool_use', id: 'search', name: 'ToolSearch', input: { query: 'inbox' } }
      await ask([opening, ...done], search)
      done.push({ role: 'assistant', content: [search] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'search', content: [{ type: 'tool_reference', tool_name: DEFERRED.name }] }] })
    }
    for (const [k, step] of steps.entries()) {
      const call: Block = { type: 'tool_use', id: `t${requests}-${k}`, name: 'Bash', input: { command: step.tool } }
      await ask([...history, opening, ...done], call)
      await after(step.echoMs)
      done.push({ role: 'assistant', content: [call] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: call['id'], content: step.echo }] })
    }
    const answer: Block = { type: 'text', text: reply }
    await ask([...history, opening, ...done], answer)
    history.push(opening, ...done, { role: 'assistant', content: [answer] })
  }

  const converse = async (messages: number): Promise<void> => {
    let turns = Promise.resolve()
    for (const each of synthetic(messages)) later(each.at, () => (turns = turns.then(() => turn(each))))
    await settle()
    await turns
  }

  const work = async (steps: number): Promise<void> => {
    isCounted = true
    const asked = turn({ at: 0, prompt: text(40, 1500), steps: Array.from({ length: steps }, () => ({ tool: text(80, 600), echo: text(25_000, 30_000), echoMs: span(1e3, 6e3) })), reply: text(100, 2500) })
    await settle()
    await asked
  }

  const send = async (session: string, messages: ApiMessage[], speaker: Speaker = {}, prompt = PROMPT): Promise<Use> => {
    const answer = await filter.request(DEVICE, { id: `r${(requests += 1)}`, path: '/v1/messages', headers: { ...HEADERS, 'x-claude-code-session-id': session }, body: { ...claudeCode(messages, prompt), stream: true } }, speaker)
    const use = anthropic(answer.body as Body)
    await after(5000)
    return use
  }

  const branch = (name: string, prompt = PROMPT): Promise<Use> => {
    const status: Block = { type: 'text', text: `<system-reminder>\n# gitStatus\nOn branch ${name}\n</system-reminder>` }
    return send(name, [{ role: 'user', content: [status, CONTEXT, { type: 'text', text: `Start ${name}.` }] }], { isBranched: true, ...(name === 'main' ? {} : { copyOf: 'main' }) }, prompt)
  }

  return { chat, uses, asked, converse, work, send, branch }
}

const synthetic = (messages: number): Turn[] => {
  const turns: Turn[] = []
  let at = 0
  let total = 0
  while (total < messages) {
    at += span(20e3, 240e3)
    const steps = Array.from({ length: Math.floor(rand() * 7) }, () => ({ tool: text(80, 600), echo: text(40, 8000), echoMs: span(1e3, 6e3) }))
    turns.push({ at, prompt: text(40, 1500), steps, reply: text(100, 2500) })
    total += 2 + 2 * steps.length
  }
  return turns
}

export const imported = (messages: number): Imported[] =>
  Array.from({ length: messages }, (_, k) => {
    const kind = (['user', 'claude', 'tool', 'echo'] as const)[k % 4]!
    return { kind, text: kind === 'echo' ? text(40, 8000) : text(40, 1500), date: new Date(Date.UTC(2026, 5, 1) + k * 60e3).toISOString() }
  })

export const share = (use: Use): number => use.read / (use.read + use.write + use.input)
export const written = (use: Use): number => use.write / (use.read + use.write + use.input)
export const report = (uses: Uses): string =>
  Object.entries(uses)
    .filter(([, use]) => use.n > 0)
    .map(([kind, use]) => `${kind}: ${use.n} requests, ${(100 * share(use)).toFixed(1)}% read, ${(100 * written(use)).toFixed(1)}% written`)
    .join('; ')
