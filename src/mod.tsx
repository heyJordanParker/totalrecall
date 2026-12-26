import { agents, board, defineMod, device, http, longestMs, model, Note, Prompt, provide, providers, Reply, SessionId, sessions, ToolCall, ToolResult, type Agent, type BoardCall, type BoardCallAnswer, type BoardInboxPage, type BoardInboxQuery, type Mail, type Message, type Session, type Subscription, type Turn } from '../node_modules/@cmodjs/core/mod.js'
import { program } from '../node_modules/@cmodjs/core/jobs/program.js'
import { slashCommand } from '../node_modules/@cmodjs/core/jobs/slash-command.js'
import { tool } from '../node_modules/@cmodjs/core/jobs/tool.js'
import { page } from './clip.js'
import { holderOf, TwoChats, type Reach } from './holder.js'
import { storedHolders, type Found } from './holders.js'
import type { Block, Device, FilterMetadata, FoldAnswer, FoldLine, HandedFold, Pulled, Recall as Shown, Zoom } from './protocol.js'
import { initialState } from './state.js'
import { channelKey, decide, idsOf, isThread, threadIn, WRITES } from './threads.js'

const NAME = 'totalrecall'
const FILTER = 'totalrecall/Filter'
const COMPACT_AT = 0.8
const REDIRECT_WAITS_MS = 600_000
const IDLE_MS = 600_000
const ASK_AGAIN_MS = 660_000
const FILTER_SECONDS = 30
const VIEW_WAITS_MS = 120_000
const REPLY_WAITS_MS = 1000
const PULL_MS = 250
const DECISION_MS = 10_000
const RETRY_MS = [1000, 2000, 4000, 8000, 16_000, 30_000]

const MEMORIES = ['global', 'user', 'project', 'local'] as const
type Memory = (typeof MEMORIES)[number]
const LINES = ['linear', 'branched'] as const
type Lines = (typeof LINES)[number]
type Recall = { readonly memory?: Memory | 'off'; readonly team?: string; readonly history?: Lines; readonly agent?: string }
const FIRST_LINE_CHARACTERS = 80
const INBOX_ITEMS = 50
const HOME = /^(\/Users\/[^/]+|\/home\/[^/]+|\/root)(?=\/|$)/

const recallIn = (value: unknown): Recall => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  const { memory, team, history, agent } = value as Recall
  return { ...(memory === undefined ? {} : { memory }), ...(team === undefined ? {} : { team }), ...(history === undefined ? {} : { history }), ...(agent === undefined ? {} : { agent }) }
}

const recallOf = ({ settings: { recall, team, history } }: Agent): Recall => recallIn({ memory: recall, team, history })

type Chat = Exclude<FilterMetadata, { readonly strip: true }>
type Filter = { readonly name: string; readonly metadata?: Readonly<Record<string, unknown>> }

const filterOf = (metadata: FilterMetadata) => ({ name: NAME, interface: FILTER, metadata, ...('strip' in metadata ? {} : { responses: true }), timeoutSeconds: FILTER_SECONDS, failOpen: true })
const mineIn = (filters: readonly Filter[]): Filter | undefined => filters.find(({ name }) => name === NAME)
const isSame = (one: unknown, other: unknown): boolean => JSON.stringify(one) === JSON.stringify(other)
const isFor = (filter: Filter | undefined, metadata: FilterMetadata): boolean =>
  filter !== undefined && Object.entries(filterOf(metadata)).every(([key, value]) => isSame(value, filter[key as keyof Filter]))
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const chatIn = (filter: Filter | undefined): Chat | null => (filter === undefined || filter.metadata === undefined || 'strip' in filter.metadata ? null : (filter.metadata as Chat))
const shownIn = (chat: Chat | null): Shown | null => (chat === null ? null : { scope: chat.history === 'everything' ? 'global' : (chat.history.split('/')[0] as Memory), isBranched: chat.branched === true })

const spokenIn = (message: Message): string[] => {
  if (message.type === Prompt) return [`user: ${message.text}`]
  if (message.type === Reply) return [`claude: ${message.text}`]
  if (message.type === ToolCall) return [`tool: ${message.name} ${JSON.stringify(message.input)}`]
  if (message.type === ToolResult) return [`echo: ${message.output}`]
  return []
}

const subagentChat = async (id: string, at: number): Promise<string> =>
  page((await (await sessions.get(SessionId.parse(id))).messages()).flatMap(spokenIn).join('\n\n'), at)

type Counted = { readonly session: string; readonly context: number; readonly last: string; readonly characters: number }

const countFrom = async (counted: Counted | undefined): Promise<Counted | undefined> => {
  const session = String(sessions.current.id)
  const context = await sessions.current.context()
  const start = async (): Promise<Counted | undefined> => {
    const [first] = await context.turns()
    return first === undefined ? undefined : { session, context: context.number, last: first.prompt.id, characters: JSON.stringify(first.prompt).length }
  }
  const before = counted?.session === session && counted.context === context.number ? counted : await start()
  if (before === undefined) return undefined
  const added = await sessions.current.messages({ after: before.last })
  return added.length === 0 ? before : { ...before, last: added.at(-1)!.id, characters: before.characters + JSON.stringify(added).length }
}

