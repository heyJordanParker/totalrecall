import { setSystemTime } from 'bun:test'
import { DeviceId, SessionId, providers, sessions } from '../node_modules/@cmodjs/core/mod.js'
import { testMod, type FakeProvider, type TestedMod } from '../node_modules/@cmodjs/core/testing.js'
import type { TotalrecallState } from '../src/state.js'
import { claudeCodeOf } from '../node_modules/@cmodjs/core/testing/claude-code.js'
import { totalrecall } from '../src/mod.js'

export const VIEW = '<chat>\n0+1|user: hello\n</chat>'
export type Oneclaude = { refusal?: string; refused: number; calls: number; saved: object[]; taken: object[]; stall?: 'before it saves' | 'once it saved'; silence?: 'never answers' | 'fails'; stalled: ((error: Error) => void)[] }
type Agent = { name: string; settings: Record<string, string> }
export const get = sessions.get

export const cleanUp = (): void => {
  setSystemTime()
  sessions.get = get
}

const HERE = '3043f03e21e649498c090b10de6b410d'
export const AGENT = 'ag_architect'
const ARCHITECT = [{ name: 'architect', settings: { recall: 'user', history: 'branched' } }]

export const records = (fields: Record<string, Record<string, unknown>>): void => {
  const before = sessions.get
  sessions.get = (async (id: SessionId) => {
    const added = fields[String(id)]
    if (added === undefined) return before.call(sessions, id)
    const found = await before.call(sessions, id).catch(() => ({ id, metadata: {} }))
    return new Proxy(found, { get: (record, key) => (typeof key === 'string' && key in added ? added[key] : Reflect.get(record, key)) })
  }) as typeof sessions.get
}

const nameAgent = (): void => {
  const before = sessions.get
  sessions.get = (async (id: SessionId) => {
    const found = await before.call(sessions, id)
    return String(found.forkedFrom ?? found.id) === 'test-session' ? new Proxy(found, { get: (record, key) => (key === 'agent' ? AGENT : Reflect.get(record, key)) }) : found
  }) as typeof sessions.get
}

const asBranchOf = (source: string): void => records({ 'test-session': { forkedFrom: SessionId.parse(source), agent: AGENT }, [source]: { agent: AGENT } })

type Stored = { id: string; revision: { edits: number; hash: string }; isDeleted: boolean; body: { holder?: string; at?: string } }

export const documents = (held: Record<string, string> = {}, at = '2025-12-31T00:00:00.000Z', list = AGENT) => {
  const stored = new Map<string, Stored>()
  const put = async (_: string, { id, body, base, isDeleted = false }: { id: string; body: Stored['body']; base: Stored['revision'] | null; isDeleted?: boolean }): Promise<Stored> => {
    const last = stored.get(id)
    const isNewest = last === undefined ? base === null : base === null ? last.isDeleted : base.hash === last.revision.hash
    if (!isNewest) throw new Error(`${id} has a newer revision.`)
    const edits = (last?.revision.edits ?? 0) + 1
    const written = { id, revision: { edits, hash: `${edits}-${crypto.randomUUID()}` }, isDeleted, body }
    stored.set(id, written)
    return written
  }
  const kept = (prefix: string): Stored[] => [...stored.values()].filter(({ id, isDeleted }) => !isDeleted && id.startsWith(prefix))
  for (const [name, holder] of Object.entries(held)) stored.set(`${list}/${name}`, { id: `${list}/${name}`, revision: { edits: 1, hash: '1' }, isDeleted: false, body: { holder, at } })
  const methods = {
    create: async () => ({}),
    setRevisionLimit: async () => null,
    get: async (_: string, id: string) => kept(id).find((each) => each.id === id) ?? null,
    all: async (_: string, { prefix = '' }: { prefix?: string } = {}) => kept(prefix),
    put,
  }
  return {
    provider: { name: 'cmod/Database', mod: 'cmod', program: 'documents', methods: Object.fromEntries(Object.keys(methods).map((name) => [name, (...args: never[]) => (methods[name as keyof typeof methods] as (...given: never[]) => unknown)(...args)])) },
    methods,
    holders: (): Record<string, string> => Object.fromEntries(kept(`${list}/`).map(({ id, body }) => [id.slice(list.length + 1), body.holder!])),
  }
}
export type Documents = ReturnType<typeof documents>


