import { agents, board, commands, defineMod, device, http, longestMs, model, Note, Prompt, provide, Reply, SessionId, sessions, ToolCall, ToolResult, type Agent, type BoardCall, type BoardCallAnswer, type BoardInboxPage, type BoardInboxQuery, type Mail, type Message, type Session, type Turn } from '../node_modules/@cmodjs/core/mod.js'
import { program } from '../node_modules/@cmodjs/core/jobs/program.js'
import { slashCommand } from '../node_modules/@cmodjs/core/jobs/slash-command.js'
import { tool } from '../node_modules/@cmodjs/core/jobs/tool.js'
import { page } from './clip.js'
import { holderOf, TwoChats, type Reach } from './holder.js'
import type { Block, Device, FilterMetadata, FoldAnswer, HandedFold, Pulled, Zoom } from './protocol.js'
import { initialState } from './state.js'
import { decide, HEARD } from './threads.js'

const NAME = 'totalrecall'
const FILTER = 'totalrecall/Filter'
const COMPACT_AT = 0.8
const REDIRECT_WAITS_MS = 600_000
const SETTLE_SECONDS = 120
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

const spokenIn = (message: Message): string[] => {
  if (message.type === Prompt) return [`user: ${message.text}`]
  if (message.type === Reply) return [`claude: ${message.text}`]
  if (message.type === ToolCall) return [`tool: ${message.name} ${JSON.stringify(message.input)}`]
  if (message.type === ToolResult) return [`echo: ${message.output}`]
  return []
}

const subagentChat = async (id: string, at: number): Promise<string> =>
  page((await (await sessions.get(SessionId.parse(id))).messages()).flatMap(spokenIn).join('\n\n'), at)

