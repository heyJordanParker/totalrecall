import type { BoardCall, BoardCallAnswer, BoardInboxPage, BoardInboxQuery } from '@cmodjs/core/mod.js'
import type { Routed } from '../../src/protocol.ts'
import { Followed, type Change, type Cmod, type Session } from './followed.ts'
import type { Held, Holders, OldHolder } from './holders.ts'

const SESSIONS = 'cmod/Sessions'
const BOARD = 'cmod/Board'
const ANSWERS_MS = 5000
const INBOX_ITEMS = 50

type BoardEvent = { readonly message?: { readonly thread?: string; readonly channel?: string } }
type Origin = { readonly id: string; readonly agent?: string; readonly parent?: string }

const channelName = (channel: string): string => `#${channel}`

const threadOf = (id: string): string => /^th_[a-z2-7]{12}/.exec(id)?.[0] ?? id

const threadIn = ({ method, args: [target] }: BoardCall): string | undefined => {
  if (typeof target === 'string') return method === 'tasks.create' ? undefined : threadOf(target)
  const re = (target as { readonly re?: unknown } | null | undefined)?.re
  return typeof re === 'string' ? threadOf(re) : undefined
}

const eventIn = (text: string): BoardEvent | undefined => {
  const event = /^<board-event>([\s\S]*)<\/board-event>\s*$/.exec(text.trim())?.[1]
  return event === undefined ? undefined : (JSON.parse(event) as BoardEvent)
}

const isSame = (one: Held | undefined, other: Held | undefined): boolean => one?.session === other?.session && one?.at === other?.at

const inTime = async <Answer>(ms: number, work: (late: Promise<never>) => Promise<Answer>): Promise<Answer> => {
  const { promise: late, reject } = Promise.withResolvers<never>()
  late.catch(() => undefined)
  const timer = setTimeout(() => reject(new Error(`cmod gave no answer in ${ms / 1000} s.`)), ms)
  try {
    return await work(late)
  } finally {
    clearTimeout(timer)
  }
}

export class Threads {
  private readonly sessions = new Map<string, Followed>()
  private readonly origins = new Map<string, Promise<Origin | undefined>>()
  private readonly channels = new Map<string, Promise<string>>()
  private readonly refused = new Map<string, Set<string>>()
  private readonly takenOver = new Map<string, Promise<void>>()

  constructor(
    private readonly holders: Holders,
    private readonly cmod: Cmod,
    private readonly oldHolders: (agent: string, device: string | undefined) => Promise<readonly OldHolder[]>,
    private readonly answersMs = ANSWERS_MS,
  ) {
    cmod.listen(SESSIONS, 'Change', (change) => this.hear(change as Change), { matcher: { part: ['running', 'metadata'] }, initial: { running: true, everyProject: true } })
  }

  async decide(call: BoardCall): Promise<BoardCallAnswer | undefined> {
    return inTime(this.answersMs, async (late) => {
      const caller = await this.asker(call.session, late)
      const answer = this.hasBranches(caller) ? await this.decided(call, caller, late) : undefined
      if (answer !== undefined && 'refuse' in answer) void caller.read().catch(() => undefined)
      return answer
    })
  }

  async route({ session, from, type, text }: Routed, newBranch: string): Promise<string> {
    return inTime(this.answersMs, async (late) => {
      const main = await this.asker(session, late)
      if (!this.hasBranches(main)) await Promise.race([main.read(), late])
      if (!main.isFollowed) void this.begin(main).catch(() => undefined)
      await Promise.race([this.takeOver(session, main), late])
      const { thread, channel } = eventIn(text)?.message ?? {}
      const conversation = channel !== undefined ? channelName(channel) : typeof from === 'string' ? await Promise.race([this.agentOf(from), late]) : undefined
      if (thread !== undefined && channel !== undefined) this.channels.set(thread, Promise.resolve(channel))
      for (;;) {
        if (thread !== undefined && this.holders.find(main.agent, thread)?.session === session && main.isInTurn && !main.isWaiting) return session
        const known = conversation === undefined ? undefined : this.holders.find(main.agent, conversation)
        const branch = known === undefined ? undefined : await this.seen(known.session, late).catch(() => this.followed(known.session))
        if (conversation !== undefined && !isSame(known, this.holders.find(main.agent, conversation))) continue
        const isOpen = branch !== undefined && !branch.isWaiting
        if (type !== 'prompt') return isOpen && branch.isRunning ? branch.id : session
        const chosen = isOpen ? branch.id : newBranch
        for (const name of [isOpen ? undefined : conversation, thread]) if (name !== undefined) this.holders.give(main.agent, name, chosen)
        if (!isOpen) void this.takeOver(chosen, main).catch(() => undefined)
        this.followed(chosen).follow()
        return chosen
      }
    })
  }

  async release(session: string): Promise<void> {
    this.holders.giveUp(session)
  }

