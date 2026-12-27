import type { Branches } from './branches.ts'
import type { Chat } from './chat.ts'
import type { Compactor } from './compactor.ts'
import { Diagnostics, type Asked } from './diagnostics.ts'
import type { Cmod } from './followed.ts'
import { blocksOf, instructionsAt, isCompaction, isContext, itemsOf, opensContext, opensTurn, openTurnIn, saidText, senderName, skillsIn, turnStart, withoutTaskBreak, type ApiMessage, type Item, type Sender } from './history.ts'
import { arranged, listsOf, notesOf, reminder, resentIn, rulesOf, sentBefore, toolsRun, withoutInstructions } from './instructions.ts'
import { LISTS, type List } from './lists.ts'
import { Accumulator, type Block, type StreamEvent } from './pool.ts'
import { SYSTEM } from './prompt.ts'
import { CACHE, chatBlocks, mark, markedEnd, TURN_BLOCK_LINES, unmarked, type CacheMark, type Place } from './render.ts'
import type { Senders } from './senders.ts'
import type { Sessions } from './sessions.ts'
import { isEqual, lengthOf, promptTexts, startAfter, type Own, type SharedStart, type Start } from './start.ts'
import { lastCall, newestSteps, stepOf, withoutThinking } from './steps.ts'
import type { Tally } from './tally.ts'
import { INLINE_TOOLS, loadsOf, ownTools, toolChanges, toolsSent } from './tools.ts'
import type { Front, Next, Note, OpenTurn } from './turn.ts'
import type { FilteredRequest, FilteredResponse, FoldUsage, RequestAnswer } from '../../src/protocol.ts'

export const PLUGIN = 'totalrecall'
export const OWN_TOOLS = { zoom: `mcp__${PLUGIN}__zoom`, date: `mcp__${PLUGIN}__date` } as const
const MESSAGES = '/v1/messages'
const COUNT_TOKENS = '/v1/messages/count_tokens'
const FULL_CHARACTERS = 1_000_000
const LONG_TOKENS = 130_000
const STATE_BLOCKS = new Set(['tool_addition', 'tool_removal'])

export type Speaker = { readonly agent?: string; readonly isBranched?: boolean; readonly copyOf?: string }
const CACHE_KEY = 'x-oneclaude-cache-key'

export type Tool = { name: string; cache_control?: unknown; [field: string]: unknown }
export type Body = { system?: string | Block[]; tools?: Tool[]; messages?: ApiMessage[]; metadata?: unknown; [field: string]: unknown }
type Pending = { readonly history: string; readonly device: string; readonly reply: Accumulator; readonly at: number; readonly turn: OpenTurn | undefined; readonly asked: Asked | undefined; usage?: FoldUsage | undefined }
type ReplyEvent = StreamEvent & { content?: Block[]; usage?: FoldUsage; message?: { usage?: FoldUsage } }
type Sent = Pick<OpenTurn, 'view' | 'device' | 'branches' | 'notes' | 'front' | 'cut' | 'unthought'>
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

const stateOf = (messages: readonly ApiMessage[], at: number, start: number): Block[] =>
  messages.flatMap((message, index) =>
    index !== at && (index < start || (index === at + 1 && message.role === 'system')) ? blocksOf(message).flatMap((block) => (STATE_BLOCKS.has(block.type) ? [block] : block.type === 'tool_result' ? loadedTools(block) : [])) : [],
  )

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

const isFull = (messages: readonly ApiMessage[]): boolean => {
  let characters = 0
  return messages.some((message) => (characters += JSON.stringify(message).length) > FULL_CHARACTERS)
}

const OWN_PROMPT = "This is this session's own system prompt, whole. It replaces Claude Code's system prompt before the chat, which another session of this agent sent:"
const CUT = "This turn's earlier steps are in the chat above. mcp__totalrecall__zoom(id, 1) reads each one whole."
const LATE = 'These messages reached this session earlier, and the chat logged them only now. What followed them is above, so check there before you act on one:'