export const setup = (options: { stored?: Documents; folds?: object[]; lostPulls?: boolean[]; setUpAt?: string; onDevice?: { id: string; name: string }; alsoOn?: { id: string; name: string };  isServing?: boolean; agents?: Agent[]; state?: object; status?: string; hasBackgroundWork?: boolean; sessions?: object[]; mail?: object[]; messages?: object[]; providers?: object[]; processStartedAt?: string; metadata?: object; branchOf?: string; saved?: object; taken?: object } = {}) => {
  if (options.branchOf !== undefined) asBranchOf(options.branchOf)
  setSystemTime(new Date(options.setUpAt ?? '2025-12-31T00:00:00.000Z'))
  const stored = options.stored ?? documents()
  const filters: { method: string; input: object }[] = []
  const asked: { method: string; args: unknown[]; device: string }[] = []
  const folds = [...(options.folds ?? [])]
  const lostPulls = [...(options.lostPulls ?? [])]
  const pulls: string[] = []
  const working: unknown[] = []
  const lines: unknown[] = []
  const device = options.onDevice?.name ?? 'mac-studio'
  const answers: Record<string, (body: Record<string, unknown>) => { args: unknown[]; answer: unknown }> = {
    '/zoom': ({ history, zoom }) => ({ args: [history, zoom], answer: [{ type: 'text', text: '0+1|user: hello' }] }),
    '/date': ({ history, id }) => ({ args: [history, id], answer: 'Friday' }),
    '/view': ({ history, session }) => ({ args: [history, session], answer: VIEW }),
    '/agent': ({ history, name }) => ({ args: [history, name], answer: name === 'Check the ads' ? CHECKER : null }),
  }
  const copy = {
    program: 'totalrecall',
    ...(options.onDevice === undefined ? {} : { device: options.onDevice }),
    fetch: ({ path, body }: { path: string; body?: string }) => {
      const input = JSON.parse(body ?? '{}') as Record<string, unknown>
      if (path === '/holds') return { status: 200, text: JSON.stringify({ holds: true, home: null }) }
      if (path === '/folds') {
        pulls.push(String(input['session']))
        working.push(input['working'])
        if (lostPulls.shift() === true) return { status: 502, text: 'The connection closed.' }
        lines.push(input['lines'])
        return { status: 200, text: JSON.stringify(folds.shift() ?? { waitMs: 30_000 }) }
      }
      const answered = answers[path]?.(JSON.parse(body ?? '{}') as Record<string, unknown>)
      if (answered === undefined) return { status: 404, text: 'No such route.' }
      asked.push({ method: path.slice(1), args: answered.args, device })
      return { status: 200, text: JSON.stringify(answered.answer) }
    },
  }
  const ran: string[] = []
  const oneclaude: Oneclaude = { refused: 0, calls: 0, saved: options.saved === undefined ? [] : [options.saved], taken: options.taken === undefined ? [] : [options.taken], stalled: [] }
  const change = (): void => (tested.providers as unknown as { tell(event: string, payload: object): void }[])[0]!.tell('Change', {})
  const pool = {
    take: (): void => {
      oneclaude.taken = oneclaude.saved
      change()
    },
    refuse: (reason: string): void => {
      oneclaude.saved = oneclaude.taken
      change()
      for (const stalled of oneclaude.stalled.splice(0)) stalled(new Error(reason))
    },
    passDeadline: (): void => {
      for (const stalled of oneclaude.stalled.splice(0)) stalled(new Error('oneclaude.addFilter passed its 30 s deadline'))
    },
  }
  const agents = options.agents ?? []
  const agentFiles = Object.fromEntries(agents.map((agent) => [`/test/home/.agents/agents/${agent.name}.md`, `---\nname: ${agent.name}\ndescription: ${agent.name}\n${Object.entries(agent.settings).map(([key, value]) => `${key}: ${value}\n`).join('')}---\nYou are the ${agent.name}.\n`]))
  const runsHere = options.isServing !== false && options.onDevice === undefined
  const files = { ...agentFiles, ...(runsHere ? { '/test/home/.local/share/cmod/instances/totalrecall/totalrecall.json': JSON.stringify({ address: `unix:/test/programs/${HERE}/totalrecall/totalrecall.sock` }) } : {}) }
  const tested = testMod(totalrecall, {
    files,
    ...(options.state === undefined ? {} : { state: options.state }),
    ...(options.status === undefined ? (options.sessions === undefined ? {} : { sessions: options.sessions as never }) : { sessions: [{ id: 'test-session', isRunning: true, process: { pid: 4242, startedAt: options.processStartedAt ?? '2026-12-11T09:00:00.000Z', status: options.status, hasBackgroundWork: options.hasBackgroundWork ?? false }, ...(options.metadata === undefined ? {} : { metadata: options.metadata }), ...(options.messages === undefined ? {} : { messages: options.messages }) }, ...(options.sessions ?? [])] as never }),
    ...(options.mail === undefined ? {} : { mail: options.mail as never }),
    providers: [{ name: 'oneclaude/Filters', mod: 'oneclaude', methods: { state: async () => (oneclaude.silence === undefined ? { saved: oneclaude.saved, taken: oneclaude.taken } : oneclaude.silence === 'fails' ? Promise.reject(new Error('oneclaude stopped.')) : new Promise(() => {})) } }, ...(options.providers ?? []), stored.provider] as never,
    ...(options.isServing === false ? {} : { programs: (options.alsoOn === undefined ? [copy] : [copy, { ...copy, device: options.alsoOn }]) as never }),
    dependencies: {
      oneclaude: {
        addFilter: async (input: object) => {
          oneclaude.calls += 1
          if (oneclaude.refusal !== undefined) {
            oneclaude.refused += 1
            throw new Error(oneclaude.refusal)
          }
          if (oneclaude.stall !== 'before it saves') {
            filters.push({ method: 'addFilter', input: structuredClone(input) })
            oneclaude.saved = [input]
          }
          if (oneclaude.stall !== undefined) {
            if (oneclaude.stall === 'once it saved') change()
            return new Promise<void>((_, reject) => void oneclaude.stalled.push(reject))
          }
          pool.take()
        },
      } as never,
    },
  })
  tested.fakes.device.read = async () => ({ id: DeviceId.parse(HERE), name: 'mac-studio', os: 'darwin', arch: 'arm64' })
  tested.fakes.process.spawn = (() => {
    const output = (async function* () {
      yield { stream: 'stdout', text: 'held\n' }
    })()
    return Object.assign(output, { result: Promise.resolve({ code: 0, signal: null }) })
  }) as never
  tested.fakes.command.run = (async ({ command }: { command: string }) => {
    ran.push(command)
    return {}
  }) as never
  tested.fakes.session.usage = (async () => ({ startedAt: Date.now(), context: { window: 1_000_000, breakdown: { agents: agents.map((agent) => ({ agentType: agent.name, source: 'userSettings' })) } }, rateLimits: [] })) as never
  return { tested, stored, filters, asked, ran, oneclaude, pool, pulls, working, lines }
}

