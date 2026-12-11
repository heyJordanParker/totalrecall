import { agents, commands, defineMod, device, http, sessions, settings } from '../node_modules/@cmodjs/core/mod.js'
import { program } from '../node_modules/@cmodjs/core/jobs/program.js'
import { slashCommand } from '../node_modules/@cmodjs/core/jobs/slash-command.js'
import { tool } from '../node_modules/@cmodjs/core/jobs/tool.js'
import { initialState } from './state.js'

const NAME = 'totalrecall'
const PORT = 8320
const LOCAL_POOL = 'http://127.0.0.1:8317'
const FILTER = `http://127.0.0.1:${PORT}`
const COMPACT_AT = 0.8

const poolHost = async (): Promise<string> => {
  const env = (await settings.user.read())['env']
  const base = typeof env === 'object' && env !== null ? (env as Record<string, unknown>)['ANTHROPIC_BASE_URL'] : undefined
  return new URL(typeof base === 'string' && base !== '' ? base : LOCAL_POOL).hostname
}

const MEMORIES = ['global', 'user', 'project', 'local'] as const
type Memory = (typeof MEMORIES)[number]
const LINES = ['linear', 'branched'] as const
type Lines = (typeof LINES)[number]
type Recall = { readonly memory?: Memory | 'off'; readonly team?: string; readonly history?: Lines; readonly copyOf?: string }
const FIRST_LINE_CHARACTERS = 80
const HOME = /^(\/Users\/[^/]+|\/home\/[^/]+|\/root)(?=\/|$)/

const recallIn = (value: unknown): Recall => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Recall) : {})


const keptTokens = async (): Promise<number> => {
  const turns = await (await sessions.current.context()).turns()
  const messages = (await Promise.all(turns.map((turn) => turn.messages()))).flat()
  return JSON.stringify(messages).length / 4
}

export const totalrecall = defineMod({
  name: NAME,
  state: initialState,

  setup(mod) {
    mod.use(program({ command: ['totalrecall', 'serve'], isService: true }))

    let history = 'everything'
    const post = async (path: string, input: object): Promise<unknown> => {
      const response = await http.fetch(`http://${await poolHost()}:${PORT}${path}`, { method: 'POST', body: JSON.stringify({ ...input, history }) })
      if (response.status !== 200) throw new Error(`${NAME}: the program answered ${response.status}: ${response.text}`)
      return JSON.parse(response.text)
    }

    const read = new Map<string, Promise<Recall>>()
    const agentRecall = (): Promise<Recall> => {
      const type = sessions.current.agentType
      if (type === undefined) return Promise.resolve({})
      const known = read.get(type) ?? agents.list().then((listed) => recallIn(listed.find((agent) => agent.name === type)?.metadata))
      read.set(type, known)
      return known.catch((error: unknown) => {
        read.delete(type)
        throw error
      })
    }

    let computer: string | undefined
    const computerOf = async (): Promise<string> => (computer ??= (await device.read()).name)
    const deviceOf = async (): Promise<string> => `${await computerOf()}:${sessions.current.cwd}`

    const own = (): Recall => recallIn(sessions.current.metadata[NAME])
    const memoryOf = async (): Promise<{ memory?: Memory; team?: string; isBranched: boolean }> => {
      const agent = await agentRecall()
      const memory = own().memory ?? agent.memory
      return { memory: memory === 'off' ? undefined : memory, team: own().team ?? agent.team, isBranched: (own().history ?? agent.history) === 'branched' }
    }
    const remember = (change: Recall): Promise<void> => sessions.current.update({ metadata: { ...own(), ...change } })

    const historyOf = async (memory: Memory, team: string | undefined): Promise<string> => {
      if (memory === 'global') return 'everything'
      const name = team ?? sessions.current.agentType ?? 'claude'
      if (memory === 'user') return `user/${name}`
      if (memory === 'project') return `project/${name}/${sessions.current.project.replace(HOME, '~')}`
      return `local/${name}/${await computerOf()}:${sessions.current.project}`
    }

    const addTools = (): void => {
      if (mod.state.memory.hasTools) return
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
          execute: async (input) => ((await post('/zoom', input)) as { content: unknown[] }).content,
        }),
      )
      mod.use(
        tool({
          name: 'date',
          description: 'The date and time of message id.',
          inputSchema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] },
          isDeferred: false,
          execute: async (input) => ((await post('/date', input)) as { text: string }).text,
        }),
      )
      mod.state.memory.hasTools = true
    }

    let isOn = false
    let isBranched = false
    const sync = async (): Promise<void> => {
      if (mod.state.session.isOn) {
        await remember({ memory: 'global' })
        mod.state.session.isOn = false
      }
      const { memory, team, ...lines } = await memoryOf()
      isOn = memory !== undefined
      isBranched = lines.isBranched
      if (memory !== undefined) {
        history = await historyOf(memory, team)
        addTools()
        const copyOf = own().copyOf
        const query = new URLSearchParams({
          device: await deviceOf(),
          history,
          ...(team === undefined || memory === 'global' ? {} : { agent: sessions.current.agentType ?? 'claude' }),
          ...(isBranched ? { branched: '1' } : {}),
          ...(copyOf === undefined ? {} : { copyOf }),
        })
        await mod.dependencies.oneclaude.addFilter({ name: NAME, url: `${FILTER}/on?${query}`, responses: true, timeoutSeconds: 120, failOpen: true })
      } else if (mod.state.memory.hasTools) {
        await mod.dependencies.oneclaude.addFilter({ name: NAME, url: `${FILTER}/strip`, timeoutSeconds: 120, failOpen: true })
      } else {
        await mod.dependencies.oneclaude.removeFilter({ name: NAME })
      }
    }

    sessions.current.beforePrompt(async () => {
      await sync()
      return undefined
    })

    sessions.current.beforeContextEnd(async () => {
      if (!isOn) return undefined
      const view = await post('/view', { session: sessions.current.id }).then((answer) => (answer as { text: string }).text, () => undefined)
      return view === undefined
        ? { refuse: 'Total recall can\'t reach its program, so a compaction now would drop turns the chat hasn\'t logged yet. Try again once it answers.' }
        : { summary: view }
    })

    sessions.current.beforeMail(async (mail) => {
      if (!isOn || !isBranched || own().copyOf !== undefined || sessions.current.process?.status !== 'running') return undefined
      const { memory, team } = await memoryOf()
      const copy = await sessions.start({
        fork: { source: sessions.current.id },
        title: (mail.text.split('\n').find((line) => line.trim() !== '') ?? sessions.current.title).trim().slice(0, FIRST_LINE_CHARACTERS),
        ...(sessions.current.agentType === undefined ? {} : { agentType: sessions.current.agentType }),
        metadata: { ...own(), ...(memory === undefined ? {} : { memory }), ...(team === undefined ? {} : { team }), history: 'branched', copyOf: String(sessions.current.id) },
      })
      return { session: copy.id }
    })

    sessions.current.onTurnEnd(async () => {
      if (isOn && own().copyOf !== undefined) {
        await sessions.current.end()
        return
      }
      if (!isOn) return
      const { contextWindow } = await sessions.current.usage()
      if (contextWindow.size === undefined || (await keptTokens()) < contextWindow.size * COMPACT_AT) return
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
          await sync()
          return isOn ? `Total recall is on. This session's history is ${history}${isBranched ? ', branched' : ''}.` : 'Total recall is off in this session.'
        },
      }),
    )

    sessions.current.onSessionStart(() => sync())
    agents.onChange(() => read.clear())

    sync().catch((error: unknown) => mod.log(`could not add the filter at start: ${String(error)}`))
  },
})