export const totalrecall = defineMod({
  name: NAME,
  state: initialState,

  async setup(mod) {
    const server = mod.use(program({ command: ['totalrecall', 'serve'], isService: true }))
    const reach: Reach = async (device, path, input) => {
      const unanswered = (error: unknown): never => {
        throw new Error(`The chat on ${device.name} does not answer. ${error instanceof Error ? error.message : String(error)}`)
      }
      const { url, socketPath } = await server.ready({ device: device.id }).catch(unanswered)
      const response = await http.fetch(`${url}${path}`, { method: 'POST', body: JSON.stringify(input), ...(socketPath === undefined ? {} : { socketPath }) }).catch(unanswered)
      if (!response.ok) throw new Error(`The chat on ${device.name} answered ${path} with ${response.status}: ${response.text}`)
      return JSON.parse(response.text)
    }
    let holder: Promise<Device> | undefined
    const findHolder = (): Promise<Device> => {
      const found = server.devices().then((devices) => holderOf(devices, reach))
      holder = found
      found.catch(() => {
        if (holder === found) holder = undefined
      })
      return found
    }
    const ask = async <Answer,>(path: string, input: object): Promise<Answer> => {
      const found = holder ?? findHolder()
      return reach<Answer>(await found, path, input).catch((error: unknown) => {
        if (holder === found) holder = undefined
        throw error
      })
    }

    const working = new Set<number>()
    const lines: FoldLine[] = []
    const fold = async ({ id, system, content, maxTokens, effort, thinking }: HandedFold): Promise<void> => {
      working.add(id)
      const result = await model.complete({ model: 'haiku', system, prompt: [{ role: 'user', content }], maxTokens, effort, thinking }).catch((error: unknown) => {
        mod.log(`a summary could not be asked of the model: ${error instanceof Error ? error.message : String(error)}`, { level: 'warning' })
        return undefined
      })
      const answer: FoldAnswer =
        result === undefined ? { isAnswered: false, reason: 'refused' } : result.isAnswered ? { isAnswered: true, text: result.text, usage: result.usage } : { isAnswered: false, reason: result.reason, ...('status' in result ? { status: result.status } : {}), usage: result.usage }
      working.delete(id)
      lines.push({ id, answer })
    }
    let failedPulls = 0
    const pullFolds = async (): Promise<void> => {
      for (;;) {
        const at = Date.now()
        const sent = lines.splice(0)
        const pulled = await ask<Pulled>('/folds', { session: String(sessions.current.id), working: [...working], lines: sent }).then(
          (next) => ((failedPulls = 0), next),
          (error: unknown) => {
            lines.unshift(...sent)
            if (failedPulls === 0) mod.log(`summaries wait for the program, which did not hand one out: ${error instanceof Error ? error.message : String(error)}`, { level: 'warning' })
            return { waitMs: RETRY_MS[Math.min(failedPulls++, RETRY_MS.length - 1)]! }
          },
        )
        if ('folds' in pulled) for (const each of pulled.folds) void fold(each)
        const isIdle = working.size === 0 && lines.length === 0
        const waitMs = 'waitMs' in pulled ? pulled.waitMs : pulled.isMore || isIdle ? 0 : at + PULL_MS - Date.now()
        if (waitMs > 0) {
          mod.after(waitMs, () => void pullFolds())
          return
        }
      }
    }
    void pullFolds()

    let saved: Filter | undefined
    let taken: Filter | undefined
    let chosen: Chat | null = null
    const chat = (): Chat | null => chatIn(saved)
    const readChat = (): Chat | null => chat() ?? chatIn(taken) ?? chosen
    const historyRead = (): string => {
      const on = readChat()
      if (on === null) throw new Error('total recall is off in this session.')
      return on.history
    }
    const recalled = provide('totalrecall/Recall', { state: () => shownIn(chatIn(taken)) })

    const own = (): Recall => recallIn(sessions.current.metadata[NAME])
    const speaker = (): string => own().agent ?? sessions.current.agentType ?? 'claude'

    const read = new Map<string, Promise<Recall>>()
    const agentNamed = (name: string): Promise<Agent | null> => agents.get(name, { path: sessions.current.project })
    const readRecall = async (type: string): Promise<Recall> => {
      const agent = await agentNamed(type)
      return agent === null ? {} : recallOf(agent)
    }
    let agentChanges = 0
    let isWatchingAgents = false
    const watchAgents = (): void => {
      if (isWatchingAgents) return
      isWatchingAgents = true
      agents.onChange(() => {
        const change = ++agentChanges
        void Promise.all([...read.keys()].map(async (type) => [type, await readRecall(type)] as const)).then((changed) => {
          if (change !== agentChanges) return
          for (const [type, recall] of changed) read.set(type, Promise.resolve(recall))
          reconcile('agent file change')
        }, (error: unknown) => mod.log(`recall keeps each agent's settings from before an agent file changed, as reading the agent files failed: ${String(error)}`, { level: 'warning' }))
      })
    }
    const agentRecall = (entry = own()): Promise<Recall> => {
      const type = entry.agent ?? sessions.current.agentType
      if (type === undefined) return Promise.resolve({})
      watchAgents()
      const known = read.get(type) ?? readRecall(type)
      read.set(type, known)
      return known.catch((error: unknown) => {
        read.delete(type)
        throw error
      })
    }

    let computer: string | undefined
    const computerOf = async (): Promise<string> => (computer ??= (await device.read()).name)
    const deviceOf = async (): Promise<string> => `${await computerOf()}:${sessions.current.cwd}`

    type Setting = { readonly memory?: Memory; readonly team?: string; readonly isBranched: boolean }
    const settingIn = (entry: Recall, agent: Recall): Setting => {
      const memory = entry.memory ?? agent.memory
      return { memory: memory === 'off' ? undefined : memory, team: entry.team ?? agent.team, isBranched: (entry.history ?? agent.history) === 'branched' }
    }
    const memoryOf = async (): Promise<Setting> => {
      const agent = await agentRecall()
      return settingIn(own(), agent)
    }
    const storedEntry = async (): Promise<Recall> => ({ ...own(), ...recallIn((await sessions.get(sessions.current.id)).metadata[NAME]) })
    const storedMemory = async (): Promise<Setting> => {
      const entry = await storedEntry()
      return settingIn(entry, await agentRecall(entry))
    }

    const historyOf = async (memory: Memory, team: string | undefined): Promise<string> => {
      if (memory === 'global') return 'everything'
      const name = team ?? speaker()
      if (memory === 'user') return `user/${name}`
      if (memory === 'project') return `project/${name}/${sessions.current.project.replace(HOME, '~')}`
      return `local/${name}/${await computerOf()}:${sessions.current.project}`
    }

    let hasTools = false
    const addTools = (): void => {
      if (hasTools || readChat() === null) return
      mod.use(
        tool({
          name: 'zoom',
          description: 'Open the line id+n of the view into the two lines of n/2 under it; n = 1 gives the message whole. zoom("Name") gives an agent\'s whole chat.',
          inputSchema: {
            type: 'object',
            properties: {
              id: { type: ['integer', 'string'], description: 'The first message of the line, or an agent\'s name' },
              n: { type: 'integer', description: 'How many messages the line covers: a power of 2' },
              at: { type: 'integer', description: 'Where to go on in a long message or agent chat, as its last page says' },
            },
            required: ['id'],
          },
          isDeferred: false,
          execute: async (input) => {
            const asked = input as Zoom
            const subagent = typeof asked.id === 'string' ? await ask<string | null>('/agent', { history: historyRead(), name: asked.id }) : undefined
            return typeof subagent === 'string' ? [{ type: 'text', text: await subagentChat(subagent, asked.at ?? 0) }] : ask<Block[]>('/zoom', { history: historyRead(), zoom: asked })
          },
        }),
      )
      mod.use(
        tool({
          name: 'date',
          description: 'The date and time of message id.',
          inputSchema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] },
          isDeferred: false,
          execute: async (input) => ask<string>('/date', { history: historyRead(), id: Number((input as { id: unknown }).id) }),
        }),
      )
      hasTools = true
    }

    const wantedChat = async (): Promise<Chat | null> => {
      const chatHolder = (holder ?? findHolder()).then(() => undefined, (error: unknown) => {
        if (error instanceof TwoChats) throw error
      })
      const asked = Promise.all([deviceOf(), branchParent(), chatHolder])
      asked.catch(() => undefined)
      const { memory, team, isBranched } = await memoryOf()
      if (memory === undefined) return null
      const [history, [from, copyOf]] = await Promise.all([historyOf(memory, team), asked])
      return {
        session: String(sessions.current.id),
        device: from,
        history,
        ...(memory === 'global' || team !== undefined ? { agent: speaker() } : {}),
        ...(isBranched ? { branched: true } : {}),
        ...(copyOf === undefined ? {} : { copyOf }),
      }
    }

    const watching = new Set<() => void>()
    const show = (now: { readonly saved: readonly Filter[]; readonly taken: readonly Filter[] }): void => {
      const before = shownIn(chatIn(taken))
      saved = mineIn(now.saved)
      taken = mineIn(now.taken)
      addTools()
      if (!isSame(before, shownIn(chatIn(taken)))) recalled.tell('Change', {})
      for (const check of watching) check()
    }

    const findFilters = async () => {
      const [filters] = await providers('oneclaude/Filters')
      if (filters === undefined) throw new Error('oneclaude has not started.')
      filters.onChange(() => filtersChanged())
      return filters
    }
    let filters: ReturnType<typeof findFilters> | undefined
    let asks = 0
    let shownAsk = 0
    const look = async (): Promise<void> => {
      const found = (filters ??= findFilters())
      found.catch(() => {
        if (filters === found) filters = undefined
      })
      const from = await found
      const ask = ++asks
      const now = await from.state()
      if (ask < shownAsk) return
      shownAsk = ask
      show(now)
    }

    // A pass brings the filter oneclaude saved to the recall this session should have. It ends well only when the two match.
    const pass = async (trigger: string): Promise<void> => {
      const choice = wantedChat().then((wanted) => {
        chosen = wanted
        addTools()
        return wanted
      })
      const [hasLooked, wanted] = await Promise.all([look().then(() => true, () => false), choice])
      const before = shownIn(chat())
      const metadata: FilterMetadata | undefined = wanted ?? (saved !== undefined || hasTools ? { strip: true } : undefined)
      if (hasLooked && (metadata === undefined || isFor(saved, metadata))) return
      const failure = metadata === undefined ? undefined : await mod.dependencies.oneclaude.addFilter(filterOf(metadata)).then(() => undefined, (error: unknown) => ({ error }))
      await look()
      if (metadata !== undefined && !isFor(saved, metadata)) throw failure === undefined ? new Error('oneclaude did not keep the filter.') : failure.error
      const [from, to] = [before?.scope ?? 'off', wanted === null ? 'off' : shownIn(wanted)?.scope]
      if (from !== to) mod.log(`recall went from ${from} to ${to}. ${reasonFor(trigger)}`)
    }
    const reasonFor = (trigger: string): string => `Trigger: ${trigger}. Session entry: ${JSON.stringify(sessions.current.metadata[NAME] ?? null)}. Agent: ${own().agent ?? sessions.current.agentType ?? 'none'}.`

    // The loop is trying while a pass runs, waiting while rest is set, and idle otherwise.
    let isTrying = false
    let next: string | undefined
    let rest: { stop(): void } | undefined
    let failures = 0
    let problem: string | undefined
    const reconcile = (trigger: string): void => {
      void readyBoard().catch((error: unknown) => mod.log(`the next message reads again which branch answers it: ${messageOf(error)}`, { level: 'warning' }))
      rest?.stop()
      rest = undefined
      if (isTrying) {
        next = trigger
        return
      }
      isTrying = true
      void pass(trigger).then(
        () => {
          failures = 0
          problem = undefined
        },
        (error: unknown) => {
          problem = error instanceof Error ? error.message : String(error)
          mod.log(`recall stays ${shownIn(chat())?.scope ?? 'off'}, and the change goes again: ${problem} ${reasonFor(trigger)}`, { level: 'warning' })
        },
      ).then(() => {
        isTrying = false
        if (next !== undefined) {
          const again = next
          next = undefined
          reconcile(again)
        } else if (problem !== undefined) rest = mod.after(RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]!, () => reconcile(trigger))
      })
    }
    const filtersChanged = (): void => {
      if (isTrying || rest !== undefined) void look().catch(() => undefined)
      else reconcile('oneclaude filters change')
    }

    const isApplied = (wanted: Chat | null): boolean => (wanted === null ? chat() === null && chatIn(taken) === null : isFor(taken, wanted))
    const appliesInTime = (wanted: Promise<Chat | null>): Promise<boolean> =>
      new Promise((resolve) => {
        const end = (answer: boolean): void => {
          watching.delete(check)
          timer.stop()
          resolve(answer)
        }
        const check = (): void => void wanted.then((chosen) => isApplied(chosen) && end(true), () => undefined)
        const timer = mod.after(REPLY_WAITS_MS, () => end(false))
        watching.add(check)
        check()
      })

    sessions.current.beforeContextEnd(async () => {
      const on = chat()
      if (on === null) return undefined
      return ask<string>('/view', { history: on.history, session: String(sessions.current.id) }).then(
        (view) => ({ summary: view }),
        (error: unknown) => {
          mod.log(`Claude Code compacts this session itself, as total recall's program did not answer with the chat's view: ${error instanceof Error ? error.message : String(error)}`, { level: 'warning' })
          return undefined
        },
      )
    }, { timeoutMs: VIEW_WAITS_MS })

    const lineages = new Map<string, Promise<Session>>()
    const lineageOf = (session: string): Promise<Session | undefined> => {
      const found = lineages.get(session) ?? sessions.get(SessionId.parse(session))
      lineages.set(session, found)
      return found.catch(() => {
        if (lineages.get(session) === found) lineages.delete(session)
        return undefined
      })
    }

    const parentOf = async (branch: string): Promise<string | undefined> => {
      const self = await lineageOf(branch)
      if (self === undefined) throw new Error(`cmod gave no record of session ${branch}`)
      if (self.forkedFrom === undefined || self.agent === undefined) return undefined
      const source = await lineageOf(String(self.forkedFrom))
      if (source === undefined) throw new Error(`cmod gave no record of session ${self.forkedFrom}`)
      return source.agent === self.agent ? String(self.forkedFrom) : undefined
    }
    const branchParent = (): Promise<string | undefined> => parentOf(String(sessions.current.id))

    type Status = 'works' | 'waits' | 'ended'
    const isWaiting = (process: { readonly status?: string } | undefined): boolean => process?.status === 'waiting'
    const isUnknown = (session: string, error: unknown): boolean => messageOf(error) === `no session ${session} on any of your devices.`
    const statusOf = async (session: string, since = new Date().toISOString()): Promise<Status> =>
      sessions.get(SessionId.parse(session)).then(
        ({ isRunning, process }) => (isWaiting(process) ? 'waits' : isRunning || process?.status === 'starting' ? 'works' : 'ended'),
        (error: unknown) => (!isUnknown(session, error) || Date.now() - Date.parse(since) < REDIRECT_WAITS_MS ? 'works' : 'ended'),
      )

    const branches = new Set<string>()
    const statusOfMine = async (session: SessionId | null | undefined): Promise<Status> => {
      if (typeof session !== 'string' || session === sessions.current.id) return 'ended'
      if (branches.has(session)) return statusOf(session)
      const lineage = await lineageOf(session)
      if (lineage === undefined) return 'ended'
      if (lineage.parent !== sessions.current.id && (lineage.forkedFrom !== sessions.current.id || lineage.agent !== (await lineageOf(String(sessions.current.id)))?.agent)) return 'ended'
      const found = await sessions.get(session).catch(() => undefined)
      if (found?.isRunning !== true) return 'ended'
      return isWaiting(found.process) ? 'waits' : 'works'
    }

    const childFor = async (answered: readonly Mail[]): Promise<SessionId | undefined> => {
      for (const child of new Set(answered.flatMap((earlier) => (typeof earlier.sender === 'string' ? [earlier.sender] : [])))) if ((await statusOfMine(child)) === 'works') return child
      return undefined
    }

    const isOwn = (earlier: Mail): boolean => earlier.from === sessions.current.id && earlier.sender === undefined

    const askedHere = async (mail: Mail, answered: readonly Mail[], held: ReadonlyMap<string, string>): Promise<boolean> => {
      if (typeof mail.replyTo === 'number') return answered.some(isOwn)
      const thread = threadOf(mail)
      if (thread !== undefined) return held.get(thread) === String(sessions.current.id) && !waiting.has(String(sessions.current.id)) && (await openTurn()) !== undefined
      return typeof mail.from === 'string' && isOpenSince(wroteAt.get(mail.from))
    }

    type BoardEvent = { message?: { text?: unknown; thread?: string; channel?: string } }
    const eventIn = (text: string): BoardEvent | undefined => {
      const event = /^<board-event>([\s\S]*)<\/board-event>\s*$/.exec(text.trim())?.[1]
      return event === undefined ? undefined : (JSON.parse(event) as BoardEvent)
    }

    const threadOf = (mail: Mail): string | undefined => eventIn(mail.text)?.message?.thread

    const titleOf = (text: string): string => {
      const event = eventIn(text)
      const read = event === undefined ? text : String(event.message?.text ?? '')
      return (read.split('\n').find((line) => line.trim() !== '') ?? sessions.current.title).trim().slice(0, FIRST_LINE_CHARACTERS)
    }

    const wroteAt = new Map<string, string>()
    sessions.current.beforeSend(async (mail) => {
      const to = mail.to ?? mail.session
      if (typeof to === 'string') wroteAt.set(to, new Date().toISOString())
      return undefined
    })

    const waiting = new Set<string>()
    const followed = new Map<string, () => void>()
    const follow = (session: string, answered: () => void): (() => void) => {
      let isFollowed = true
      const hear = (isNowWaiting: boolean): void => {
        if (!isFollowed) return
        if (isNowWaiting) waiting.add(session)
        else if (waiting.delete(session)) answered()
      }
      let reading: Promise<void> | undefined
      let isStale = false
      const readAgain = async (): Promise<void> => {
        while (isStale && isFollowed) {
          isStale = false
          hear((await statusOf(session)) === 'waits')
        }
      }
      let failures = 0
      const listen = async (): Promise<void> => {
        for await (const event of (await sessions.get(SessionId.parse(session))).subscribe()) {
          if (!isFollowed) return
          failures = 0
          if (event.kind === 'snapshot') hear(isWaiting(event.session.process))
          else if (event.part === 'status' || event.part === 'running') {
            isStale = true
            reading ??= readAgain().finally(() => (reading = undefined))
          }
        }
      }
      const listenOn = (): void =>
        void listen().catch((error: unknown) => {
          if (!isFollowed) return
          if (isUnknown(session, error)) {
            followed.delete(session)
            return
          }
          if (failures === 0) mod.log(`cmod did not tell whether session ${session} waits at a question, and is asked again: ${messageOf(error)}`, { level: 'warning' })
          mod.after(RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]!, listenOn)
        })
      listenOn()
      return () => {
        isFollowed = false
        waiting.delete(session)
      }
    }
    const followHolders = (held: Map<string, string>): void => {
      const main = String(sessions.current.id)
      const now = new Set([main, ...[...held].flatMap(([name, holder]) => (isThread(name) ? [] : [holder]))])
      for (const [session, end] of followed) {
        if (now.has(session)) continue
        followed.delete(session)
        end()
      }
      for (const session of now) if (!followed.has(session)) followed.set(session, follow(session, () => (session === main ? dropTaken(held, main) : undefined)))
    }

    const holders = storedHolders()
    const listOf = async (session: string): Promise<string> => (await lineageOf(session))?.agent ?? session
    const readHeld = async (session: string): Promise<Map<string, string>> => {
      const list = await listOf(session)
      const stored = await holders.all(list)
      const old = Object.entries(mod.state.session.conversations)
      if (old.length === 0) return new Map(Object.entries(stored))
      await Promise.all(old.map(async ([name, holder]) => stored[name] === undefined && holders.take(list, name, undefined, holder)))
      mod.state.session.conversations = {}
      return new Map(Object.entries(await holders.all(list)))
    }
    let kept: { readonly session: string; readonly held: Promise<Map<string, string>> } | undefined
    const heldHere = (): Promise<Map<string, string>> => {
      const session = String(sessions.current.id)
      if (kept?.session === session) return kept.held
      const held = readHeld(session)
      kept = { session, held }
      held.then(followHolders, () => {
        if (kept?.held === held) kept = undefined
      })
      return held
    }
    const written = (write: Promise<void>, name: string): Promise<void> =>
      write.catch((error: unknown) => mod.log(`cmod did not store which session works on ${name}: ${messageOf(error)}`, { level: 'warning' }))
    const hold = async (held: Map<string, string>, names: readonly (string | undefined)[], holder: string): Promise<void> => {
      const list = listOf(String(sessions.current.id))
      const given = names.filter((name) => name !== undefined)
      for (const name of given) held.set(name, holder)
      await Promise.all(given.map(async (name) => written(holders.give(await list, name, holder), name)))
    }
    const release = (session: string, held: Map<string, string>, holder: string): void => {
      const list = listOf(session)
      for (const [name, each] of held) {
        if (each !== holder) continue
        held.delete(name)
        void written(list.then((own) => holders.giveUp(own, name, holder)), name)
      }
      followHolders(held)
    }

    const dropTaken = (held: Map<string, string>, main: string): void => {
      const list = listOf(main)
      for (const [name, holder] of held) {
        if (holder !== main) continue
        void written(list.then((own) => holders.inTurn(own, name, async () => {
          if ((await holders.find(own, name))?.holder !== main && held.get(name) === main) held.delete(name)
        })), name)
      }
    }

    const hasBranches = async (settingOf = memoryOf): Promise<boolean> => {
      const { memory, isBranched } = await settingOf()
      return memory !== undefined && isBranched
    }
    const readyBoard = async (): Promise<void> => {
      const isBranched = (await hasBranches()) || (hearing?.onFailure === 'refuse' && (await hasBranches(storedMemory)))
      hearBoard(isBranched ? 'refuse' : 'pass')
      if (isBranched && (await branchParent()) === undefined) await heldHere()
    }

    const inboxOf = async (query: BoardInboxQuery | undefined, isListed: (thread: string) => boolean): Promise<BoardInboxPage> => {
      const page = await board.inbox.items(query)
      const items = page.items.filter(({ id }) => isListed(id))
      let { older } = page
      while (older !== null && items.length < (query?.limit ?? INBOX_ITEMS)) {
        const next = await board.inbox.items({ ...query, before: older })
        items.push(...next.items.filter(({ id }) => isListed(id)))
        older = next.older
      }
      return { ...page, items, older }
    }

    const refused = new Map<string, Subscription>()
    const hearReads = (thread: string): Subscription => board.beforeCall({ method: 'thread', session: sessions.current.id, ...idsOf(thread) }, decideCall)
    const forget = (thread: string): void => {
      refused.get(thread)?.remove()
      refused.delete(thread)
    }
    const isOfProject = async (thread: string, list: string, session: string): Promise<boolean> => {
      const found = await board.thread(thread).catch(() => undefined)
      return found !== undefined && (await holders.find(list, channelKey(found.message.channel)))?.holder === session
    }
    const isBranch = (session: string): Promise<boolean> => parentOf(session).then((parent) => parent !== undefined, () => true)
    const isIdle = (session: string): Promise<boolean> =>
      sessions.get(SessionId.parse(session)).then(({ process }) => process?.status === 'ready' && !process.hasBackgroundWork, () => false)
    const isElsewhere = async (thread: string, { holder, at }: Found): Promise<boolean> => {
      const session = await sessions.get(SessionId.parse(holder))
      const turn = session.process?.hasBackgroundWork === false ? await session.turn() : undefined
      if (turn === undefined || turn.prompt.text.includes(thread)) return false
      const isInTurn = (time: string): boolean => Date.parse(time) >= Date.parse(turn.openedAt)
      if (isInTurn(at)) return false
      const mail = await session.mail()
      return !mail.some((each) => each.session === holder && each.context.tasks.includes(thread) && each.failure === undefined && each.discarded === undefined && (each.deliveredAt === undefined || isInTurn(each.deliveredAt)))
    }
    const yields = async (thread: string, list: string, session: string, found: Found): Promise<boolean> => {
      const { holder, at } = found
      if (holder === session) return false
      if ((await statusOf(holder, at)) !== 'works') return true
      return (await isBranch(holder)) && ((await isIdle(holder)) || (await isOfProject(thread, list, session)) || (await isElsewhere(thread, found).catch(() => false)))
    }
    const decideHere = async (call: BoardCall): Promise<BoardCallAnswer | undefined> => {
      const thread = threadIn(call)
      if (call.method !== 'inbox.items' && (thread === undefined || (call.method === 'thread' && !refused.has(thread)))) return undefined
      const session = String(sessions.current.id)
      const main = (await branchParent()) ?? session
      const [held, list] = [main === session ? await heldHere() : undefined, await listOf(session)]
      if (thread === undefined) {
        const decision = decide(call, await holders.all(list), main)
        return decision !== undefined && 'lists' in decision ? { result: await inboxOf(call.args[0] as BoardInboxQuery | undefined, decision.lists) } : undefined
      }
      return holders.inTurn(list, thread, async () => {
        for (;;) {
          const found = await holders.find(list, thread)
          const holder = found?.holder
          const mainNow = holder === undefined || holder === session || (await isBranch(holder)) ? main : holder
          const decision = decide(call, holder === undefined ? {} : { [thread]: holder }, mainNow, found !== undefined && (await yields(thread, list, session, found)) ? holder : undefined)
          if (decision !== undefined && 'refuse' in decision) {
            if (!refused.has(thread)) refused.set(thread, hearReads(thread))
            return decision
          }
          if (holder === session) forget(thread)
          const isFirstOfTurn = holder === session && call.method !== 'thread' && !(await isOpenSince(found?.at))
          if (!isFirstOfTurn && (decision === undefined || !('takes' in decision))) return undefined
          held?.set(thread, session)
          if (await holders.take(list, thread, found, session)) {
            forget(thread)
            return undefined
          }
          if (held?.get(thread) === session) held.delete(thread)
        }
      })
    }
    const decideCall = async (call: BoardCall): Promise<BoardCallAnswer | undefined> =>
      (await hasBranches()) ? decideHere(call).catch((error: unknown) => ({ refuse: `total recall could not read which session works there: ${messageOf(error)}` })) : undefined
    type Hearing = { readonly session: string; readonly onFailure: 'pass' | 'refuse'; readonly writes: Subscription; readonly lists: Subscription }
    let hearing: Hearing | undefined
    const hearBoard = (onFailure = hearing?.onFailure ?? 'refuse'): void => {
      const { id } = sessions.current
      const session = String(id)
      const before = hearing
      if (before?.session === session && before.onFailure === onFailure) return
      const writes: Subscription & { readonly ready?: Promise<void> } = board.beforeCall({ method: WRITES, session: id }, decideCall, { onFailure })
      if (before?.session === session) {
        hearing = { ...before, onFailure, writes }
        if (onFailure === 'pass') before.writes.remove()
        else void Promise.resolve(writes.ready).then(() => mod.after(DECISION_MS, () => before.writes.remove()))
        return
      }
      hearing = { session, onFailure, writes, lists: board.beforeCall({ method: 'inbox.items', session: id }, decideCall) }
      before?.writes.remove()
      before?.lists.remove()
      for (const [thread, reads] of refused) {
        reads.remove()
        refused.set(thread, hearReads(thread))
      }
    }
    hearBoard()

    let heard: { readonly session: string; readonly turn: Turn | undefined } | undefined
    const hearTurn = (turn: Turn | undefined): void => {
      heard = { session: String(sessions.current.id), turn }
    }
    sessions.current.onTurnStart(hearTurn)
    sessions.current.onTurnEnd((ended) => {
      if (heard?.turn === undefined || heard.turn.prompt.id === ended.prompt.id) hearTurn(undefined)
    })
    const openTurn = async (): Promise<Turn | undefined> => {
      if (heard?.session === String(sessions.current.id)) return heard.turn
      const before = heard
      const turn = await sessions.current.turn()
      if (heard === before) hearTurn(turn)
      return heard?.turn
    }

    const isOpenSince = async (at: string | undefined): Promise<boolean> => {
      const turn = at === undefined ? undefined : await openTurn()
      return turn !== undefined && at !== undefined && Date.parse(at) >= Date.parse(turn.openedAt)
    }

    const agentOf = async (session: string): Promise<string> => {
      let found = await lineageOf(session)
      const seen = new Set<string>()
      while (found?.parent !== undefined && !seen.has(found.parent)) {
        seen.add(found.id)
        const above = await lineageOf(found.parent)
        if (above === undefined) break
        found = above
      }
      return found?.agent ?? found?.id ?? session
    }

    const conversationOf = async (mail: Mail): Promise<string | undefined> => {
      const channel = eventIn(mail.text)?.message?.channel
      if (channel !== undefined) return channelKey(channel)
      return typeof mail.from === 'string' ? agentOf(mail.from) : undefined
    }

    const contextStart = async (): Promise<string | undefined> => {
      const [first] = await (await sessions.current.context()).turns()
      return first === undefined ? undefined : (await first.messages()).at(-1)?.id
    }

    const startBranch = async (id: SessionId, mail: Mail, { memory, team }: Awaited<ReturnType<typeof memoryOf>>, isStored: Promise<void>): Promise<void> => {
      const { agentType } = sessions.current
      const [at, agent] = await Promise.all([contextStart(), agentType === undefined ? null : agentNamed(agentType), isStored])
      await sessions.start({
        id,
        parent: sessions.current.id,
        asAgent: true,
        fork: { source: sessions.current.id, ...(at === undefined ? {} : { at }) },
        title: titleOf(mail.text),
        ...(agent === null ? {} : { agent }),
        metadata: { ...own(), ...(memory === undefined ? {} : { memory }), ...(team === undefined ? {} : { team }), history: 'branched' },
      })
    }

    sessions.current.beforeMail(async (mail) => {
      if (mail.asUser || mail.via.length > 0) return undefined
      const chosen = await memoryOf()
      if (chosen.memory === undefined || !chosen.isBranched || (await branchParent()) !== undefined) return undefined
      if (typeof mail.task === 'string') return undefined
      if (mail.from === sessions.current.id || (await statusOfMine(mail.from)) !== 'ended') return undefined
      const answered = typeof mail.replyTo === 'number' ? await sessions.current.mail({ id: mail.replyTo }) : []
      const held = await heldHere()
      if (await askedHere(mail, answered, held)) return mail.type === Prompt && (await openTurn()) !== undefined ? { type: Note } : undefined
      const child = await childFor(answered)
      if (child !== undefined) return { session: child }
      const conversation = await conversationOf(mail)
      const branch = conversation === undefined ? undefined : held.get(conversation)
      const known = branch === undefined || waiting.has(branch) ? undefined : SessionId.parse(branch)
      if (known !== undefined && mail.type === Prompt) {
        void hold(held, [threadOf(mail)], known)
        return { session: known }
      }
      if (mail.type !== Prompt) return known !== undefined && (await sessions.get(known).catch(() => undefined))?.isRunning === true ? { session: known } : undefined
      const id = SessionId.parse(crypto.randomUUID())
      branches.add(id)
      const session = String(sessions.current.id)
      void startBranch(id, mail, chosen, hold(held, [conversation, threadOf(mail)], id)).then(() => followHolders(held)).catch((error: unknown) => {
        branches.delete(id)
        release(session, held, id)
        mod.log(`branch ${id} did not start, so its mail goes back to its sender: ${error instanceof Error ? error.message : String(error)}`, { level: 'warning' })
      })
      return { session: id }
    }, { timeoutMs: longestMs })

    const endBranch = async (): Promise<void> => {
      const waiting = (await sessions.current.mail()).some((mail) => mail.session === sessions.current.id && mail.deliveredAt === undefined && mail.failure === undefined && mail.discarded === undefined)
      if (!waiting) await sessions.current.release().catch(() => undefined)
    }

    const endUnused = async (): Promise<void> => {
      if ((await branchParent()) === undefined) return
      if (await isIdle(String(sessions.current.id))) await endBranch()
    }
    let nextLook: { stop(): void } | undefined
    const lookAgain = (ms: number): void => {
      nextLook?.stop()
      nextLook = mod.after(ms, lookForEnd)
    }
    const lookForEnd = (): void => {
      lookAgain(IDLE_MS)
      void endUnused().catch(() => undefined)
    }
    void Promise.all([sessions.get(sessions.current.id), sessions.current.turns({ last: 1 })]).then(([{ process }, [last]]) => {
      if (nextLook !== undefined) return
      const idleSince = Math.max(process === undefined ? Date.now() : Date.parse(process.startedAt), last?.closedAt === undefined ? 0 : Date.parse(last.closedAt))
      const left = Math.min(IDLE_MS, idleSince + IDLE_MS - Date.now())
      if (left > 0) lookAgain(left)
      else lookForEnd()
    }, () => nextLook ?? lookAgain(IDLE_MS))

    let counting: Promise<Counted | undefined> = Promise.resolve(undefined)
    const countNow = async (): Promise<Counted | undefined> => {
      const before = counting
      const now = before.then(countFrom)
      counting = now.catch(() => before)
      return now
    }

    let asked: { readonly context: number; readonly at: number } | undefined
    sessions.current.onTurnEnd(async (turn) => {
      lookAgain(IDLE_MS)
      if (kept !== undefined) {
        const { session, held } = kept
        void held.then((names) => release(session, names, session), () => undefined)
      }
      if (turn.reason === 'stopped' || chat() === null) return
      try {
        const { contextWindow } = await sessions.current.usage()
        const counted = contextWindow.size === undefined ? undefined : await countNow()
        if (counted === undefined || counted.characters / 4 < contextWindow.size! * COMPACT_AT) return
        if (asked?.context === counted.context && Date.now() - asked.at < ASK_AGAIN_MS) return
        asked = { context: counted.context, at: Date.now() }
      } catch (error) {
        mod.log(`the session's size could not be read, so the end of its next turn decides whether to compact it: ${messageOf(error)}`, { level: 'warning' })
        return
      }
      await sessions.current.compact()
    })

    mod.use(
      slashCommand({
        name: 'totalrecall',
        description: 'Turn total recall on or off in this session, or set where its history lives',
        argumentHint: '[global|user|project|local|off] [linear|branched]',
        immediate: true,
        reply: async ({ positionals }) => {
          const unknown = positionals.find((word) => word !== 'off' && !MEMORIES.includes(word as Memory) && !LINES.includes(word as Lines))
          if (unknown !== undefined) return `${NAME} takes global, user, project, local, or off, and linear or branched, not ${unknown}.`
          const asked = positionals.find((word) => word === 'off' || MEMORIES.includes(word as Memory))
          const lines = positionals.find((word): word is Lines => LINES.includes(word as Lines))
          const [entry, agent] = await Promise.all([storedEntry(), agentRecall()])
          const set = entry.memory ?? agent.memory ?? 'off'
          const chosen = (): Memory | 'off' | undefined => {
            if (lines === undefined && chatIn(taken) !== null) return 'off'
            if (set !== 'off') return undefined
            return agent.memory !== undefined && agent.memory !== 'off' ? agent.memory : 'global'
          }
          const memory = (asked as Memory | 'off' | undefined) ?? chosen()
          if (memory !== undefined || lines !== undefined) await sessions.current.update({ metadata: { ...entry, ...(memory === undefined ? {} : { memory }), ...(lines === undefined ? {} : { history: lines }) } })
          reconcile('/totalrecall')
          const wanted = wantedChat()
          if (await appliesInTime(wanted)) {
            const on = await wanted
            return on === null ? 'Total recall is off in this session.' : `Total recall is on. This session's history is ${on.history}${on.branched === true ? ', branched' : ''}.`
          }
          const now = await memoryOf()
          return `Total recall is set to ${now.memory ?? 'off'}${now.memory !== undefined && now.isBranched ? ', branched' : ''} in this session, and applies as soon as oneclaude has it.${problem === undefined ? '' : ` The last try failed: ${problem}`}`
        },
      }),
    )

    sessions.current.onSessionStart(() => {
      hearBoard()
      reconcile('SessionStart')
    })
    void (async () => {
      for await (const event of sessions.current.subscribe()) if (event.kind === 'change' && event.part === 'metadata') reconcile('metadata change')
    })().catch((error: unknown) => mod.log(`stopped hearing metadata changes: ${String(error)}`))
    reconcile('setup')
  },
})
