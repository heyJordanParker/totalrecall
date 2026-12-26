import { agents, board, defineMod, device, http, longestMs, model, Note, Prompt, provide, providers, Reply, SessionId, sessions, ToolCall, ToolResult, type Agent, type Mail, type Message, type Session, type Subscription, type Turn } from '../node_modules/@cmodjs/core/mod.js'
import { program } from '../node_modules/@cmodjs/core/jobs/program.js'
import { slashCommand } from '../node_modules/@cmodjs/core/jobs/slash-command.js'
import { tool } from '../node_modules/@cmodjs/core/jobs/tool.js'
import { page } from './clip.js'
import { holderOf, TwoChats, type Reach } from './holder.js'
import type { Block, Device, FilterMetadata, FoldAnswer, FoldLine, HandedFold, Pulled, Recall as Shown, Zoom } from './protocol.js'

const NAME = 'totalrecall'
const FILTER = 'totalrecall/Filter'
const THREADS = 'totalrecall/Threads'
const WRITES = /^(reply|edit|delete|move|label|react|tasks\.(create|claim|release|complete|fail|block|unblock|cancel|reopen|assign))$/
const READS = /^(inbox\.items|thread)$/
const COMPACT_AT = 0.8
const IDLE_MS = 600_000
const ASK_AGAIN_MS = 660_000
const FILTER_SECONDS = 30
const VIEW_WAITS_MS = 120_000
const REPLY_WAITS_MS = 1000
const PULL_MS = 250
const RETRY_MS = [1000, 2000, 4000, 8000, 16_000, 30_000]

const MEMORIES = ['global', 'user', 'project', 'local'] as const
type Memory = (typeof MEMORIES)[number]
const LINES = ['linear', 'branched'] as const
type Lines = (typeof LINES)[number]
type Recall = { readonly memory?: Memory | 'off'; readonly team?: string; readonly history?: Lines; readonly agent?: string }
const FIRST_LINE_CHARACTERS = 80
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

  async setup(mod) {
    const server = mod.use(program({ command: ['totalrecall', 'serve'], isService: true, processType: 'Interactive' }))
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
      void readyBoard().catch((error: unknown) => mod.log(`the session's next change reads again whether it has branches: ${messageOf(error)}`, { level: 'warning' }))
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
    const statusOf = (session: string): Promise<Status> =>
      sessions.get(SessionId.parse(session)).then(
        ({ isRunning, process }) => (isWaiting(process) ? 'waits' : isRunning || process?.status === 'starting' ? 'works' : 'ended'),
        () => 'works',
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

    const isAskedHere = async (mail: Mail, answered: readonly Mail[]): Promise<boolean> => {
      if (typeof mail.replyTo === 'number') return answered.some(isOwn)
      const [wrote, turn] = typeof mail.from === 'string' ? [wroteAt.get(mail.from), await openTurn()] : []
      return wrote !== undefined && turn !== undefined && Date.parse(wrote) >= Date.parse(turn.openedAt)
    }

    type BoardEvent = { message?: { text?: unknown } }
    const eventIn = (text: string): BoardEvent | undefined => {
      const event = /^<board-event>([\s\S]*)<\/board-event>\s*$/.exec(text.trim())?.[1]
      return event === undefined ? undefined : (JSON.parse(event) as BoardEvent)
    }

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

    const hasBranches = async (settingOf = memoryOf): Promise<boolean> => {
      const { memory, isBranched } = await settingOf()
      return memory !== undefined && isBranched
    }
    const readyBoard = async (): Promise<void> => {
      const isBranched = (await hasBranches()) || (hearing?.onFailure === 'refuse' && (await hasBranches(storedMemory)))
      hearBoard(isBranched ? 'refuse' : 'pass')
    }

    type Hearing = { readonly session: string; readonly onFailure: 'pass' | 'refuse'; readonly writes: Subscription; readonly reads: Subscription }
    let hearing: Hearing | undefined
    const hearBoard = (onFailure = hearing?.onFailure ?? 'refuse'): void => {
      const { id } = sessions.current
      const session = String(id)
      const before = hearing
      if (before?.session === session && before.onFailure === onFailure) return
      const writes: Subscription & { readonly ready?: Promise<void> } = board.beforeCall({ method: WRITES, session: id }, THREADS, { onFailure })
      const reads = before?.session === session ? before.reads : board.beforeCall({ method: READS, session: id }, THREADS)
      hearing = { session, onFailure, writes, reads }
      void Promise.resolve(writes.ready).then(() => {
        before?.writes.remove()
        if (before?.reads !== reads) before?.reads.remove()
      })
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

    const findThreads = () => server.provider(THREADS)
    let threads: ReturnType<typeof findThreads> | undefined
    const askThreads = async <Answer,>(ask: (found: Awaited<ReturnType<typeof findThreads>>) => Promise<Answer>): Promise<Answer> => {
      for (let failures = 0; ; failures += 1) {
        try {
          return await ask(await (threads ??= findThreads()))
        } catch (error) {
          threads = undefined
          if (failures === 0) mod.log(`the program did not say which branch gets a message, and is asked again: ${messageOf(error)}`, { level: 'warning' })
          await new Promise<void>((resolve) => void mod.after(RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]!, resolve))
        }
      }
    }

    const contextStart = async (): Promise<string | undefined> => {
      const [first] = await (await sessions.current.context()).turns()
      return first === undefined ? undefined : (await first.messages()).at(-1)?.id
    }

    const startBranch = async (id: SessionId, mail: Mail, { memory, team }: Awaited<ReturnType<typeof memoryOf>>): Promise<void> => {
      const { agentType } = sessions.current
      const [at, agent] = await Promise.all([contextStart(), agentType === undefined ? null : agentNamed(agentType)])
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
      const here = async (): Promise<{ readonly type: typeof Note } | undefined> => (mail.type === Prompt && (await openTurn()) !== undefined ? { type: Note } : undefined)
      if (await isAskedHere(mail, answered)) return here()
      const child = await childFor(answered)
      if (child !== undefined) return { session: child }
      const id = SessionId.parse(crypto.randomUUID())
      const { session, from, type, text } = mail
      const answers = await askThreads((found) => found.route({ session, from, type, text }, id))
      if (answers === String(session)) return here()
      if (answers !== String(id)) return { session: SessionId.parse(answers) }
      branches.add(id)
      void startBranch(id, mail, chosen).catch((error: unknown) => {
        branches.delete(id)
        mod.log(`branch ${id} did not start, so its mail goes back to its sender: ${messageOf(error)}`, { level: 'warning' })
        return askThreads((found) => found.release(id))
      })
      return { session: id }
    }, { timeoutMs: longestMs })

    const endBranch = async (): Promise<void> => {
      const waiting = (await sessions.current.mail()).some((mail) => mail.session === sessions.current.id && mail.deliveredAt === undefined && mail.failure === undefined && mail.discarded === undefined)
      if (!waiting) await sessions.current.release().catch(() => undefined)
    }

    const isIdle = (session: string): Promise<boolean> => sessions.get(SessionId.parse(session)).then(({ process }) => process?.status === 'ready' && !process.hasBackgroundWork, () => false)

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