const MINUTE = 60_000

export const clockOf = (tested: ReturnType<typeof setup>['tested']) => {
  const timers = new Set<{ at: number; fire: () => unknown }>()
  tested.fakes.clock.after = ((ms: number, fire: () => unknown) => {
    if (ms < 1000) {
      const real = setTimeout(fire, ms)
      return { cancel: () => clearTimeout(real) }
    }
    const timer = { at: Date.now() + ms, fire }
    timers.add(timer)
    return { cancel: () => timers.delete(timer) }
  }) as never
  return async (minutes: number): Promise<void> => {
    await tested.settle()
    const end = Date.now() + minutes * MINUTE
    for (;;) {
      const next = [...timers].filter(({ at }) => at <= end).sort((one, other) => one.at - other.at)[0]
      if (next === undefined) break
      timers.delete(next)
      setSystemTime(next.at)
      void next.fire()
      await tested.settle()
    }
    setSystemTime(end)
    await tested.settle()
  }
}

export const CHECKER = '5f0c8a52-7d4e-4c3b-9a61-2e8d4f1b7c90'
export const metadataOf = (filters: { method: string; input: object }[]): Record<string, unknown> => (filters.at(-1)!.input as { metadata: Record<string, unknown> }).metadata
export const shownRecall = async (): Promise<unknown> => (await providers('totalrecall/Recall'))[0]!.state()
export const MAIL = { id: 7, session: 'test-session', from: 'reviewer', fromTitle: 'reviewer', type: 'prompt', text: 'Ship the release notes\nThen tell me.', via: [], asUser: false, sentAt: '2026-12-11T10:00:00.000Z' }
export const boardMail = (id: number, event: object) => ({ ...MAIL, id, from: null, fromTitle: null, text: `<board-event>${JSON.stringify(event)}</board-event>` }) as never
export const PERSON = { actor: 'person', principal: 'person' }

