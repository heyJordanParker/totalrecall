import { agents, board, commands, defineMod, device, http, longestMs, Note, Prompt, provide, Reply, SessionId, sessions, ToolCall, ToolResult, type AgentInfo, type Mail, type Message, type Session, type Turn } from '../node_modules/@cmodjs/core/mod.js'
import { program } from '../node_modules/@cmodjs/core/jobs/program.js'
import { slashCommand } from '../node_modules/@cmodjs/core/jobs/slash-command.js'
import { tool } from '../node_modules/@cmodjs/core/jobs/tool.js'
import { page } from './clip.js'
import type { Block, Zoom } from './protocol.js'
import { initialState } from './state.js'

const NAME = 'totalrecall'
const PORT = 8320
const FILTER = `http://127.0.0.1:${PORT}`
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
const HOME = /^(\/Users\/[^/]+|\/home\/[^/]+|\/root)(?=\/|$)/

const recallIn = (value: unknown): Recall => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  const { memory, team, history, agent } = value as Recall
  return { ...(memory === undefined ? {} : { memory }), ...(team === undefined ? {} : { team }), ...(history === undefined ? {} : { history }), ...(agent === undefined ? {} : { agent }) }
}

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
    const ask = async <Answer,>(path: string, input: object): Promise<Answer> => {
      const [host] = await server.devices()
      if (host === undefined) throw new Error(`${NAME}: no computer serves the chat. Its program serves it on the computer that runs the pool.`)
      const { url, socketPath } = await server.ready({ device: host.id })
      const response = await http.fetch(`${url}${path}`, { method: 'POST', body: JSON.stringify(input), ...(socketPath === undefined ? {} : { socketPath }) })
      if (!response.ok) throw new Error(`${NAME}: the program on ${host.name} answered ${path} with ${response.status}: ${response.text}`)
      return JSON.parse(response.text) as Answer
    }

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
    const recallOf = (listed: readonly AgentInfo[], type: string): Recall => recallIn(listed.find((agent) => agent.name === type)?.metadata)
    const agentRecall = (): Promise<Recall> => {
      const type = own().agent ?? sessions.current.agentType
      if (type === undefined) return Promise.resolve({})
      const known = read.get(type) ?? agents.list().then((listed) => recallOf(listed, type))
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

    let branchRead: Promise<string | undefined> | undefined
    const branchParent = (): Promise<string | undefined> => {
      branchRead ??= sessions.get(sessions.current.id).then(async ({ forkedFrom, agent }) => {
        if (forkedFrom === undefined || agent === undefined) return undefined
        return (await sessions.get(forkedFrom)).agent === agent ? String(forkedFrom) : undefined
      })
      return branchRead.catch((error: unknown) => {
        branchRead = undefined
        throw error
      })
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
        if (own().memory === undefined && mod.state.session.fromEntry && previous !== null && previous !== 'off') throw new Error(`the session's entry read no memory, while its recall ran ${previous} from it`)
        const agent = await agentRecall()
        const { memory, team, isBranched: branched } = await memoryOf()
        next = memory ?? 'off'
        const call = memory !== undefined ? 'addFilter /on' : hasTools ? 'addFilter /strip' : 'removeFilter'
        record = `Trigger: ${trigger}. Session entry: ${JSON.stringify(entry ?? null)}. Agent ${own().agent ?? sessions.current.agentType ?? 'none'}: ${JSON.stringify(agent)}. Filter call: ${call}.`
        if (memory === undefined) {
          if (hasTools) await mod.dependencies.oneclaude.addFilter({ name: NAME, url: `${FILTER}/strip`, timeoutSeconds: SETTLE_SECONDS, failOpen: true })
          else await mod.dependencies.oneclaude.removeFilter({ name: NAME })
          return { memory, isBranched: branched, history }
        }
        const nextHistory = await historyOf(memory, team)
        addTools()
        const copyOf = await branchParent()
        const query = new URLSearchParams({
          device: await deviceOf(),
          history: nextHistory,
          ...(memory === 'global' || team !== undefined ? { agent: speaker() } : {}),
          ...(branched ? { branched: '1' } : {}),
          ...(copyOf === undefined ? {} : { copyOf }),
        })
        await mod.dependencies.oneclaude.addFilter({ name: NAME, url: `${FILTER}/on?${query}`, responses: true, timeoutSeconds: SETTLE_SECONDS, failOpen: true })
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
      mod.state.session.fromEntry = own().memory !== undefined
      if (previous !== null && previous !== next && trigger !== '/totalrecall') mod.log(`recall went from ${previous} to ${next}. ${record}`, { level: 'warning' })
    }

    let failures = 0
    let retry: { stop(): void } | undefined
    let syncing: Promise<unknown> = Promise.resolve()
    const resync = (trigger: string): void => {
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
      const view = await ask<string>('/view', { history, session: String(sessions.current.id) }).catch(() => undefined)
      return view === undefined
        ? { refuse: 'Total recall can\'t reach its program, so a compaction now would drop turns the chat hasn\'t logged yet. Try again once it answers.' }
        : { summary: view }
    }, { timeoutMs: SETTLE_SECONDS * 1000, onFailure: 'refuse' })

    const lineages = new Map<string, Promise<Session>>()
    const lineageOf = (session: string): Promise<Session | undefined> => {
      const found = lineages.get(session) ?? sessions.get(SessionId.parse(session))
      lineages.set(session, found)
      return found.catch(() => {
        if (lineages.get(session) === found) lineages.delete(session)
        return undefined
      })
    }

    const branches = new Set<string>()
    const isMine = async (session: SessionId | null | undefined): Promise<boolean> => {
      if (typeof session !== 'string' || session === sessions.current.id) return false
      if (branches.has(session)) {
        const found = await sessions.get(session).catch(() => undefined)
        return found === undefined || found.isRunning || found.process?.status === 'starting'
      }
      const [lineage, self] = await Promise.all([lineageOf(session), lineageOf(String(sessions.current.id))])
      if (lineage === undefined || (lineage.parent !== sessions.current.id && (lineage.forkedFrom !== sessions.current.id || lineage.agent !== self?.agent))) return false
      return (await sessions.get(session).catch(() => undefined))?.isRunning === true
    }

    const childFor = async (mail: Mail): Promise<SessionId | undefined> => {
      const answered = typeof mail.replyTo !== 'number' ? [] : await sessions.current.mail({ id: mail.replyTo })
      for (const child of new Set(answered.flatMap((earlier) => (typeof earlier.sender === 'string' ? [earlier.sender] : [])))) if (await isMine(child)) return child
      return undefined
    }

    const isOwn = (earlier: Mail): boolean => earlier.from === sessions.current.id && earlier.sender === undefined

    const askedHere = async (mail: Mail): Promise<boolean> => {
      if (typeof mail.replyTo === 'number') return (await sessions.current.mail({ id: mail.replyTo })).some(isOwn)
      const message = eventIn(mail.text)?.message
      const replied = [message?.thread, message?.re, message?.replyTo].flatMap((id) => (typeof id === 'string' ? [repliedAt.get(id)] : [])).filter((at) => at !== undefined).sort().at(-1)
      if (await isOpenSince(replied)) return true
      return typeof mail.from === 'string' && isOpenSince(wroteAt.get(mail.from))
    }

    type BoardEvent = { payload?: { by?: { profile?: string } }; message?: { text?: unknown; thread?: string; re?: string; replyTo?: string | null } }
    const eventIn = (text: string): BoardEvent | undefined => {
      const event = /^<board-event>([\s\S]*)<\/board-event>\s*$/.exec(text.trim())?.[1]
      return event === undefined ? undefined : (JSON.parse(event) as BoardEvent)
    }

    const titleOf = (text: string): string => {
      const event = eventIn(text)
      const read = event === undefined ? text : String(event.message?.text ?? '')
      return (read.split('\n').find((line) => line.trim() !== '') ?? sessions.current.title).trim().slice(0, FIRST_LINE_CHARACTERS)
    }

    const repliedAt = new Map<string, string>()
    const wroteAt = new Map<string, string>()
    sessions.current.beforeSend(async (mail) => {
      const to = mail.to ?? mail.session
      if (typeof to === 'string') wroteAt.set(to, new Date().toISOString())
      return undefined
    })
    board.beforePost(async (write) => {
      if (write.action !== 'reply') return undefined
      const at = new Date().toISOString()
      repliedAt.set(write.target, at)
      void board.thread(write.target).then(({ message }) => repliedAt.set(message.id, at)).catch(() => undefined)
      return undefined
    })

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
      const event = eventIn(mail.text)
      const thread = event?.message?.thread
      const owner = thread === undefined ? undefined : await board.thread(thread).then(({ message }) => message.labels['owner']).catch(() => undefined)
      const author = owner ?? event?.payload?.by?.profile ?? (typeof mail.from === 'string' ? mail.from : undefined)
      return author === undefined ? undefined : agentOf(author)
    }


    const collect = async (branch: Session): Promise<void> => {
      const logged = await ask<boolean>('/logged', { history, session: String(branch.id) }).catch(() => false)
      if (logged) await branch.delete()
      else mod.log(`totalrecall keeps branch ${branch.id}, which a newer branch replaces, as the chat never logged it`, { level: 'warning' })
    }

    const contextStart = async (): Promise<string | undefined> => {
      const [first] = await (await sessions.current.context()).turns()
      return first === undefined ? undefined : (await first.messages()).at(-1)?.id
    }

    sessions.current.beforeMail(async (mail, time) => {
      if (mail.asUser || mail.via.length > 0) return undefined
      const chosen = await memoryOf()
      if (chosen.memory === undefined || !chosen.isBranched || (await branchParent()) !== undefined) return undefined
      if (typeof mail.task === 'string') return mail.type === Prompt ? { type: Note } : undefined
      if (mail.from === sessions.current.id || (await isMine(mail.from))) return undefined
      if (await askedHere(mail)) return mail.type === Prompt && (await openTurn()) !== undefined ? { type: Note } : undefined
      const child = await childFor(mail)
      if (child !== undefined) return { session: child }
      const conversation = await conversationOf(mail)
      const branch = conversation === undefined ? undefined : mod.state.session.conversations[conversation]
      const known = branch === undefined || branch === String(sessions.current.id) ? undefined : SessionId.parse(branch)
      const found = known === undefined ? undefined : await sessions.get(known).catch(() => undefined)
      if (found !== undefined && (found.isRunning || mail.type === Prompt)) {
        const isOpen = await found.open().then(() => true, (error: unknown) => {
          if (!found.isRunning) mod.log(`totalrecall forks a new branch for ${conversation}, as its branch ${found.id} did not open: ${String(error)}`, { level: 'warning' })
          return false
        })
        if (isOpen || found.isRunning) return { session: found.id }
        void collect(found)
      }
      if (mail.type !== Prompt) return undefined
      const at = await contextStart()
      const started = await sessions.start({
        parent: sessions.current.id,
        asAgent: true,
        fork: { source: sessions.current.id, ...(at === undefined ? {} : { at }) },
        title: titleOf(mail.text),
        ...(sessions.current.agentType === undefined ? {} : { agentType: sessions.current.agentType }),
        metadata: { ...own(), memory: chosen.memory, ...(chosen.team === undefined ? {} : { team: chosen.team }), history: 'branched' },
      })
      if (time.signal.aborted) {
        await started.end()
        await started.delete().catch((error: unknown) => mod.log(`totalrecall keeps branch ${started.id}, whose mail went elsewhere, as cmod did not delete it: ${String(error)}`, { level: 'warning' }))
        return undefined
      }
      branches.add(started.id)
      if (conversation !== undefined) mod.state.session.conversations = { ...mod.state.session.conversations, [conversation]: String(started.id) }
      return { session: started.id }
    }, { timeoutMs: longestMs })

    const endBranch = async (): Promise<void> => {
      const waiting = (await sessions.current.mail()).some((mail) => mail.session === sessions.current.id && mail.deliveredAt === undefined && mail.failure === undefined && mail.discarded === undefined)
      if (!waiting) await sessions.current.end()
    }

    const endUnused = async (): Promise<void> => {
      if ((await branchParent()) === undefined) return
      const { process } = await sessions.get(sessions.current.id)
      const [last] = await sessions.current.turns({ last: 1 })
      const isOwnTurnOpen = process !== undefined && last !== undefined && last.openedAt >= process.startedAt && last.closedAt === undefined
      if (process !== undefined && process.status !== 'running' && !process.hasBackgroundWork && !isOwnTurnOpen) await endBranch()
      lookAgain(REDIRECT_WAITS_MS)
    }
    const lookAgain = (ms: number): void => {
      mod.after(ms, () => endUnused().catch(() => lookAgain(REDIRECT_WAITS_MS)))
    }
    void sessions.get(sessions.current.id).then(({ process }) => {
      const left = Math.min(REDIRECT_WAITS_MS, (process === undefined ? Date.now() : Date.parse(process.startedAt)) + REDIRECT_WAITS_MS - Date.now())
      if (left > 0) lookAgain(left)
      else void endUnused().catch(() => lookAgain(REDIRECT_WAITS_MS))
    }, () => lookAgain(REDIRECT_WAITS_MS))

    let compactedAt: number | undefined
    sessions.current.onTurnEnd(async (turn) => {
      if ((await branchParent()) !== undefined) {
        const { process } = await sessions.get(sessions.current.id)
        if (process !== undefined && turn.openedAt >= process.startedAt && !process.hasBackgroundWork) await endBranch()
        return
      }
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
      void agents.list().then((listed) => {
        if (change !== agentChanges) return
        for (const type of read.keys()) read.set(type, Promise.resolve(recallOf(listed, type)))
        resync('agent file change')
      }, (error: unknown) => mod.log(`recall keeps each agent's settings from before an agent file changed, as reading the agent files failed: ${String(error)}`, { level: 'warning' }))
    })

    resync('setup')
  },
})
