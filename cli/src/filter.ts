import type { Branches } from './branches.ts'
import type { Chat } from './chat.ts'
import type { Compactor } from './compactor.ts'
import { Diagnostics, type Asked } from './diagnostics.ts'
import { blocksOf, instructionsAt, isCompaction, isContext, itemsOf, opensContext, saidText, senderName, turnStart, type ApiMessage, type Item, type Sender } from './history.ts'
import { areSame, arranged, listsOf, reminder, rulesOf, sentBefore, toolsRun, type Rules, type Shared } from './instructions.ts'
import { LISTS, type List } from './lists.ts'
import { Accumulator, type Block, type StreamEvent } from './pool.ts'
import { SYSTEM } from './prompt.ts'
import { CACHE, chatBlocks, mark, markedEnd, unmarked, type CacheMark, type Place } from './render.ts'
import type { Senders } from './senders.ts'
import type { Sessions } from './sessions.ts'
import type { Tally } from './tally.ts'
import type { Front, Note, OpenTurn } from './turn.ts'
import type { FilteredRequest, FilteredResponse, FoldUsage, RequestAnswer } from '../../src/protocol.ts'

export const PLUGIN = 'totalrecall'
export const OWN_TOOLS = { zoom: `mcp__${PLUGIN}__zoom`, date: `mcp__${PLUGIN}__date` } as const
const MESSAGES = '/v1/messages'
const COUNT_TOKENS = '/v1/messages/count_tokens'
const STATE_BLOCKS = new Set(['tool_addition', 'tool_removal'])

export type Speaker = { readonly agent?: string; readonly isBranched?: boolean; readonly copyOf?: string }
const CACHE_KEY = 'x-oneclaude-cache-key'

export type Tool = { name: string; cache_control?: unknown; [field: string]: unknown }
export type Body = { system?: string | Block[]; tools?: Tool[]; messages?: ApiMessage[]; metadata?: unknown; [field: string]: unknown }
type Pending = { readonly history: string; readonly device: string; readonly reply: Accumulator; readonly at: number; readonly turn: OpenTurn | undefined; readonly asked: Asked | undefined; usage?: FoldUsage | undefined }
type ReplyEvent = StreamEvent & { content?: Block[]; usage?: FoldUsage; message?: { usage?: FoldUsage } }
type Span = { readonly from: number; readonly to: number }

const hasBranches = (speaker: Speaker | undefined): boolean => speaker?.isBranched === true || speaker?.copyOf !== undefined

const isOwn = (tool: unknown): boolean => tool === OWN_TOOLS.zoom || tool === OWN_TOOLS.date

const isOwnAddition = (block: Block): boolean => {
  if (block.type !== 'tool_addition') return false
  const tool = block['tool'] as { definition?: Block; name?: string } | undefined
  return isOwn(tool?.definition?.['name'] ?? tool?.name)
}