export class Filter {
  private readonly pending = new Map<string, Pending>()
  private readonly turns = new Map<string, OpenTurn>()
  private readonly starts = new Map<string, SharedStart>()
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
    private readonly call?: Cmod['call'],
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
    const { messages } = body as Body
    if (session === undefined || !Array.isArray(messages) || messages.length === 0) return {}
    const isSummary = path === MESSAGES && isCompaction(messages)
    const request = { ...(body as Body), messages: isSummary ? withoutTaskBreak(messages) : messages }
    const agent = headers['x-claude-code-agent-id']
    if (agent !== undefined && agent !== 'main') return {}
    if (request.tools?.some((tool) => 'input_schema' in tool) !== true) return {}
    const history = session
    this.speakers.set(session, speaker)
    if (speaker.copyOf !== undefined && this.sessions.keys(session).length === 0) this.sessions.keep(session, this.sessions.keys(speaker.copyOf), 0)
    if (path === MESSAGES) this.requested.set(history, { computer: device.slice(0, device.indexOf(':')), at: Date.now(), ...(this.requested.has(history) ? { previous: this.requested.get(history)!.at } : {}) })
    if (path === COUNT_TOKENS) {
      const turn = this.turns.get(history)
      return this.passing.has(history) ? {} : { body: this.rewrite(request, turn ?? { view: this.chat.rendered(), device, branches: '', notes: [] }, speaker.agent, history) }
    }
    if (path !== MESSAGES) return {}
    const turn = await this.ingest(history, device, request.messages, isSummary)
    const pending = { history, device, reply: new Accumulator(), at: this.sessions.keys(history).length, turn }
    const isOpening = turn !== undefined && turn.front === undefined
    const asked = (sent: Body): Asked | undefined => this.diagnostics.asked(this.onModel(history, request), sent, isOpening || isFirstStep(request.messages), turn === undefined)
    if (turn === undefined) {
      if (!isSummary) this.pending.set(id, { ...pending, asked: asked(request) })
      return {}
    }
    if (!isSummary && isFull(messages)) this.compact(session)
    turn.front ??= this.front(history, request, turn, headers['anthropic-beta']?.includes(INLINE_TOOLS) === true)
    if (!isSummary) this.addOpened(history, turn)
    const rewritten = this.rewrite(request, turn, speaker.agent, history)
    if (this.turns.get(history) === turn && turn.savedNotes !== turn.notes.length) {
      turn.savedNotes = turn.notes.length
      this.sessions.keepTurn(history, turn)
    }
    if (!isSummary) this.pending.set(id, { ...pending, asked: asked(rewritten) })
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