export const channelOf = (thread: string): string => thread.split('-')[0]!

export const posted = (id: number, thread: string, text: string, by: object = PERSON) =>
  boardMail(id, { type: 'message.posted', payload: { by }, message: { id: `${thread}-${id}`, channel: channelOf(thread), thread, re: thread, text } })

export const starts = (tested: TestedMod<TotalrecallState, readonly FakeProvider[]>): number =>
  tested.calls.filter(({ call, args }) => call === 'cmod.call' && (args[0] as { method: string }).method === 'cmod:start').length

export const acted = (tested: TestedMod<TotalrecallState, readonly FakeProvider[]>, act: string): string[] =>
  tested.calls.flatMap(({ call, args }) => {
    if (call !== 'cmod.call') return []
    const { method, input } = args[0] as { method: string; input: { action: string; session: string } }
    return method === 'cmod:act' && input.action === act ? [input.session] : []
  })

export const released = (tested: TestedMod<TotalrecallState, readonly FakeProvider[]>): string[] => acted(tested, 'release')

const runAsArchitect = ({ fakes: { session } }: ReturnType<typeof setup>['tested']): void => {
  session.info = async () => ({ transcriptPath: '/test/transcripts/test-session.jsonl', agentType: 'architect' })
}

export const branched = async (given: { sessions?: object[]; mail?: object[]; messages?: object[]; providers?: object[]; processStartedAt?: string; stored?: Documents; state?: { session: TotalrecallState['session'] } } = {}) => {
  nameAgent()
  const set = setup({ ...given, status: 'ready', agents: ARCHITECT })
  runAsArchitect(set.tested)
  await claudeCodeOf(set.tested).fire('SessionStart', { source: 'startup', agent_type: 'architect' })
  await set.tested.settle()
  return set
}

export const branchOf = async (main: string, id: string, given: { stored: Documents; providers?: object[]; sessions?: object[] }) => {
  records({ [id]: { forkedFrom: SessionId.parse(main), agent: AGENT }, [main]: { agent: AGENT } })
  const { tested } = setup({ ...given, agents: ARCHITECT })
  runAsArchitect(tested)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'fork', session_id: id, agent_type: 'architect' })
  await tested.settle()
  return tested
}