const AUTO_MEMORY = [
  /\n# Memory\n\n[^\n]*`[^`\n]*\/memory\/`[\s\S]*?(?=\n# |(?![\s\S]))/,
  /\n\nContents of [^\n]* \(user's auto-memory, persists across conversations\):\n[\s\S]*?(?=\n\nContents of |\n<\/system-reminder>|(?![\s\S]))/,
]

const withoutAutoMemory = (block: Block): Block =>
  block.type === 'text' ? { ...block, text: AUTO_MEMORY.reduce((text, part) => text.replace(part, ''), String(block['text'])) } : block

const promptOf = (system: string | Block[] | undefined): { readonly opening: Block[]; readonly own: Block[] } => {
  const blocks = (typeof system === 'string' ? [{ type: 'text', text: system }] : (system ?? [])).map(unmarked).map(withoutAutoMemory)
  const named = blocks.findIndex((block) => /^You are (Claude Code|a Claude agent)/.test(String(block['text'] ?? '')))
  const at = named !== -1 ? named + 1 : blocks.findIndex((block) => String(block['text'] ?? '').startsWith('x-anthropic-billing-header')) + 1
  return { opening: blocks.slice(0, at), own: blocks.slice(at) }
}

const loadedTools = (block: Block): Block[] => {
  const content = block['content']
  if (!Array.isArray(content)) return []
  return (content as Block[])
    .filter((part) => part.type === 'tool_reference')
    .map((part) => ({ type: 'tool_addition', tool: { type: 'tool_reference', name: part['tool_name'] ?? part['name'] } }))
}

const shown = ({ cache_control: _marked, defer_loading: _deferred, ...tool }: Tool): Tool => tool as Tool

const stateOf = (messages: readonly ApiMessage[], at: number, start: number): Block[] =>
  messages.flatMap((message, index) =>
    index !== at && (index < start || (index === at + 1 && message.role === 'system')) ? blocksOf(message).flatMap((block) => (STATE_BLOCKS.has(block.type) ? [block] : block.type === 'tool_result' ? loadedTools(block) : [])) : [],
  )

const loadsOf = (request: Body, changes: readonly Block[]): Map<string, Tool | undefined> => {
  const loads = new Map<string, Tool | undefined>()
  for (const change of changes) {
    const named = change['tool'] as { definition?: Tool; name?: string } | undefined
    const name = named?.definition?.name ?? named?.name
    if (name === undefined) continue
    const tool = named?.definition ?? loads.get(name) ?? request.tools!.find((each) => each.name === name)
    if (change.type === 'tool_removal') loads.set(name, undefined)
    else if (tool === undefined) loads.delete(name)
    else loads.set(name, shown(tool))
  }
  return loads
}

const toolsWith = (request: Body, loads: ReadonlyMap<string, Tool | undefined>, loaded: readonly Tool[]): Tool[] => {
  const isTaken = (name: string): boolean => loads.has(name) && loads.get(name) === undefined
  const behind = loaded.filter(({ name }) => !isTaken(name))
  const names = new Set(behind.map(({ name }) => name))
  const ahead = request.tools!.filter(({ name }) => !names.has(name)).map(({ cache_control: _marked, ...tool }) => ({ ...tool, ...(isTaken(tool.name) ? { defer_loading: true } : {}) }) as Tool)
  return [...ahead, ...behind]
}

const instructionsOf = (messages: readonly ApiMessage[], at: number): Block[] => {
  const preamble = messages[at + 1]?.role === 'system' ? blocksOf(messages[at + 1]!) : []
  return [...blocksOf(messages[at]!).filter(isContext).map(withoutAutoMemory), ...preamble.filter((block) => !STATE_BLOCKS.has(block.type))]
}

const cacheOf = (request: Body): CacheMark => {
  const blocks = [...(typeof request.system === 'string' ? [] : (request.system ?? [])), ...(request.messages ?? []).flatMap(blocksOf)]
  return (blocks.find((block) => block['cache_control'] !== undefined)?.['cache_control'] as CacheMark | undefined) ?? CACHE
}

const afterAnswers = <M extends { readonly role: string }>(messages: readonly M[], answers: number): M => {
  let seen = 0
  for (const message of messages) {
    if (message.role === 'assistant') seen += 1
    else if (seen === answers) return message
  }
  return messages.at(-1)!
}

const joined = (messages: ApiMessage[]): ApiMessage[] => {
  const out: (ApiMessage & { content: Block[] })[] = []
  for (const message of messages) {
    const previous = out.at(-1)
    if (previous !== undefined && previous.role === message.role && message.role !== 'assistant') previous.content.push(...blocksOf(message))
    else out.push({ ...message, content: [...blocksOf(message)] })
  }
  return out
}

const isFirstStep = (messages: readonly ApiMessage[]): boolean => !messages.slice(turnStart(messages) + 1).some((message) => message.role === 'assistant')

type Held<T> = { readonly value: T; readonly last: T; readonly turns: number }

const OWN_PROMPT = "This is this session's own system prompt, whole. It replaces Claude Code's system prompt before the chat, which another session of this agent sent:"
const LATE = 'These messages reached this session earlier, and the chat logged them only now. What followed them is above, so check there before you act on one:'
const RULES_MOVE_AFTER = 2
const LIST_MOVES_AFTER = 5

const isEqual = (one: unknown, other: unknown): boolean => JSON.stringify(one) === JSON.stringify(other)

const held = <T>(kept: Held<T> | undefined, mine: T, after: number, same: (one: T, other: T) => boolean): Held<T> => {
  const turns = kept !== undefined && same(kept.last, mine) ? kept.turns + 1 : 1
  return { value: kept === undefined || (turns >= after && !same(kept.value, mine)) ? mine : kept.value, last: mine, turns }
}

export class Filter {
  private readonly pending = new Map<string, Pending>()
  private readonly turns = new Map<string, OpenTurn>()
  private readonly sharedPrompts = new Map<string, Held<readonly Block[]>>()
  private readonly sharedRules = new Map<string, Held<Rules>>()
  private readonly sharedLists = new Map<string, Map<List, Held<string>>>()
  private readonly loaded = new Map<string, Map<string, Held<Tool>>>()
  private readonly inherited = new Map<string, number>()
  private readonly unlisted = new Set<string>()
  private readonly joining = new Map<string, Span>()
  private readonly passing = new Set<string>()
  private readonly speakers = new Map<string, Speaker>()
  private readonly requested = new Map<string, { readonly computer: string; readonly at: number; readonly previous?: number }>()
  private readonly answering = new Map<string, Promise<unknown>>()
  private readonly diagnostics: Diagnostics

  constructor(
    private readonly chat: Chat,
    private readonly compactor: Compactor,
    private readonly sessions: Sessions,
    private readonly senders: Senders,
    private readonly wasImported: (session: string) => boolean = () => false,
    private readonly branches?: Branches,
    private readonly tally?: Tally,
  ) {
    this.diagnostics = new Diagnostics(sessions)
  }

  async request(device: string, filtered: FilteredRequest, speaker: Speaker = {}): Promise<RequestAnswer> {
    const session = filtered.headers['x-claude-code-session-id']
    const agent = filtered.headers['x-claude-code-agent-id']
    const isMain = session !== undefined && (agent === undefined || agent === 'main')
    const answering = this.answer(device, filtered, speaker)
    if (isMain && filtered.path === MESSAGES) this.answering.set(session, answering)
    const answer = await answering.finally(() => {
      if (isMain && this.answering.get(session) === answering) this.answering.delete(session)
    })
    if (!isMain || !hasBranches(speaker)) return answer
    return { ...answer, headers: { ...answer.headers, [CACHE_KEY]: `totalrecall-${speaker.copyOf ?? session}` } }
  }

  private async answer(device: string, { id, path, headers, body }: FilteredRequest, speaker: Speaker): Promise<RequestAnswer> {
    const session = headers['x-claude-code-session-id']
    const request = body as Body
    if (session === undefined || !Array.isArray(request.messages) || request.messages.length === 0) return {}
    const agent = headers['x-claude-code-agent-id']
    if (agent !== undefined && agent !== 'main') return {}
    const isCompacting = path === MESSAGES && isCompaction(request.messages)
    if (!isCompacting && request.tools?.some((tool) => 'input_schema' in tool) !== true) return {}
    const history = session
    this.speakers.set(session, speaker)
    if (speaker.copyOf !== undefined && this.sessions.keys(session).length === 0) this.sessions.keep(session, this.sessions.keys(speaker.copyOf), 0)
    if (path === MESSAGES) this.requested.set(history, { computer: device.slice(0, device.indexOf(':')), at: Date.now(), ...(this.requested.has(history) ? { previous: this.requested.get(history)!.at } : {}) })
    if (isCompacting) {
      const items = this.itemsIn(device, request.messages).flat()
      await this.logFrom(history, items, this.matched(history, items))
      return {}
    }
    if (path === COUNT_TOKENS) {
      const turn = this.turns.get(history)
      return this.passing.has(history) ? {} : { body: this.rewrite(request, turn?.view ?? this.chat.rendered(), device, speaker.agent, turn?.branches ?? '', turn?.notes ?? [], history, turn?.front) }
    }
    if (path !== MESSAGES) return {}
    const turn = await this.ingest(history, device, request.messages)
    const pending = { history, device, reply: new Accumulator(), at: this.sessions.keys(history).length, turn }
    const asked = (sent: Body): Asked | undefined => this.diagnostics.asked(this.source(history), sent, isFirstStep(request.messages!), turn === undefined)
    if (turn === undefined) {
      this.pending.set(id, { ...pending, asked: asked(request) })
      return {}
    }
    turn.front ??= this.front(history, request)
    const rewritten = this.rewrite(request, turn.view, device, speaker.agent, turn.branches, this.opened(history, turn), history, turn.front)
    if (this.turns.get(history) === turn && turn.savedNotes !== turn.notes.length) {
      turn.savedNotes = turn.notes.length
      this.sessions.keepTurn(history, turn)
    }
    this.pending.set(id, { ...pending, asked: asked(rewritten) })
    return { body: rewritten }
  }

  async response({ id, body, endOfStream }: FilteredResponse): Promise<void> {
    const pending = this.pending.get(id)
    if (pending === undefined) return
    for (const event of (Array.isArray(body) ? body : [body]) as ReplyEvent[]) {
      if (event.type === 'message_start') pending.usage = event.message?.usage
      if (event.type === 'message') pending.usage = event.usage
      if (event.type === 'message' && Array.isArray(event.content)) {
        for (const block of event.content) pending.reply.add({ type: 'content_block_start', index: pending.reply.content.length, content_block: block })
      } else {
        pending.reply.add(event)
      }
    }
    if (!endOfStream) return
    this.pending.delete(id)
    this.tally?.add('turns', pending.usage)
    const missed = this.diagnostics.missed(pending.history, pending.asked, pending.usage)
    if (missed !== undefined) console.error(missed)
    for (let next = this.answering.get(pending.history); next !== undefined; next = this.answering.get(pending.history)) await next.catch(() => undefined)
    this.logReply(pending)
  }

  strip({ body }: FilteredRequest): RequestAnswer {
    const request = body as Body
    if (!Array.isArray(request.messages)) return {}
    const tools = request.tools?.filter((tool) => !isOwn(tool['name']))
    const messages = request.messages
      .map((message) => ({ role: message.role, content: blocksOf(message).filter((block) => !isOwnAddition(block)) }))
      .filter((message) => message.content.length > 0)
    const changed = tools?.length !== request.tools?.length || messages.length !== request.messages.length || messages.some((message, index) => message.content.length !== blocksOf(request.messages![index]!).length)
    return changed ? { body: { ...request, ...(tools === undefined ? {} : { tools }), messages } } : {}
  }

  private write(history: string, item: Pick<Item, 'kind' | 'text' | 'images'>): void {
    const { agent, isBranched, copyOf } = this.speakers.get(history) ?? {}
    if (isBranched === true && this.branches !== undefined) this.branches.add(history, { kind: item.kind, text: item.text, images: item.images, ...(agent === undefined ? {} : { agent }) }, new Date(), copyOf)
    else this.chat.log(item.kind, item.text, item.images, agent)
  }

  private log(history: string, item: Item): void {
    this.write(history, item)
    this.sessions.log(this.source(history), item.key)
  }

  private source(history: string): string {
    return this.speakers.get(history)?.copyOf ?? history
  }

  private async logFrom(history: string, items: readonly Item[], from: number, turnAt = items.length, isLaterRequest = false): Promise<void> {
    const fresh = await Promise.all(items.slice(from).map((item) => this.named(history, item)))
    if (from < items.length && this.matched(history, items) === items.length) return
    const recorded = this.sessions.keys(history).slice(from)
    const isRebuilt = recorded.length > 0
    const logged = this.sessions.logged(this.source(history))
    const isHeld = fresh.map(({ key }, index) => {
      const at = recorded.indexOf(key)
      if (at !== -1) recorded.splice(at, 1)
      return isRebuilt && (from + index < turnAt ? logged.has(key) : isLaterRequest && at !== -1)
    })
    const lastHeld = isHeld.lastIndexOf(true)
    const firstLate = isHeld.findIndex((held, index) => !held && index < lastHeld)
    fresh.forEach((item, index) => {
      if (index === firstLate) this.write(history, { kind: 'note', text: LATE, images: [] })
      if (!isHeld[index]) this.log(history, item)
    })
    this.sessions.keep(history, fresh.map((item) => item.key), from)
  }

  private async named(history: string, item: Item): Promise<Item> {
    if (item.said === undefined) return item
    const names = await Promise.all(item.said.map(({ sender }) => this.nameOf(history, sender)))
    return { ...item, text: saidText(item.said, names) }
  }

  private async nameOf(history: string, sender: Sender): Promise<string> {
    const request = this.requested.get(history)
    try {
      if (sender.pid !== undefined && request !== undefined) return (await this.senders.ofProcess(request.computer, sender.pid, request.previous)) ?? senderName(sender)
      if (sender.session !== undefined) return await this.senders.ofSession(sender.session, sender.agent)
    } catch (error) {
      console.error(`totalrecall: could not name the agent that sent a message to ${history}: ${error instanceof Error ? error.message : String(error)}`)
    }
    return senderName(sender)
  }

  private matched(history: string, items: readonly Item[]): number {
    const kept = this.sessions.keys(history)
    let same = 0
    while (same < items.length && same < kept.length && items[same]!.key === kept[same]) same += 1
    return same
  }

  private itemsIn(device: string, messages: readonly ApiMessage[]): Item[][] {
    const calls = new Map<string, Block>()
    for (const message of messages) {
      if (message.role !== 'assistant') continue
      for (const block of blocksOf(message)) if (block.type === 'tool_use') calls.set(String(block['id']), block)
    }
    return messages.map((message) => itemsOf(message, device, (id) => calls.get(id), this.chat))
  }

  private logReply(pending: Pending): void {
    const isLast = !pending.reply.content.some((block) => block.type === 'tool_use')
    if (isLast && pending.turn !== undefined && this.turns.get(pending.history) === pending.turn) this.sessions.keepTurn(pending.history, undefined)
    const items = itemsOf({ role: 'assistant', content: pending.reply.content }, pending.device, () => undefined, this.chat)
    const kept = this.sessions.keys(pending.history)
    if (items.every((item, index) => kept[pending.at + index] === item.key)) return
    for (const item of items) this.log(pending.history, item)
    this.sessions.keep(pending.history, items.map((item) => item.key), kept.length)
    if (isLast) this.branches?.land(pending.history)
  }

  private async ingest(history: string, device: string, messages: ApiMessage[]): Promise<OpenTurn | undefined> {
    const start = turnStart(messages)
    const items = this.itemsIn(device, messages)
    const before = items.slice(0, start).flat()
    const all = [...before, ...items.slice(start).flat()]
    const same = this.matched(history, all)
    const opening = items[start]?.[0]?.key
    if (!isFirstStep(messages)) {
      await this.logFrom(history, all, same, before.length, true)
      if (this.passing.has(history)) return undefined
      return this.running(history, opening) ?? this.open(history, opening)
    }
    const known = same > before.length ? this.running(history, opening) : undefined
    if (known !== undefined) {
      await this.logFrom(history, all, same, before.length)
      return this.passing.has(history) ? undefined : known
    }
    const logged = Math.min(same, before.length)
    if (logged < before.length && this.wasImported(history)) {
      this.sessions.keep(history, before.slice(logged).map((item) => item.key), logged)
    } else if (logged < before.length) {
      const from = this.chat.total
      await this.logFrom(history, before, logged)
      this.joining.set(history, { from, to: this.chat.total })
    }
    const joining = this.joining.get(history)
    const turnFrom = Math.max(same, before.length)
    if (joining !== undefined && !this.compactor.isSummarized(joining.from, joining.to)) {
      this.passing.add(history)
      this.turns.delete(history)
      await this.logFrom(history, all, turnFrom, before.length)
      return undefined
    }
    this.joining.delete(history)
    this.passing.delete(history)
    this.branches?.land(history)
    const turn = this.open(history, opening)
    await this.logFrom(history, all, turnFrom, before.length)
    return turn
  }

  private running(history: string, opening: string | undefined): OpenTurn | undefined {
    const turn = this.turns.get(history)
    if (turn !== undefined) return turn
    const saved = this.sessions.turn(history)
    if (saved === undefined || saved.opening !== opening) return undefined
    this.turns.set(history, saved)
    return saved
  }

  private open(history: string, opening: string | undefined): OpenTurn {
    const turn: OpenTurn = {
      opening,
      view: this.chat.rendered(),
      branches: this.branches?.shown(history) ?? '',
      seen: this.branches?.opened(history).map(({ session }) => session) ?? [],
      notes: [],
    }
    this.turns.set(history, turn)
    return turn
  }

  private front(history: string, request: Body): Front {
    const messages = request.messages!
    const [at, start] = [instructionsAt(messages), turnStart(messages)]
    const sent = sentBefore(messages, at, start)
    const lists = listsOf(sent)
    return { system: this.promptBy(history, request), shared: this.sharedBy(history, rulesOf(messages, at, sent), lists), missing: this.missing(history, request, lists, toolsRun(messages, at, start)), loaded: this.loadedBy(history, request, loadsOf(request, stateOf(messages, at, start))) }
  }

  private promptBy(history: string, request: Body): readonly Block[] | undefined {
    if (!hasBranches(this.speakers.get(history))) return undefined
    const main = this.source(history)
    const prompt = held(this.sharedPrompts.get(main), promptOf(request.system).own, LIST_MOVES_AFTER, isEqual)
    this.sharedPrompts.set(main, prompt)
    return prompt.value
  }

  private loadedBy(history: string, request: Body, loads: ReadonlyMap<string, Tool | undefined>): Tool[] {
    const main = this.source(history)
    const kept = this.loaded.get(main) ?? new Map(this.sessions.tools(main).map((tool) => [tool.name, { value: tool, last: tool, turns: 1 }]))
    this.loaded.set(main, kept)
    const before = [...kept.values()].map(({ value }) => value)
    for (const name of new Set([...kept.keys(), ...loads.keys()])) {
      const sent = loads.get(name) ?? (kept.has(name) ? request.tools!.find((tool) => tool.name === name) : undefined)
      if (sent !== undefined) kept.set(name, held(kept.get(name), shown(sent), LIST_MOVES_AFTER, isEqual))
    }
    const now = [...kept.values()].map(({ value }) => value)
    if (now.length !== before.length || now.some((tool, index) => tool !== before[index])) this.sessions.keepTools(main, now)
    return now
  }

  private sharedBy(history: string, mine: Rules | undefined, lists: ReadonlyMap<List, string>): Shared | undefined {
    if (mine === undefined) return undefined
    const main = this.source(history)
    const rules = held(this.sharedRules.get(main), mine, RULES_MOVE_AFTER, areSame)
    this.sharedRules.set(main, rules)
    const shared = this.sharedLists.get(main) ?? new Map<List, Held<string>>()
    this.sharedLists.set(main, shared)
    for (const [list, text] of lists) shared.set(list, held(shared.get(list), text, LIST_MOVES_AFTER, isEqual))
    return { rules: rules.value, lists: new Map(LISTS.flatMap((list) => (shared.has(list) ? [[list, shared.get(list)!.value] as const] : []))) }
  }

  private missing(history: string, request: Body, lists: ReadonlyMap<List, string>, ran: number): Block[] {
    const inherited = this.inherited.get(history) ?? (this.speakers.get(history)?.copyOf === undefined ? 0 : ran)
    const own = ran < inherited ? 0 : inherited
    this.inherited.set(history, own)
    if (ran === own) return []
    const names = LISTS.filter((list) => list.tool !== undefined && !lists.has(list) && request.tools?.some(({ name }) => name === list.tool)).map(({ name }) => name)
    for (const name of names) {
      if (this.unlisted.has(`${history} ${name}`)) continue
      this.unlisted.add(`${history} ${name}`)
      console.error(`totalrecall: found no list of ${name} in what Claude Code sent session ${history}`)
    }
    return names.length === 0 ? [] : [reminder(names.map((name) => `This turn has no list of ${name}. totalrecall found none in what Claude Code sent.`))]
  }

  private opened(history: string, turn: OpenTurn): Note[] {
    for (const { session, line } of this.branches?.opened(history) ?? []) {
      if (turn.seen.includes(session)) continue
      turn.seen.push(session)
      turn.notes.push({ text: line })
    }
    return turn.notes
  }

  private rewrite(request: Body, viewLines: string[], device: string, agent: string | undefined, branches: string, notes: Note[], history: string, front: Front | undefined): Body {
    const messages = request.messages!
    const view = chatBlocks(viewLines)
    const start = turnStart(messages)
    const at = instructionsAt(messages)
    const opening = blocksOf(messages[at]!)
    const opensWithSystem = messages[at + 1]?.role === 'system'
    const { before, keptBlocks, after } = arranged(instructionsOf(messages, at), messages, at, start, front?.shared, (key) => this.sessions.logged(this.source(history)).has(key), hasBranches(this.speakers.get(history)))
    const { opening: opens, own } = promptOf(request.system)
    const prompt = front?.system ?? own
    const ownPrompt = isEqual(prompt, own) ? [] : [reminder([OWN_PROMPT, ...own.map((block) => String(block['text']))])]
    const loads = loadsOf(request, stateOf(messages, at, start))
    const turn = start === at ? opening.filter((block) => !isContext(block) && !opensContext(block)) : blocksOf(messages[start]!)
    const rest = messages.slice(start === at && opensWithSystem ? at + 2 : start + 1)
    const places: Place[] = keptBlocks === 0 ? [] : [{ message: 0, block: keptBlocks - 1 }]
    if (view.marked >= 0) places.push({ message: 0, block: before.length + view.marked })
    const here = { type: 'text', text: `device: ${device}${agent === undefined ? '' : `\nagent: ${agent}`}${branches}` }
    const out: { role: string; content: Block[] }[] = [{ role: 'user', content: [...before, ...view.blocks, ...ownPrompt, ...after, ...(front?.missing ?? []), here, ...turn] }]
    for (const message of joined(rest)) {
      const previous = out.at(-1)!
      if (previous.role === message.role && message.role !== 'assistant') previous.content.push(...blocksOf(message))
      else out.push({ ...message, content: [...blocksOf(message)] })
    }
    for (const note of notes) {
      note.answers ??= out.filter((message) => message.role === 'assistant').length
      afterAnswers(out, note.answers).content.push({ type: 'text', text: note.text })
    }
    places.push({ message: out.length - 1, block: out.at(-1)!.content.length - 1 })
    const cache = cacheOf(request)
    return { ...request, system: markedEnd([...opens, { type: 'text', text: SYSTEM }, ...prompt], cache), tools: toolsWith(request, loads, front?.loaded ?? [...loads.values()].filter((tool) => tool !== undefined)), messages: mark(out, places, cache) }
  }
}