  private compact(session: string): void {
    this.call?.('cmod/Sessions', 'compact', [session, {}, { as: { account: 'app+totalrecall' } }]).catch((error: unknown) =>
      console.error(`totalrecall: session ${session} is full, and cmod did not take the request to compact it, so its next step asks again: ${error instanceof Error ? error.message : String(error)}`),
    )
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

  private onModel(history: string, { model }: Body): string {
    return `${this.source(history)}.${String(model)}`
  }

  private async logFrom(history: string, items: readonly Item[], from: number, turnAt = items.length, isLaterRequest = false): Promise<Item[]> {
    const fresh = await Promise.all(items.slice(from).map((item) => this.named(history, item)))
    if (from < items.length && this.matched(history, items) === items.length) return []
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
    return items.slice(from).filter((_, index) => !isHeld[index])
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
    if (pending.turn !== undefined && this.turns.get(pending.history) === pending.turn) {
      if (isLast) this.sessions.keepTurn(pending.history, undefined)
      else this.measure(pending.history, pending.turn, pending.usage)
    }
    const items = itemsOf({ role: 'assistant', content: pending.reply.content }, pending.device, () => undefined, this.chat)
    const kept = this.sessions.keys(pending.history)
    if (items.every((item, index) => kept[pending.at + index] === item.key)) return
    for (const item of items) this.log(pending.history, item)
    this.sessions.keep(pending.history, items.map((item) => item.key), kept.length)
    if (isLast) this.branches?.land(pending.history)
  }

  private async ingest(history: string, device: string, messages: ApiMessage[], isSummary: boolean): Promise<OpenTurn | undefined> {
    const start = turnStart(messages)
    const items = this.itemsIn(device, messages)
    const before = items.slice(0, start).flat()
    const all = [...before, ...items.slice(start).flat()]
    const same = this.matched(history, all)
    const opening = items[start]?.[0]?.key
    const isHeld = isSummary && same === all.length
    if (isHeld || !isFirstStep(messages)) {
      if (!isHeld) await this.logFrom(history, all, same, before.length, true)
      if (this.passing.has(history)) return undefined
      const running = this.running(history, device, opening)
      if (isSummary) return running ?? this.open(history, device, opening)
      return running === undefined ? this.openAtNewest(history, device, opening, messages, items) : this.openAgain(history, running, messages, items)
    }
    const known = same > before.length ? this.running(history, device, opening) : undefined
    if (known !== undefined) {
      await this.logFrom(history, all, same, before.length)
      return this.passing.has(history) ? undefined : known
    }
    const logged = Math.min(same, before.length)
    if (logged < before.length && this.wasImported(history)) {
      this.sessions.keep(history, before.slice(logged).map((item) => item.key), logged)
    } else if (logged < before.length) {
      const from = this.chat.total
      const missed = new Set(await this.logFrom(history, before, logged))
      if (items.slice(0, start).some((each, index) => opensTurn(messages, index) && each.some((item) => missed.has(item)))) this.joining.set(history, { from, to: this.chat.total })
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
    const turn = this.open(history, device, opening)
    await this.logFrom(history, all, turnFrom, before.length)
    return turn
  }

  private running(history: string, device: string, opening: string | undefined): OpenTurn | undefined {
    const turn = this.turns.get(history)
    if (turn !== undefined) return turn
    const saved = this.sessions.turn(history, device)
    if (saved === undefined || saved.opening !== opening) return undefined
    this.turns.set(history, saved)
    return saved
  }

  private measure(history: string, turn: OpenTurn, usage: FoldUsage | undefined): void {
    const { input_tokens = 0, cache_creation_input_tokens = 0, cache_read_input_tokens = 0 } = usage ?? {}
    const held = input_tokens + cache_creation_input_tokens + cache_read_input_tokens
    if (held === 0 || turn.isLong === true) return
    if (held - (turn.base ?? held) >= LONG_TOKENS) turn.isLong = true
    else if (turn.isMeasured === true) return
    else Object.assign(turn, { base: held, isMeasured: true })
    this.sessions.keepTurn(history, turn)
  }

  private openAgain(history: string, turn: OpenTurn, messages: readonly ApiMessage[], items: readonly Item[][]): OpenTurn {
    if (turn.isLong !== true) return turn
    const start = turnStart(messages)
    if (stepOf(messages, start, turn.next?.cut) === undefined) {
      turn.next = this.letGo(history, messages, items, stepOf(messages, start, turn.cut) ?? start + 1)
      this.sessions.keepTurn(history, turn)
    }
    if (turn.next === undefined || !this.compactor.isSummarized(0, turn.next.to)) return turn
    return this.open(history, turn.device, turn.opening, { cut: turn.next.cut, unthought: lastCall(messages), base: turn.base })
  }

  private openAtNewest(history: string, device: string, opening: string | undefined, messages: readonly ApiMessage[], items: readonly Item[][]): OpenTurn {
    return this.open(history, device, opening, { cut: this.letGo(history, messages, items, turnStart(messages) + 1)?.cut, unthought: lastCall(messages) })
  }

  private letGo(history: string, messages: readonly ApiMessage[], items: readonly Item[][], from: number): Next | undefined {
    const newest = newestSteps(messages, from)
    if (newest === undefined) return undefined
    const kept = items.slice(newest.at).flat().length
    if (this.speakers.get(history)?.isBranched !== true || this.branches === undefined) return { cut: newest.call, to: this.chat.total - kept }
    this.branches.landAllBut(history, kept)
    return { cut: newest.call, to: this.chat.total }
  }

  private open(history: string, device: string, opening: string | undefined, again: Pick<OpenTurn, 'cut' | 'unthought' | 'base'> = {}): OpenTurn {
    const turn: OpenTurn = {
      opening,
      device,
      view: this.chat.rendered(),
      branches: this.branches?.shown(history) ?? '',
      seen: this.branches?.opened(history).map(({ session }) => session) ?? [],
      notes: [],
      ...again,
    }
    this.turns.set(history, turn)
    return turn
  }

  private front(history: string, request: Body, { view, cut }: OpenTurn, canChangeTools: boolean): Front {
    const messages = request.messages!
    const at = instructionsAt(messages)
    const opened = turnStart(messages)
    const start = stepOf(messages, opened, cut) ?? opened
    const sent = sentBefore(messages, at, start)
    const lists = listsOf(sent)
    const rules = rulesOf(messages, at, sent)
    const { own } = promptOf(request.system)
    const tools = canChangeTools ? ownTools(request.tools!, loadsOf(request.tools!, stateOf(messages, at, start))) : undefined
    const isBranched = hasBranches(this.speakers.get(history))
    const notes = isBranched ? {} : { notes: notesOf(instructionsOf(messages, at), lists), resent: resentIn(messages, at, start) }
    const mine = { system: isBranched ? own : undefined, shared: rules === undefined ? undefined : { rules, lists, ...notes }, tools }
    const shared = this.sharedBy(this.onModel(history, request), mine, lengthOf([SYSTEM, ...promptTexts(own), ...view]))
    return { ...shared, missing: this.missing(history, request, lists, toolsRun(messages, at, start)), changes: tools === undefined ? [] : toolChanges(shared.tools!, tools) }
  }

  private sharedBy(agent: string, mine: Own, otherLength: number): Start {
    const kept = this.starts.get(agent) ?? this.sessions.shared(agent)
    const start = startAfter(kept, mine, otherLength, this.diagnostics.lastAt(agent))
    this.starts.set(agent, start)
    if (start !== kept) this.sessions.keepShared(agent, start)
    return { system: mine.system && start.system, shared: mine.shared && start.shared, tools: mine.tools && start.tools }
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

  private addOpened(history: string, turn: OpenTurn): void {
    for (const { session, line } of this.branches?.opened(history) ?? []) {
      if (turn.seen.includes(session)) continue
      turn.seen.push(session)
      turn.notes.push({ text: line })
    }
  }

  private rewrite(request: Body, { view: viewLines, device, branches, notes, front, cut, unthought }: Sent, agent: string | undefined, history: string): Body {
    const messages = request.messages!
    const view = chatBlocks(viewLines, TURN_BLOCK_LINES)
    const start = turnStart(messages)
    const at = instructionsAt(messages)
    const step = stepOf(messages, start, cut)
    const opening = blocksOf(messages[at]!)
    const opensWithSystem = messages[at + 1]?.role === 'system'
    const { before, keptBlocks, after } = arranged(instructionsOf(messages, at), messages, at, start, front?.shared, (key) => this.sessions.logged(this.source(history)).has(key), hasBranches(this.speakers.get(history)), step)
    const { opening: opens, own } = promptOf(request.system)
    const prompt = front?.system ?? own
    const ownPrompt = isEqual(prompt, own) ? [] : [reminder([OWN_PROMPT, ...own.map((block) => String(block['text']))])]
    const tools = ownTools(request.tools!, loadsOf(request.tools!, stateOf(messages, at, step ?? start)))
    const changes = front?.changes ?? []
    const goesOn = !opensTurn(messages, start)
    const turn = start === at ? opening.filter((block) => !isContext(block)).flatMap((block) => (!opensContext(block) ? [block] : goesOn ? openTurnIn(block) : [])) : blocksOf(messages[start]!).flatMap((block) => (step === undefined ? [block] : withoutInstructions(block)))
    const from = start === at && opensWithSystem ? at + 2 : start + 1
    const gone = messages.slice(from, step ?? from)
    const settings = gone.findLast((message) => 'output_config' in message)
    const rest = withoutThinking([...(settings === undefined ? [] : [{ ...settings, content: [] }]), ...messages.slice(step ?? from)], unthought)
    const earlier = step === undefined ? [] : [...skillsIn(gone), reminder([CUT])]
    const places: Place[] = keptBlocks === 0 ? [] : [{ message: 0, block: keptBlocks - 1 }]
    if (view.marked >= 0) places.push({ message: 0, block: before.length + view.marked })
    const here = { type: 'text', text: `device: ${device}${agent === undefined ? '' : `\nagent: ${agent}`}${branches}` }
    const out: { role: string; content: Block[] }[] = [{ role: 'user', content: [...before, ...view.blocks, ...ownPrompt, ...after, ...(front?.missing ?? []), here, ...turn, ...earlier] }]
    for (const message of joined(rest)) {
      const previous = out.at(-1)!
      if (previous.role === message.role && message.role !== 'assistant') previous.content.push(...blocksOf(message))
      else out.push({ ...message, content: [...blocksOf(message)] })
    }
    if (changes.length > 0) {
      const said = out[1]?.role === 'system' ? out.splice(1, 1)[0]! : { role: 'system', content: [] }
      out.splice(1, 0, { ...said, content: [...changes, ...said.content] })
    }
    for (const note of notes) {
      note.answers ??= out.filter((message) => message.role === 'assistant').length
      afterAnswers(out, note.answers).content.push({ type: 'text', text: note.text })
    }
    places.push({ message: out.length - 1, block: out.at(-1)!.content.length - 1 })
    const cache = cacheOf(request)
    return { ...request, system: markedEnd([...opens, { type: 'text', text: SYSTEM }, ...prompt], cache), tools: toolsSent(request.tools!, front?.tools ?? tools.held, tools, changes), messages: mark(out, places, cache) }
  }
}