  private async decided(call: BoardCall, caller: Followed, late: Promise<never>): Promise<BoardCallAnswer | undefined> {
    const { agent, id, isBranch } = caller
    await Promise.race([this.takeOver(id, caller), late])
    if (call.method === 'inbox.items') {
      const held = this.holders.all(agent)
      return { result: await Promise.race([this.inboxOf(id, call.args[0] as BoardInboxQuery | undefined, (thread) => (held[thread] === undefined ? !isBranch : held[thread] === id)), late]) }
    }
    const thread = threadIn(call)
    if (thread === undefined) return undefined
    const [name, reader] = [`${agent}/${thread}`, isBranch ? id : 'main']
    const isRead = call.method === 'thread'
    if (isRead && this.refused.get(name)?.has(reader) !== true) return undefined
    this.channelOf(thread, id).catch(() => undefined)
    for (;;) {
      const held = this.holders.find(agent, thread)
      const isOther = held !== undefined && held.session !== id
      const holder = isOther ? await this.seen(held.session, late).catch(() => this.followed(held.session)) : undefined
      const isYielding = holder !== undefined && (await this.yields(holder, thread, held!.at, caller, late))
      if (!isSame(held, this.holders.find(agent, thread))) continue
      if (!isOther || (isRead && isYielding)) {
        if (isOther || !isRead) this.holders.give(agent, thread, id)
        this.refused.get(name)?.delete(reader)
        if (call.method === 'move') this.channels.delete(thread)
        return undefined
      }
      if (isRead) return undefined
      this.refused.set(name, (this.refused.get(name) ?? new Set()).add(reader))
      if (isYielding) return { refuse: `Another branch of you worked on #${thread}. Read it with cmod board read ${thread}, and it is yours. Then write what it still lacks.` }
      return { refuse: `${holder!.isBranch ? 'another branch of you' : 'your main session'} works on #${thread}. Hand it your words: cmod sessions send ${held.session} "<your words>"` }
    }
  }

  private async yields(holder: Followed, thread: string, at: string, caller: Followed, late: Promise<never>): Promise<boolean> {
    if (!holder.worksSince(at)) return true
    return holder.isBranch && (holder.isIdle || holder.isElsewhere(thread, at) || (await this.isOfProject(thread, caller, late).catch(() => false)))
  }

  private async isOfProject(thread: string, caller: Followed, late: Promise<never>): Promise<boolean> {
    const channel = await Promise.race([this.channelOf(thread, caller.id), late])
    return this.holders.find(caller.agent, channelName(channel))?.session === caller.id
  }

  private channelOf(thread: string, reader: string): Promise<string> {
    const known = this.channels.get(thread) ?? this.cmod.call(BOARD, 'thread', [reader, thread, { limit: 1 }]).then((found) => (found as { readonly message: { readonly channel: string } }).message.channel)
    this.channels.set(thread, known)
    known.catch(() => this.channels.delete(thread))
    return known
  }

  private async inboxOf(session: string, query: BoardInboxQuery | undefined, isListed: (thread: string) => boolean): Promise<BoardInboxPage> {
    const read = async (before?: string): Promise<BoardInboxPage> => (await this.cmod.call(BOARD, 'inboxItems', [session, { ...query, ...(before === undefined ? {} : { before }) }])) as BoardInboxPage
    const page = await read()
    const items = page.items.filter(({ id }) => isListed(id))
    let { older } = page
    while (older !== null && items.length < (query?.limit ?? INBOX_ITEMS)) {
      const next = await read(older)
      items.push(...next.items.filter(({ id }) => isListed(id)))
      older = next.older
    }
    return { ...page, items, older }
  }

  private hear(change: Change): void {
    if (change.data === undefined || change.data === null) return
    const followed = this.followed(change.session)
    if (!followed.isFollowed) followed.hear(change)
    if (!followed.isFollowed && this.hasBranches(followed)) void this.begin(followed).catch(() => undefined)
  }

  private async begin(main: Followed): Promise<void> {
    main.follow()
    const started = (await this.cmod.call(SESSIONS, 'sessions', [{ parent: main.id, running: true }])) as readonly Session[]
    for (const { id, agent } of started) if (agent === main.agent) this.followed(id).follow()
  }

  private followed(id: string): Followed {
    const found = this.sessions.get(id) ?? new Followed(id, this.cmod, (session, at) => this.turnEnded(session, at))
    this.sessions.set(id, found)
    return found
  }

  private async seen(id: string, late: Promise<never>): Promise<Followed> {
    const found = this.followed(id)
    await Promise.race([found.seen(), late])
    return found
  }

  private async asker(id: string, late: Promise<never>): Promise<Followed> {
    const found = await this.seen(id, late)
    if (!found.isKnown) throw new Error(`cmod gave no record of session ${id}.`)
    return found
  }

  private hasBranches(session: Followed): boolean {
    return session.hasBranches ?? Object.keys(this.holders.all(session.agent)).some((name) => !name.startsWith('th_'))
  }

  private turnEnded(session: Followed, at: string): void {
    if (!session.isBranch) this.holders.giveUp(session.id, at)
  }

  private takeOver(session: string, { agent, device }: Followed): Promise<void> {
    const taken = this.takenOver.get(session) ?? this.oldHolders(agent, device).then((old) => this.holders.takeOver(agent, old))
    this.takenOver.set(session, taken)
    taken.catch(() => this.takenOver.delete(session))
    return taken
  }

  private originOf(id: string): Promise<Origin | undefined> {
    const known = this.origins.get(id) ?? (this.cmod.call(SESSIONS, 'session', [id]) as Promise<Origin>)
    this.origins.set(id, known)
    return known.catch(() => {
      this.origins.delete(id)
      return undefined
    })
  }

  private async agentOf(session: string): Promise<string> {
    let found = await this.originOf(session)
    const seen = new Set<string>()
    while (found?.parent !== undefined && !seen.has(found.parent)) {
      seen.add(found.id)
      const above = await this.originOf(found.parent)
      if (above === undefined) break
      found = above
    }
    return found?.agent ?? found?.id ?? session
  }
}