const keptTokens = async (): Promise<number> => {
  const turns = await (await sessions.current.context()).turns()
  const messages = (await Promise.all(turns.map((turn) => turn.messages()))).flat()
  return JSON.stringify(messages).length / 4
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
    const land = async (id: number, answer: FoldAnswer, tries = 0): Promise<void> =>
      ask('/line', { id, answer }).then(
        () => void working.delete(id),
        (error: unknown) => {
          if (tries === 0) mod.log(`a summary's line did not reach the program, and goes again until it does: ${error instanceof Error ? error.message : String(error)}`, { level: 'warning' })
          mod.after(RETRY_MS[Math.min(tries, RETRY_MS.length - 1)]!, () => void land(id, answer, tries + 1))
        },
      )
    const fold = async ({ id, system, content, maxTokens, effort, thinking }: HandedFold): Promise<void> => {
      working.add(id)
      const result = await model.complete({ model: 'haiku', system, prompt: [{ role: 'user', content }], maxTokens, effort, thinking }).catch((error: unknown) => {
        mod.log(`a summary could not be asked of the model: ${error instanceof Error ? error.message : String(error)}`, { level: 'warning' })
        return undefined
      })
      const answer: FoldAnswer =
        result === undefined ? { isAnswered: false, reason: 'refused' } : result.isAnswered ? { isAnswered: true, text: result.text, usage: result.usage } : { isAnswered: false, reason: result.reason, ...('status' in result ? { status: result.status } : {}), usage: result.usage }
      await land(id, answer)
    }
    let failedPulls = 0
    const pullFolds = async (): Promise<void> => {
      for (;;) {
        const pulled = await ask<Pulled>('/fold', { session: String(sessions.current.id), working: [...working], takes: 'all' }).then(
          (next) => ((failedPulls = 0), next),
          (error: unknown) => {
            if (failedPulls === 0) mod.log(`summaries wait for the program, which did not hand one out: ${error instanceof Error ? error.message : String(error)}`, { level: 'warning' })
            return { waitMs: RETRY_MS[Math.min(failedPulls++, RETRY_MS.length - 1)]! }
          },
        )
        if ('folds' in pulled) for (const each of pulled.folds) void fold(each)
        else if ('fold' in pulled) void fold(pulled.fold)
        else if (pulled.waitMs > 0) {
          mod.after(pulled.waitMs, () => void pullFolds())
          return
        }
      }
    }
    void pullFolds()

    const recalled = provide('totalrecall/Recall', {
      state: () => {
        const { recall } = mod.state.memory
        return recall === null ? null : { scope: recall.memory, isBranched: recall.isBranched }
      },
    })

    let history = 'everything'

    const own = (): Recall => recallIn(sessions.current.metadata[NAME])
    const speaker = (): string => own().agent ?? sessions.current.agentType ?? 'claude'

    const read = new Map<string, Promise<Recall>>()
    const agentNamed = (name: string): Promise<Agent | null> => agents.get(name, { path: sessions.current.project })
    const readRecall = async (type: string): Promise<Recall> => {
      const agent = await agentNamed(type)
      return agent === null ? {} : recallOf(agent)
    }
    const agentRecall = (): Promise<Recall> => {
      const type = own().agent ?? sessions.current.agentType
      if (type === undefined) return Promise.resolve({})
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

    const memoryOf = async (): Promise<{ memory?: Memory; team?: string; isBranched: boolean }> => {
      const agent = await agentRecall()
      const memory = own().memory ?? agent.memory
      return { memory: memory === 'off' ? undefined : memory, team: own().team ?? agent.team, isBranched: (own().history ?? agent.history) === 'branched' }
    }
    const remember = async (change: Recall): Promise<void> => {
      const stored = recallIn((await sessions.get(sessions.current.id)).metadata[NAME])
      await sessions.current.update({ metadata: { ...own(), ...stored, ...change } })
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
      if (hasTools) return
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
            const subagent = typeof asked.id === 'string' ? await ask<string | null>('/agent', { history, name: asked.id }) : undefined
            return typeof subagent === 'string' ? [{ type: 'text', text: await subagentChat(subagent, asked.at ?? 0) }] : ask<Block[]>('/zoom', { history, zoom: asked })
          },
        }),
      )
      mod.use(
        tool({
          name: 'date',
          description: 'The date and time of message id.',
          inputSchema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] },
          isDeferred: false,
          execute: async (input) => ask<string>('/date', { history, id: Number((input as { id: unknown }).id) }),
        }),
      )
      hasTools = true
    }

    let isOn = false
    let isBranched = false
    const sync = async (trigger: string): Promise<void> => {
      const previous = mod.state.session.applied ?? null
      let next = 'unknown'
      let record = `Trigger: ${trigger}.`
      const change = async () => {
        const entry = sessions.current.metadata[NAME]
        const agent = await agentRecall()
        const { memory, team, isBranched: branched } = await memoryOf()
        next = memory ?? 'off'
        const call = memory !== undefined ? 'addFilter' : hasTools ? 'addFilter strip' : 'removeFilter'
        record = `Trigger: ${trigger}. Session entry: ${JSON.stringify(entry ?? null)}. Agent ${own().agent ?? sessions.current.agentType ?? 'none'}: ${JSON.stringify(agent)}. Filter call: ${call}.`
        const filter = (metadata: FilterMetadata): Promise<void> => mod.dependencies.oneclaude.addFilter({ name: NAME, interface: FILTER, metadata, responses: !('strip' in metadata), timeoutSeconds: SETTLE_SECONDS, failOpen: true })
        if (memory === undefined) {
          if (hasTools) await filter({ strip: true })
          else if (previous !== 'off') await mod.dependencies.oneclaude.removeFilter({ name: NAME })
          return { memory, isBranched: branched, history }
        }
        const nextHistory = await historyOf(memory, team)
        addTools()
        const copyOf = await branchParent()
        await (holder ?? findHolder()).catch((error: unknown) => {
          if (error instanceof TwoChats) throw error
        })
        await filter({
          device: await deviceOf(),
          history: nextHistory,
          ...(memory === 'global' || team !== undefined ? { agent: speaker() } : {}),
          ...(branched ? { branched: true } : {}),
          ...(copyOf === undefined ? {} : { copyOf }),
        })
        return { memory, isBranched: branched, history: nextHistory }
      }
      const applied = await change().catch((error: unknown) => {
        mod.log(`recall stays ${previous ?? 'off'}, as the change to ${next} failed: ${error instanceof Error ? error.message : String(error)} ${record}`, { level: 'warning' })
        if (mod.state.memory.recall === null && previous !== null && previous !== 'off') {
          mod.state.memory.recall = { memory: previous, isBranched: mod.state.session.isBranched }
          recalled.tell('Change', {})
        }
        throw error
      })
      history = applied.history
      isOn = applied.memory !== undefined
      isBranched = applied.isBranched
      const recall = applied.memory === undefined ? null : { memory: applied.memory, isBranched: applied.isBranched }
      const hasChanged = JSON.stringify(recall) !== JSON.stringify(mod.state.memory.recall)
      mod.state.memory.recall = recall
      if (hasChanged) recalled.tell('Change', {})
      mod.state.session.applied = applied.memory ?? 'off'
      mod.state.session.isBranched = applied.isBranched
      if (previous !== null && previous !== next && trigger !== '/totalrecall') mod.log(`recall went from ${previous} to ${next}. ${record}`, { level: 'warning' })
    }

    let failures = 0
    let retry: { stop(): void } | undefined
    let syncing: Promise<unknown> = Promise.resolve()
    const resync = (trigger: string): void => {
      void hearBoard().catch(() => undefined)
      retry?.stop()
      retry = undefined
      syncing = syncing.then(() =>
        sync(trigger).then(
          () => void (failures = 0),
          () => {
            const wait = RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)] ?? 30_000
            retry = mod.after(wait, () => resync(trigger))
          },
        ),
      )
    }

    sessions.current.beforeContextEnd(async () => {
      if (!isOn) return undefined
      return ask<string>('/view', { history, session: String(sessions.current.id) }).then(
        (view) => ({ summary: view }),
        (error: unknown) => {
          mod.log(`Claude Code compacts this session itself, as total recall's program did not answer with the chat's view: ${error instanceof Error ? error.message : String(error)}`, { level: 'warning' })
          return undefined
        },
      )
    }, { timeoutMs: SETTLE_SECONDS * 1000 })

    const lineages = new Map<string, Promise<Session>>()
    const lineageOf = (session: string): Promise<Session | undefined> => {
      const found = lineages.get(session) ?? sessions.get(SessionId.parse(session))
      lineages.set(session, found)
      return found.catch(() => {
        if (lineages.get(session) === found) lineages.delete(session)
        return undefined
      })
    }

    const branchParent = async (): Promise<string | undefined> => {
      const self = await lineageOf(String(sessions.current.id))
      if (self === undefined) throw new Error(`cmod gave no record of session ${sessions.current.id}`)
      if (self.forkedFrom === undefined || self.agent === undefined) return undefined
      const source = await lineageOf(String(self.forkedFrom))
      if (source === undefined) throw new Error(`cmod gave no record of session ${self.forkedFrom}`)
      return source.agent === self.agent ? String(self.forkedFrom) : undefined
    }

    const branches = new Set<string>()
    const isMine = async (session: SessionId | null | undefined): Promise<boolean> => {
      if (typeof session !== 'string' || session === sessions.current.id) return false
      if (branches.has(session)) {
        const found = await sessions.get(session).catch(() => undefined)
        return found === undefined || found.isRunning || found.process?.status === 'starting'
      }
      const lineage = await lineageOf(session)
      if (lineage === undefined) return false
      if (lineage.parent !== sessions.current.id && (lineage.forkedFrom !== sessions.current.id || lineage.agent !== (await lineageOf(String(sessions.current.id)))?.agent)) return false
      return (await sessions.get(session).catch(() => undefined))?.isRunning === true
    }

    const childFor = async (answered: readonly Mail[]): Promise<SessionId | undefined> => {
      for (const child of new Set(answered.flatMap((earlier) => (typeof earlier.sender === 'string' ? [earlier.sender] : [])))) if (await isMine(child)) return child
      return undefined
    }

    const isOwn = (earlier: Mail): boolean => earlier.from === sessions.current.id && earlier.sender === undefined

    const askedHere = async (mail: Mail, answered: readonly Mail[]): Promise<boolean> => {
      if (typeof mail.replyTo === 'number') return answered.some(isOwn)
      const thread = threadOf(mail)
      if (thread !== undefined) return mod.state.session.conversations[thread] === String(sessions.current.id) && (await openTurn()) !== undefined
      return typeof mail.from === 'string' && isOpenSince(wroteAt.get(mail.from))
    }

    type BoardEvent = { message?: { text?: unknown; thread?: string } }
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

    const release = (isReleased: (holder: string, conversation: string) => boolean): void => {
      const { conversations } = mod.state.session
      const kept = Object.entries(conversations).filter(([conversation, holder]) => !isReleased(holder, conversation))
      if (kept.length < Object.keys(conversations).length) mod.state.session.conversations = Object.fromEntries(kept)
    }
    const isMain = (holder: string): boolean => holder === String(sessions.current.id)

    const routesBranches = async (): Promise<boolean> => {
      const { memory, isBranched } = await memoryOf()
      return memory !== undefined && isBranched && (await branchParent()) === undefined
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

    let hearsBoard = false
    const hearBoard = async (): Promise<void> => {
      if (!(await routesBranches()) || hearsBoard) return
      hearsBoard = true
      board.beforeCall({ method: HEARD }, decideCall)
    }
    const decideCall = async (call: BoardCall): Promise<BoardCallAnswer | undefined> => {
      if (!(await routesBranches())) return undefined
      const decision = decide(call, mod.state.session.conversations, String(sessions.current.id))
      if (decision === undefined || 'refuse' in decision) return decision
      if ('lists' in decision) return { result: await inboxOf(call.args[0] as BoardInboxQuery | undefined, decision.lists) }
      mod.state.session.conversations = { ...mod.state.session.conversations, [decision.takes]: call.session }
      return undefined
    }

    const openTurn = async (): Promise<Turn | undefined> => {
      const [turn] = await sessions.current.turns({ last: 1 })
      return turn?.closedAt === undefined ? turn : undefined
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
      const thread = threadOf(mail)
      if (thread !== undefined) return thread
      return typeof mail.from === 'string' ? agentOf(mail.from) : undefined
    }


    const contextStart = async (): Promise<string | undefined> => {
      const [first] = await (await sessions.current.context()).turns()
      return first === undefined ? undefined : (await first.messages()).at(-1)?.id
    }

    const startBranch = async (id: SessionId, mail: Mail, { memory, team }: Awaited<ReturnType<typeof memoryOf>>): Promise<void> => {
      const { agentType } = sessions.current
      await hearBoard()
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
      if (typeof mail.task === 'string') return mail.type === Prompt ? { type: Note } : undefined
      if (mail.from === sessions.current.id || (await isMine(mail.from))) return undefined
      const answered = typeof mail.replyTo === 'number' ? await sessions.current.mail({ id: mail.replyTo }) : []
      if (await askedHere(mail, answered)) return mail.type === Prompt && (await openTurn()) !== undefined ? { type: Note } : undefined
      const child = await childFor(answered)
      if (child !== undefined) return { session: child }
      const conversation = await conversationOf(mail)
      const branch = conversation === undefined ? undefined : mod.state.session.conversations[conversation]
      const known = branch === undefined || branch === String(sessions.current.id) ? undefined : SessionId.parse(branch)
      if (known !== undefined && mail.type === Prompt) return { session: known }
      if (mail.type !== Prompt) return known !== undefined && (await sessions.get(known).catch(() => undefined))?.isRunning === true ? { session: known } : undefined
      const id = SessionId.parse(crypto.randomUUID())
      branches.add(id)
      if (conversation !== undefined) mod.state.session.conversations = { ...mod.state.session.conversations, [conversation]: String(id) }
      void startBranch(id, mail, chosen).catch((error: unknown) => {
        branches.delete(id)
        release((holder) => holder === String(id))
        mod.log(`branch ${id} did not start, so its mail goes back to its sender: ${error instanceof Error ? error.message : String(error)}`, { level: 'warning' })
      })
      return { session: id }
    }, { timeoutMs: longestMs })

    const endBranch = async (): Promise<void> => {
      const waiting = (await sessions.current.mail()).some((mail) => mail.session === sessions.current.id && mail.deliveredAt === undefined && mail.failure === undefined && mail.discarded === undefined)
      if (!waiting) await sessions.current.end()
    }

    const hasOwnTurnOpen = async (process: Session['process']): Promise<boolean> => {
      const turn = await openTurn()
      return process !== undefined && turn !== undefined && turn.openedAt >= process.startedAt
    }

    const endUnused = async (): Promise<void> => {
      if ((await branchParent()) === undefined) return
      const { process } = await sessions.get(sessions.current.id)
      if (process !== undefined && process.status !== 'running' && !process.hasBackgroundWork && !(await hasOwnTurnOpen(process))) await endBranch()
    }
    const look = (): void => {
      lookAgain(REDIRECT_WAITS_MS)
      void endUnused().catch(() => undefined)
    }
    const lookAgain = (ms: number): void => {
      mod.after(ms, look)
    }
    void sessions.get(sessions.current.id).then(({ process }) => {
      void hasOwnTurnOpen(process).then((isOpen) => isOpen || release(isMain)).catch((error: unknown) => mod.log(`the threads this session worked on stay its own until its next turn ends: ${error instanceof Error ? error.message : String(error)}`, { level: 'warning' }))
      const left = Math.min(REDIRECT_WAITS_MS, (process === undefined ? Date.now() : Date.parse(process.startedAt)) + REDIRECT_WAITS_MS - Date.now())
      if (left > 0) lookAgain(left)
      else look()
    }, () => lookAgain(REDIRECT_WAITS_MS))

    let compactedAt: number | undefined
    sessions.current.onTurnEnd(async (turn) => {
      if ((await branchParent()) !== undefined) {
        const { process } = await sessions.get(sessions.current.id)
        if (process !== undefined && turn.openedAt >= process.startedAt && !process.hasBackgroundWork) await endBranch()
        return
      }
      release(isMain)
      if (!isOn) return
      const contexts = (await sessions.current.contexts()).length
      if (compactedAt === contexts) return
      const { contextWindow } = await sessions.current.usage()
      if (contextWindow.size === undefined || (await keptTokens()) < contextWindow.size * COMPACT_AT) return
      compactedAt = contexts
      await commands.run('compact')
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
          const agent = (await agentRecall()).memory
          const memory = asked ?? (lines !== undefined && isOn ? undefined : isOn ? 'off' : agent !== undefined && agent !== 'off' ? agent : 'global')
          await remember({ ...(memory === undefined ? {} : { memory: memory as Memory | 'off' }), ...(lines === undefined ? {} : { history: lines }) })
          await sync('/totalrecall')
          return isOn ? `Total recall is on. This session's history is ${history}${isBranched ? ', branched' : ''}.` : 'Total recall is off in this session.'
        },
      }),
    )

    sessions.current.onSessionStart(() => resync('SessionStart'))
    void (async () => {
      for await (const event of sessions.current.subscribe()) if (event.kind === 'change' && event.part === 'metadata') resync('metadata change')
    })().catch((error: unknown) => mod.log(`stopped hearing metadata changes: ${String(error)}`))
    let agentChanges = 0
    agents.onChange(() => {
      const change = ++agentChanges
      void Promise.all([...read.keys()].map(async (type) => [type, await readRecall(type)] as const)).then((changed) => {
        if (change !== agentChanges) return
        for (const [type, recall] of changed) read.set(type, Promise.resolve(recall))
        resync('agent file change')
      }, (error: unknown) => mod.log(`recall keeps each agent's settings from before an agent file changed, as reading the agent files failed: ${String(error)}`, { level: 'warning' }))
    })

    resync('setup')
  },
})
