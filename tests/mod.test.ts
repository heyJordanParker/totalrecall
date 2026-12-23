import { afterEach, expect, setSystemTime, test } from 'bun:test'
import { agents, BelowPrompt, DeviceId, fs, Note, Prompt, Reply, SessionId, providers, sessions, ToolCall, ToolResult } from '../node_modules/@cmodjs/core/mod.js'
import { testMod, type FakeProvider, type TestedMod } from '../node_modules/@cmodjs/core/testing.js'
import type { TotalrecallState } from '../src/state.js'
import { claudeCodeOf } from '../node_modules/@cmodjs/core/testing/claude-code.js'
import { totalrecall } from '../src/mod.js'

const VIEW = '<chat>\n0+1|user: hello\n</chat>'

type Oneclaude = { refusal?: string; refused: number; calls: number; saved: object[]; taken: object[]; stall?: 'before it saves' | 'once it saved'; silence?: 'never answers' | 'fails'; stalled: ((error: Error) => void)[] }

type Agent = { name: string; settings: Record<string, string> }

const POOL_HOST = { id: 'pool-host-id', name: 'pool-host' }

const get = sessions.get
afterEach(() => {
  setSystemTime()
  sessions.get = get
})

const AGENT = 'ag_architect'
const records = (fields: Record<string, Record<string, unknown>>): void => {
  const before = sessions.get
  sessions.get = (async (id: SessionId) => {
    const added = fields[String(id)]
    if (added === undefined) return before.call(sessions, id)
    const found = await before.call(sessions, id).catch(() => ({ id, metadata: {} }))
    return new Proxy(found, { get: (record, key) => (typeof key === 'string' && key in added ? added[key] : Reflect.get(record, key)) })
  }) as typeof sessions.get
}
const asBranchOf = (source: string): void => records({ 'test-session': { forkedFrom: SessionId.parse(source), agent: AGENT }, [source]: { agent: AGENT } })

const setup = (options: { folds?: object[]; lostPulls?: boolean[]; lostLines?: number; setUpAt?: string; onDevice?: { id: string; name: string }; alsoOn?: { id: string; name: string };  isServing?: boolean; agents?: Agent[]; state?: object; status?: string; hasBackgroundWork?: boolean; sessions?: object[]; mail?: object[]; messages?: object[]; providers?: object[]; processStartedAt?: string; metadata?: object; branchOf?: string; saved?: object; taken?: object } = {}) => {
  if (options.branchOf !== undefined) asBranchOf(options.branchOf)
  setSystemTime(new Date(options.setUpAt ?? '2025-12-31T00:00:00.000Z'))
  const filters: { method: string; input: object }[] = []
  const asked: { method: string; args: unknown[]; device: string }[] = []
  const folds = [...(options.folds ?? [])]
  const lostPulls = [...(options.lostPulls ?? [])]
  const pulls: string[] = []
  const working: unknown[] = []
  let lostLines = options.lostLines ?? 0
  const lines: { id: unknown; answer: unknown }[] = []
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
      if (path === '/fold') {
        pulls.push(String(input['session']))
        working.push(input['working'])
        if (lostPulls.shift() === true) return { status: 502, text: 'The connection closed.' }
        return { status: 200, text: JSON.stringify(folds.shift() ?? { waitMs: 30_000 }) }
      }
      if (path === '/line') {
        if (lostLines-- > 0) return { status: 502, text: 'The connection closed.' }
        lines.push({ id: input['id'], answer: input['answer'] })
        return { status: 200, text: '{}' }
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
  const files = Object.fromEntries(agents.map((agent) => [`/test/home/.agents/agents/${agent.name}.md`, `---\nname: ${agent.name}\ndescription: ${agent.name}\n${Object.entries(agent.settings).map(([key, value]) => `${key}: ${value}\n`).join('')}---\nYou are the ${agent.name}.\n`]))
  const tested = testMod(totalrecall, {
    files,
    ...(options.state === undefined ? {} : { state: options.state }),
    ...(options.status === undefined ? (options.sessions === undefined ? {} : { sessions: options.sessions as never }) : { sessions: [{ id: 'test-session', isRunning: true, process: { pid: 4242, startedAt: options.processStartedAt ?? '2026-12-11T09:00:00.000Z', status: options.status, hasBackgroundWork: options.hasBackgroundWork ?? false }, ...(options.metadata === undefined ? {} : { metadata: options.metadata }), ...(options.messages === undefined ? {} : { messages: options.messages }) }, ...(options.sessions ?? [])] as never }),
    ...(options.mail === undefined ? {} : { mail: options.mail as never }),
    providers: [{ name: 'oneclaude/Filters', mod: 'oneclaude', methods: { state: async () => (oneclaude.silence === undefined ? { saved: oneclaude.saved, taken: oneclaude.taken } : oneclaude.silence === 'fails' ? Promise.reject(new Error('oneclaude stopped.')) : new Promise(() => {})) } }, ...(options.providers ?? [])] as never,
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
  tested.fakes.device.read = async () => ({ id: DeviceId.parse('3043f03e21e649498c090b10de6b410d'), name: 'mac-studio', os: 'darwin', arch: 'arm64' })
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
  return { tested, filters, asked, ran, oneclaude, pool, pulls, working, lines }
}

const clockOf = (tested: ReturnType<typeof setup>['tested']) => {
  let timers: { ms: number; fire: () => unknown }[] = []
  tested.fakes.clock.after = ((ms: number, fire: () => unknown) => {
    const immediate = ms < 1000 ? setTimeout(fire, ms) : undefined
    const timer = { ms, fire }
    if (immediate === undefined) timers.push(timer)
    return { cancel: () => (clearTimeout(immediate), void (timers = timers.filter((each) => each !== timer))) }
  }) as never
  const rests = [1000, 2000, 4000, 8000, 16_000]
  return {
    rests: (): number[] => timers.map(({ ms }) => ms).filter((ms) => rests.includes(ms)),
    pass: async (ms: number): Promise<void> => {
      const due = timers.filter((timer) => timer.ms === ms)
      timers = timers.filter((timer) => timer.ms !== ms)
      for (const { fire } of due) fire()
      await tested.settle()
    },
  }
}

const CHECKER = '5f0c8a52-7d4e-4c3b-9a61-2e8d4f1b7c90'

test('zoom with a subagent’s name reads that subagent’s own session through cmod', async () => {
  const messages = [
    { type: Prompt, text: 'Check every ad.' },
    { type: ToolCall, callId: 'c1', name: 'Bash', input: { command: 'ads list' } },
    { type: ToolResult, callId: 'c1', name: 'Bash', input: { command: 'ads list' }, output: '13 ads, all live' },
    { type: Reply, text: 'All 13 ads are live.' },
  ]
  const { tested, asked } = setup({ sessions: [{ id: CHECKER, title: 'Check the ads', messages }] })
  await tested.type('/totalrecall')
  expect(await tested.callTool('zoom', { id: 'Check the ads' })).toEqual({
    result: [{ type: 'text', text: 'user: Check every ad.\n\ntool: Bash {"command":"ads list"}\n\necho: 13 ads, all live\n\nclaude: All 13 ads are live.' }],
  })
  expect(await tested.callTool('zoom', { id: 'Check the boats' })).toEqual({ result: [{ type: 'text', text: '0+1|user: hello' }] })
  expect(asked.map(({ method, args }) => [method, ...args])).toEqual([
    ['agent', 'everything', 'Check the ads'],
    ['agent', 'everything', 'Check the boats'],
    ['zoom', 'everything', { id: 'Check the boats' }],
  ])
})

const metadataOf = (filters: { method: string; input: object }[]): Record<string, unknown> => (filters.at(-1)!.input as { metadata: Record<string, unknown> }).metadata

test('/totalrecall puts the session through the filter on the global history, and gives Claude zoom and date', async () => {
  const { tested, filters, asked } = setup()
  expect(await tested.type('/totalrecall')).toMatchObject({ text: 'Total recall is on. This session\'s history is everything.' })
  expect(filters.at(-1)).toEqual({ method: 'addFilter', input: { name: 'totalrecall', interface: 'totalrecall/Filter', metadata: metadataOf(filters), responses: true, timeoutSeconds: 120, failOpen: true } })
  expect(metadataOf(filters)['device']).toStartWith('mac-studio:/')
  expect(metadataOf(filters)['history']).toBe('everything')
  expect(await tested.callTool('zoom', { id: 0, n: 1 })).toEqual({ result: [{ type: 'text', text: '0+1|user: hello' }] })
  expect(await tested.callTool('date', { id: 0 })).toEqual({ result: 'Friday' })
  expect(asked).toEqual([
    { method: 'zoom', args: ['everything', { id: 0, n: 1 }], device: 'mac-studio' },
    { method: 'date', args: ['everything', 0], device: 'mac-studio' },
  ])
})

test('a session whose chat another computer serves reaches that computer’s program through cmod', async () => {
  const { tested, filters, asked } = setup({ onDevice: POOL_HOST })
  await tested.type('/totalrecall')
  expect(await tested.callTool('zoom', { id: 0, n: 1 })).toEqual({ result: [{ type: 'text', text: '0+1|user: hello' }] })
  expect(asked.map(({ device }) => device)).toEqual(['pool-host'])
})

test('two computers that each hold a chat leave the session with no filter, and the Log names both', async () => {
  const { tested, filters } = setup({ onDevice: POOL_HOST, alsoOn: { id: 'old-host-id', name: 'old-host' } })
  await tested.start()
  await sessions.current.update({ metadata: { memory: 'global' } })
  await tested.settle()
  expect(filters.some(({ method }) => method === 'addFilter')).toBe(false)
  expect(tested.shown.debug.filter((line) => line.includes('pool-host and old-host each hold a chat') && line.includes('recall stays'))).not.toEqual([])
})

test('turning it off mid-session keeps the filter only to take its tools out', async () => {
  const { tested, filters } = setup()
  await tested.type('/totalrecall')
  expect(await tested.type('/totalrecall')).toMatchObject({ text: 'Total recall is off in this session.' })
  expect(filters.at(-1)).toEqual({ method: 'addFilter', input: { name: 'totalrecall', interface: 'totalrecall/Filter', metadata: { strip: true }, timeoutSeconds: 120, failOpen: true } })
})

test('a session that runs an agent whose file sets a memory starts on that agent’s history', async () => {
  const { tested, filters, asked } = setup({ agents: [{ name: 'architect', settings: { recall: 'user' } }] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', agent_type: 'architect' })
  await tested.settle()
  expect(metadataOf(filters)['history']).toBe('user/architect')
  expect(metadataOf(filters)['agent']).toBeUndefined()
  await tested.callTool('date', { id: 0 })
  expect(asked.at(-1)!.args).toEqual(['user/architect', 0])
})

test('a project memory is one per agent and project, the same on every computer that keeps the project under its home', async () => {
  const { tested, filters } = setup({ agents: [{ name: 'architect', settings: { recall: 'project' } }] })
  await tested.moveTo('/Users/me/Developer/shop')
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', agent_type: 'architect' })
  await tested.settle()
  expect(metadataOf(filters)['history']).toBe('project/architect/~/Developer/shop')
})

test('a local memory is one per agent and folder on this computer', async () => {
  const { tested, filters } = setup({ agents: [{ name: 'triage', settings: { recall: 'local' } }] })
  await tested.moveTo('/Users/me/Developer/shop')
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', agent_type: 'triage' })
  await tested.settle()
  expect(metadataOf(filters)['history']).toBe('local/triage/mac-studio:/Users/me/Developer/shop')
})

test('agents of one team share its history, and each message names the agent that wrote it', async () => {
  const { tested, filters } = setup({ agents: [{ name: 'orchestrator', settings: { recall: 'project', team: 'shop' } }] })
  await tested.moveTo('/home/me/shop')
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', agent_type: 'orchestrator' })
  await tested.settle()
  expect(metadataOf(filters)['history']).toBe('project/shop/~/shop')
  expect(metadataOf(filters)['agent']).toBe('orchestrator')
})

test('a global session names its agent to the filter, as a team does', async () => {
  const { tested, filters } = setup({ agents: [{ name: 'reviewer', settings: { recall: 'global' } }] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', agent_type: 'reviewer' })
  await tested.settle()
  expect(metadataOf(filters)['history']).toBe('everything')
  expect(metadataOf(filters)['agent']).toBe('reviewer')
})

test('a global session with no agent names itself claude to the filter', async () => {
  const { tested, filters } = setup()
  await tested.type('/totalrecall')
  expect(metadataOf(filters)['agent']).toBe('claude')
})

test('a cto session whose recall entry names reviewer runs as reviewer, on reviewer’s memory', async () => {
  const { tested, filters } = setup({ agents: [{ name: 'cto', settings: {} }, { name: 'reviewer', settings: { recall: 'global' } }] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', agent_type: 'cto' })
  await tested.settle()
  await sessions.current.update({ metadata: { agent: 'reviewer' } })
  await tested.settle()
  expect(metadataOf(filters)['history']).toBe('everything')
  expect(metadataOf(filters)['agent']).toBe('reviewer')
})

test('a session’s recall entry names the agent its own history belongs to', async () => {
  const { tested, filters } = setup({ agents: [{ name: 'cto', settings: {} }] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', agent_type: 'cto' })
  await tested.settle()
  await sessions.current.update({ metadata: { memory: 'user', agent: 'reviewer' } })
  await tested.settle()
  expect(metadataOf(filters)['history']).toBe('user/reviewer')
  expect(metadataOf(filters)['agent']).toBeUndefined()
})

test('the session’s own value wins over its agent’s, and /totalrecall off turns an agent’s recall off', async () => {
  const { tested, filters } = setup({ agents: [{ name: 'architect', settings: { recall: 'user' } }] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', agent_type: 'architect' })
  await tested.settle()
  expect(await tested.type('/totalrecall global')).toMatchObject({ text: 'Total recall is on. This session\'s history is everything.' })
  expect(await tested.type('/totalrecall off')).toMatchObject({ text: 'Total recall is off in this session.' })
  expect(filters.at(-1)!.input).toMatchObject({ metadata: { strip: true } })
  expect(await tested.type('/totalrecall')).toMatchObject({ text: 'Total recall is on. This session\'s history is user/architect.' })
})

test('totalrecall draws nothing of its own, as the rendering mods draw its recall', async () => {
  const { tested } = setup()
  await tested.start()
  await tested.type('/totalrecall project branched')
  expect((await tested.lines(BelowPrompt)).join('\n')).not.toContain('recall')
})

test('a metadata change from outside the session turns recall on without /totalrecall', async () => {
  const { tested, filters } = setup()
  await tested.start()
  expect(filters.some(({ method }) => method === 'addFilter')).toBe(false)
  await sessions.current.update({ metadata: { memory: 'global' } })
  await tested.settle()
  expect(metadataOf(filters)['history']).toBe('everything')
})

const shownRecall = async (): Promise<unknown> => (await providers('totalrecall/Recall'))[0]!.state()

test('a recall change oneclaude refuses leaves the footer on the recall the pool took, and says why in the Log', async () => {
  const { tested, oneclaude } = setup()
  await tested.type('/totalrecall')
  oneclaude.refusal = 'the pool refused it.'
  await sessions.current.update({ metadata: { memory: 'off' } })
  await tested.settle()
  expect(await shownRecall()).toEqual({ scope: 'global', isBranched: false })
  expect(tested.shown.debug).toContain('totalrecall: recall stays global, and the change goes again: oneclaude: the pool refused it. Trigger: metadata change. Session entry: {"memory":"off"}. Agent: none.')
})

test('a recall change made while oneclaude installs lands once oneclaude is ready', async () => {
  const { tested, filters, oneclaude } = setup()
  await tested.type('/totalrecall')
  const timers: { ms: number; fire: () => void }[] = []
  tested.fakes.clock.after = (ms: number, fire: () => void) => (timers.push({ ms, fire }), { cancel: () => undefined })
  const second = async () => {
    for (const timer of timers.filter(({ ms }) => ms <= 1000)) {
      timers.splice(timers.indexOf(timer), 1)
      timer.fire()
    }
    await tested.settle()
  }
  oneclaude.refusal = "oneclaude is installing. Try again when it's ready."
  await sessions.current.update({ metadata: { memory: 'off' } })
  while (oneclaude.refused === 0) await second()
  await second()
  delete oneclaude.refusal
  await second()
  await second()
  expect(metadataOf(filters)).toEqual({ strip: true })
  let shown: unknown = 'unread'
  void shownRecall().then((recall) => (shown = recall))
  while (shown === 'unread') await second()
  expect(shown).toBeNull()
  expect(tested.shown.debug.filter((line) => line.includes('recall stays'))).toEqual([])
})

test('/totalrecall refuses a memory it does not know', async () => {
  const { tested } = setup()
  expect(await tested.type('/totalrecall team')).toMatchObject({ text: 'totalrecall takes global, user, project, local, or off, and linear or branched, not team.' })
})

test('a session that runs an agent with no memory starts with total recall off', async () => {
  const { tested, filters } = setup({ agents: [{ name: 'architect', settings: { recall: 'user' } }] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', agent_type: 'Explore' })
  await tested.settle()
  expect(filters).toEqual([])
})

test('the session’s recall entry holds only the person’s settings, which recall running from an agent file never writes', async () => {
  const { tested } = setup({ agents: [{ name: 'architect', settings: { recall: 'user' } }] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', agent_type: 'architect' })
  await tested.settle()
  expect(sessions.current.metadata['totalrecall']).toBeUndefined()
  await tested.type('/totalrecall off')
  await tested.settle()
  expect(sessions.current.metadata['totalrecall']).toEqual({ memory: 'off' })
})

test('/totalrecall keeps the settings cmod stores when the session’s own copy reads empty, as right after a reload', async () => {
  const { tested } = setup({ status: 'ready', metadata: { totalrecall: { memory: 'user', team: 'reviewers', agent: 'reviewer' } } })
  await tested.start()
  await tested.settle()
  const stored = sessions.current.metadata
  sessions.get = (async (id: SessionId) => new Proxy(await get.call(sessions, id), { get: (record, key) => (key === 'metadata' ? stored : Reflect.get(record, key)) })) as typeof sessions.get
  const own = Object.getOwnPropertyDescriptor(sessions.current, 'metadata')
  Object.defineProperty(sessions.current, 'metadata', { configurable: true, get: () => ({}) })
  try {
    await tested.type('/totalrecall branched')
  } finally {
    if (own === undefined) delete (sessions.current as { metadata?: unknown }).metadata
    else Object.defineProperty(sessions.current, 'metadata', own)
  }
  expect(sessions.current.metadata['totalrecall']).toEqual({ memory: 'user', team: 'reviewers', agent: 'reviewer', history: 'branched' })
})

test('a session that never turned it on stays out of the filter', async () => {
  const { tested, filters } = setup()
  await tested.start()
  await tested.settle()
  expect(filters).toEqual([])
})

test('a session asks the model each fold its program hands out, and posts the model’s line back', async () => {
  const fold = { id: 7, system: [{ text: 'You fold a chat.', cache: true }], content: [{ type: 'text', text: '<chat>\n</chat>', cache_control: { type: 'ephemeral' } }], maxTokens: 32_000, effort: 'high', thinking: true }
  const { tested, pulls, lines } = setup({ folds: [{ folds: [fold] }] })
  const asked: unknown[] = []
  tested.fakes.model.complete = (async (request: unknown) => (asked.push(request), { isAnswered: true, text: 'user: a line', usage: {} })) as never
  await tested.add({ type: Prompt, text: 'hello' })
  await tested.settle()
  expect(asked).toEqual([{ model: 'haiku', system: [{ text: 'You fold a chat.', cache: true }], prompt: [{ role: 'user', content: fold.content }], maxTokens: 32_000, effort: 'high', thinking: true }])
  expect(lines).toEqual([{ id: 7, answer: { isAnswered: true, text: 'user: a line', usage: {} } }])
  expect(pulls).toEqual(['test-session', 'test-session'])
})

test('a fold the model fails is posted back as its failure, so the program decides whether to try again', async () => {
  const fold = { id: 3, system: [{ text: 'You fold a chat.' }], content: [{ type: 'text', text: 'x' }], maxTokens: 32_000, effort: 'high', thinking: true }
  const { tested, lines } = setup({ folds: [{ folds: [fold] }] })
  tested.fakes.model.complete = (async () => ({ isAnswered: false, reason: 'api-error', status: 529, error: 'overloaded', usage: {} })) as never
  await tested.add({ type: Prompt, text: 'hello' })
  await tested.settle()
  expect(lines).toEqual([{ id: 3, answer: { isAnswered: false, reason: 'api-error', status: 529, usage: {} } }])
})

test('a line that does not reach the program goes again with no second model call, and each pull says the session still works on it', async () => {
  const fold = { id: 9, system: [{ text: 'You fold a chat.' }], content: [{ type: 'text', text: 'x' }], maxTokens: 32_000, effort: 'high', thinking: true }
  const { tested, lines, working } = setup({ folds: [{ folds: [fold] }, { waitMs: 20_000 }], lostLines: 2 })
  const timers: { ms: number; fire: () => unknown }[] = []
  tested.fakes.clock.after = ((ms: number, fire: () => unknown) => {
    const timer = ms < 1000 ? setTimeout(fire, ms) : undefined
    if (timer === undefined) timers.push({ ms, fire })
    return { cancel: () => clearTimeout(timer) }
  }) as never
  const pass = async (ms: number): Promise<void> => {
    const due = timers.filter((timer) => timer.ms === ms)
    for (const timer of due) timers.splice(timers.indexOf(timer), 1)
    for (const timer of due) timer.fire()
    await tested.settle()
  }
  let calls = 0
  tested.fakes.model.complete = (async () => (calls++, { isAnswered: true, text: 'user: a line', usage: {} })) as never
  await tested.add({ type: Prompt, text: 'hello' })
  await tested.settle()
  await pass(1000)
  expect(lines).toEqual([])
  await pass(20_000)
  await pass(2000)
  expect(lines).toEqual([{ id: 9, answer: { isAnswered: true, text: 'user: a line', usage: {} } }])
  await pass(30_000)
  expect(working).toEqual([[], [9], [9], []])
  expect(calls).toBe(1)
})

test('every fold of one pull is asked of the model at once, and the next pull names them all', async () => {
  const fold = { system: [{ text: 'You fold a chat.' }], content: [{ type: 'text', text: 'x' }], maxTokens: 32_000, effort: 'high', thinking: true }
  const { tested, working } = setup({ folds: [{ folds: [1, 2, 3, 4, 5].map((id) => ({ ...fold, id })) }] })
  let calls = 0
  tested.fakes.model.complete = (() => (calls++, new Promise(() => {}))) as never
  await tested.add({ type: Prompt, text: 'hello' })
  await tested.settle()
  expect(calls).toBe(5)
  expect(working).toEqual([[], [1, 2, 3, 4, 5]])
})

test('a session another session holds the folds for asks again only when the program says, and logs nothing', async () => {
  const { tested, pulls } = setup()
  const timers: number[] = []
  tested.fakes.clock.after = ((ms: number, fire: () => unknown) => {
    timers.push(ms)
    const timer = ms === 30_000 ? undefined : setTimeout(fire, ms)
    return { cancel: () => clearTimeout(timer) }
  }) as never
  await tested.add({ type: Prompt, text: 'hello' })
  await tested.settle()
  expect(pulls).toEqual(['test-session'])
  expect(timers).toContain(30_000)
  expect(tested.shown.debug.filter((line) => line.includes('summar'))).toEqual([])
})

test('a session whose program does not answer asks for folds again after 1, 2, 4, 8, 16, then every 30 seconds, and logs it once until one is answered', async () => {
  const { tested, pulls } = setup({ lostPulls: [true, true, true, true, true, true, true, false, true], folds: [{ waitMs: 20_000 }] })
  const timers: { ms: number; fire: () => unknown }[] = []
  tested.fakes.clock.after = ((ms: number, fire: () => unknown) => {
    const timer = ms < 1000 ? setTimeout(fire, ms) : undefined
    if (timer === undefined) timers.push({ ms, fire })
    return { cancel: () => clearTimeout(timer) }
  }) as never
  const logged = (): number => tested.shown.debug.filter((line) => line.includes('summaries wait for the program')).length
  await tested.add({ type: Prompt, text: 'hello' })
  await tested.settle()
  const waits: number[] = []
  for (let pull = 1; pull <= 9; pull += 1) {
    expect(pulls.length).toBe(pull)
    expect(logged()).toBe(pull === 9 ? 2 : 1)
    const timer = timers.splice(0).at(-1)
    waits.push(timer!.ms)
    timer!.fire()
    await tested.settle()
  }
  expect(waits).toEqual([1000, 2000, 4000, 8000, 16_000, 30_000, 30_000, 20_000, 1000])
})

test('a recall session’s compaction starts the new context from the chat’s view, and no model runs', async () => {
  const { tested, asked } = setup()
  await tested.add({ type: Prompt, text: 'hello' })
  expect(await tested.raise.beforeContextEnd()).toBeUndefined()
  await tested.type('/totalrecall project')
  expect(await tested.raise.beforeContextEnd()).toEqual({ summary: VIEW })
  expect(asked.at(-1)).toEqual({ method: 'view', args: [expect.stringMatching(/^project\/claude\//), 'test-session'], device: 'mac-studio' })
})

test('a recall session whose program does not answer lets Claude Code compact it', async () => {
  const { tested } = setup({ isServing: false })
  await tested.add({ type: Prompt, text: 'hello' })
  await tested.type('/totalrecall')
  expect(await tested.raise.beforeContextEnd()).toBeUndefined()
})

test('a recall session compacts Claude Code’s own copy once it passes 80% of the window', async () => {
  const { tested, ran } = setup()
  tested.fakes.session.usage = (async () => ({ startedAt: Date.now(), context: { window: 1_000 }, rateLimits: [] })) as never
  await tested.type('/totalrecall')
  await tested.add({ type: Prompt, text: 'short' })
  await tested.endTurn()
  await tested.settle()
  expect(ran).toEqual([])
  await tested.add({ type: Prompt, text: 'x'.repeat(4_000) })
  await tested.endTurn()
  await tested.settle()
  expect(ran).toEqual(['compact'])
})

test('the /compact turn that ends a full context does not compact the next one again', async () => {
  const { tested, ran } = setup()
  tested.fakes.session.usage = (async () => ({ startedAt: Date.now(), context: { window: 1_000 }, rateLimits: [] })) as never
  await tested.type('/totalrecall')
  await tested.add({ type: Prompt, text: 'x'.repeat(4_000) })
  await tested.endTurn()
  await tested.settle()
  expect(ran).toEqual(['compact'])
  await tested.add({ type: Prompt, text: '/compact' })
  await tested.add({ type: Prompt, text: '<chat>\n0+1|user: hello\n</chat>' })
  await tested.endTurn()
  await tested.settle()
  await tested.compact()
  expect(ran).toEqual(['compact'])
  await tested.add({ type: Prompt, text: 'x'.repeat(4_000) })
  await tested.endTurn()
  await tested.settle()
  expect(ran).toEqual(['compact', 'compact'])
})

const MAIL = { id: 7, session: 'test-session', from: 'reviewer', fromTitle: 'reviewer', type: 'prompt', text: 'Ship the release notes\nThen tell me.', via: [], asUser: false, sentAt: '2026-12-11T10:00:00.000Z' }

const BOARD = {
  name: 'cmod/Board',
  mod: 'cmod',
  program: 'cmod',
  methods: { thread: async (_session: string, id: string) => ({ message: { id, labels: {} }, replies: [], cursor: '' }) },
}

const boardMail = (id: number, event: object) => ({ ...MAIL, id, from: null, fromTitle: null, text: `<board-event>${JSON.stringify(event)}</board-event>` }) as never
const PERSON = { actor: 'person', principal: 'person' }
const posted = (id: number, thread: string, text: string, by: object = PERSON) =>
  boardMail(id, { type: 'message.posted', payload: { by }, message: { id: `${thread}-${id}`, thread, re: thread, text } })
const unblocked = (id: number, thread: string) =>
  boardMail(id, { type: 'task.unblocked', payload: { id: thread, thread, by: PERSON }, message: { id: thread, thread, re: null, text: 'Ship the release notes' } })

const starts = (tested: TestedMod<TotalrecallState, readonly FakeProvider[]>): number =>
  tested.calls.filter(({ call, args }) => call === 'cmod.call' && (args[0] as { method: string }).method === 'cmod:start').length

const branched = async (given: { sessions?: object[]; mail?: object[]; messages?: object[]; providers?: object[]; processStartedAt?: string; state?: { session: TotalrecallState['session'] } } = {}) => {
  const set = setup({ ...given, status: 'ready', agents: [{ name: 'architect', settings: { recall: 'user', history: 'branched' } }] })
  await claudeCodeOf(set.tested).fire('SessionStart', { source: 'startup', agent_type: 'architect' })
  await set.tested.settle()
  return set
}

test('mail right after an agent file change routes on the agent’s recall it had, and the next mail on the changed one, so no mail waits for the agent files to be read', async () => {
  const ticks: (() => unknown)[] = []
  const set = setup({ status: 'ready', agents: [{ name: 'architect', settings: { recall: 'user', history: 'branched' } }] })
  set.tested.fakes.clock.every = ((_ms: number, tick: () => unknown) => {
    ticks.push(tick)
    return { cancel: () => undefined }
  }) as never
  await claudeCodeOf(set.tested).fire('SessionStart', { source: 'startup', agent_type: 'architect' })
  await set.tested.settle()
  const get = agents.get
  let read = (): void => undefined
  const reading = new Promise<void>((done) => (read = done))
  const answers: Promise<unknown>[] = []
  agents.get = (name, project) => {
    const answer = reading.then(() => get(name, project))
    answers.push(answer)
    return answer
  }
  try {
    await fs.write('/test/home/.agents/agents/architect.md', '---\nname: architect\ndescription: architect\nrecall: user\nhistory: linear\n---\nYou are the architect.\n')
    for (const tick of ticks) await tick()
    await set.tested.settle()
    expect(await set.tested.raise.beforeMail(MAIL as never)).toMatchObject({ session: expect.any(String) })
    read()
    await Promise.all(answers)
    await set.tested.settle()
  } finally {
    agents.get = get
  }
  expect(await set.tested.raise.beforeMail({ ...MAIL, id: 8, from: 'shop', fromTitle: 'shop' } as never)).toBeUndefined()
})

test('a mail another session already routed here runs here, even in a branch whose own entry has not loaded yet', async () => {
  const { tested } = await branched()
  expect(await tested.raise.beforeMail({ ...MAIL, via: ['source'] } as never)).toBeUndefined()
  expect(starts(tested)).toBe(0)
})

test('the person’s own message to a branched session runs in it', async () => {
  const { tested } = await branched()
  expect(await tested.raise.beforeMail({ ...MAIL, asUser: true } as never)).toBeUndefined()
})

test('a branched session hands an agent’s mail to a new branch of its own agent that forks it, on the same history, even while idle', async () => {
  const { tested } = await branched()
  const answer = (await tested.raise.beforeMail(MAIL as never)) as { session: string }
  await tested.settle()
  const asked = tested.calls.flatMap(({ call, args }) => (call === 'cmod.call' && (args[0] as { method: string }).method === 'cmod:start' ? [(args[0] as { input: { agentType?: string; asAgent?: boolean; parent?: string } }).input] : []))
  expect(asked.map(({ agentType, asAgent, parent }) => ({ agentType, asAgent, parent }))).toEqual([{ agentType: 'architect', asAgent: true, parent: 'test-session' }])
  const child = await sessions.get(SessionId.parse(answer.session))
  const parent = await sessions.get(SessionId.parse('test-session'))
  expect({ title: child.title, agent: child.agent, forkedFrom: child.forkedFrom, metadata: child.metadata }).toEqual({
    title: 'Ship the release notes',
    agent: parent.agent,
    forkedFrom: SessionId.parse('test-session'),
    metadata: { totalrecall: { memory: 'user', history: 'branched' } },
  })
  expect((await sessions.current.subagents()).map(({ id }) => id)).not.toContain(child.id)
})

test('a branch for a Board event takes the post’s first line as its title', async () => {
  const { tested } = await branched()
  const event = { type: 'message.posted', message: { id: 'tr-1', channel: 'totalrecall', text: 'Release 0.7.33\nIt starts branches asAgent.' } }
  const { session } = (await tested.raise.beforeMail({ ...MAIL, text: `<board-event>${JSON.stringify(event)}</board-event>` } as never)) as { session: string }
  await tested.settle()
  expect((await sessions.get(SessionId.parse(session))).title).toBe('Release 0.7.33')
})

test('a branch forks only the current context’s first turn, so a long session branches as fast as a new one', async () => {
  const { tested } = await branched({ messages: [{ type: Prompt, text: 'first' }, { type: Reply, text: 'first done' }, { type: Prompt, text: 'second' }, { type: Reply, text: 'second done' }] })
  await tested.raise.beforeMail(MAIL as never)
  await tested.settle()
  const [first] = await (await sessions.current.context()).turns()
  const end = (await first!.messages()).at(-1) as { id: string; text: string }
  expect(end.text).toBe('first done')
  const forks = tested.calls.flatMap(({ call, args }) => (call === 'cmod.call' && (args[0] as { method: string }).method === 'cmod:start' ? [(args[0] as { input: { fork?: { source: string; at?: string } } }).input.fork] : []))
  expect(forks).toEqual([{ source: 'test-session', at: end.id }])
})

test('more mail from the same agent reaches the running child working on its first mail', async () => {
  const { tested } = await branched()
  const first = (await tested.raise.beforeMail(MAIL as never)) as { session: SessionId }
  expect(await tested.raise.beforeMail({ ...MAIL, id: 8, text: 'Also bump the version.' } as never)).toEqual(first)
  expect((await (await sessions.get(first.session)).mail()).map((mail) => [mail.text, mail.via])).toEqual([
    [MAIL.text, [SessionId.parse('test-session')]],
    ['Also bump the version.', [SessionId.parse('test-session')]],
  ])
})

test('a reply to the mail a running branch sent as its branched session reaches that branch, even one started before a restart', async () => {
  records({ 'test-session': { agent: AGENT }, child: { forkedFrom: SessionId.parse('test-session'), agent: AGENT } })
  const { tested } = await branched({
    sessions: [{ id: 'child', isRunning: true, metadata: { totalrecall: { memory: 'user', history: 'branched' } } }],
    mail: [{ id: 3, session: SessionId.parse('reviewer'), from: SessionId.parse('test-session'), sender: SessionId.parse('child'), text: 'Which notes?' }],
  })
  expect(await tested.raise.beforeMail({ ...MAIL, from: 'reviewer', fromTitle: 'reviewer', replyTo: 3, text: 'The 0.7 notes.' } as never)).toEqual({ session: SessionId.parse('child') })
})

test('a reply to a mail the branched session sent itself runs in that session', async () => {
  const { tested } = await branched({ mail: [{ id: 3, session: SessionId.parse('reviewer'), from: SessionId.parse('test-session'), text: 'Which notes?' }] })
  expect(await tested.raise.beforeMail({ ...MAIL, replyTo: 3, text: 'The 0.7 notes.' } as never)).toBeUndefined()
})

test('a reply to a mail the branched session sent itself joins its running turn as a note', async () => {
  const { tested } = await branched({ mail: [{ id: 3, session: SessionId.parse('reviewer'), from: SessionId.parse('test-session'), text: 'Which notes?' }] })
  await tested.add({ type: Prompt, text: 'Ask reviewer which notes ship' })
  expect(await tested.raise.beforeMail({ ...MAIL, replyTo: 3, text: 'The 0.7 notes.' } as never)).toEqual({ type: Note })
})

test('mail with no reply link from an agent the branched session wrote to in its running turn joins that turn as a note, so a long turn never leaves it waiting', async () => {
  const { tested } = await branched()
  await tested.add({ type: Prompt, text: 'Ask reviewer which notes ship' })
  setSystemTime(new Date('2026-01-01T00:00:10.000Z'))
  await tested.raise.beforeSend({ session: SessionId.parse('reviewer'), to: SessionId.parse('reviewer'), from: SessionId.parse('test-session'), text: 'Which notes?' } as never)
  expect(await tested.raise.beforeMail({ ...MAIL, text: 'The 0.7 notes.' } as never)).toEqual({ type: Note })
})

test('mail with no reply link from an agent the branched session wrote to in an earlier turn goes to a branch', async () => {
  const { tested } = await branched()
  await tested.add({ type: Prompt, text: 'Ask reviewer which notes ship' })
  await tested.raise.beforeSend({ session: SessionId.parse('reviewer'), to: SessionId.parse('reviewer'), from: SessionId.parse('test-session'), text: 'Which notes?' } as never)
  await tested.endTurn()
  await tested.add({ type: Prompt, text: 'Now the changelog' })
  expect(await tested.raise.beforeMail({ ...MAIL, text: 'The 0.7 notes.' } as never)).toMatchObject({ session: expect.any(String) })
})

test('a reply to a branch that went to sleep before a reload resumes that branch instead of forking a new one', async () => {
  const { tested } = await branched({
    state: { session: { conversations: { reviewer: 'child' } } },
    sessions: [{ id: 'child', isRunning: false, metadata: { totalrecall: { memory: 'user', history: 'branched' } } }],
    mail: [{ id: 3, session: SessionId.parse('reviewer'), from: SessionId.parse('test-session'), sender: SessionId.parse('child'), text: 'Shipped.' }],
  })
  expect(await tested.raise.beforeMail({ ...MAIL, replyTo: 3, text: 'Now the changelog.' } as never)).toEqual({ session: SessionId.parse('child') })
  expect(starts(tested)).toBe(0)
})

test('a prompt reaches its conversation’s branch with no call to cmod, which wakes the branch as it delivers, so a slow cmod never forks a second branch', async () => {
  const { tested } = await branched({ sessions: [{ id: 'reviewer', isRunning: true }] })
  const first = (await tested.raise.beforeMail(MAIL as never)) as { session: SessionId }
  await tested.settle()
  const calls = tested.calls.length
  expect(await tested.raise.beforeMail({ ...MAIL, id: 8, text: 'Also bump the version.' } as never)).toEqual(first)
  expect(tested.calls.slice(calls).filter(({ call, args }) => call === 'cmod.call' && ['cmod:act', 'cmod:start', 'cmod:session'].includes((args[0] as { method: string }).method))).toEqual([])
})

test('the next mail from an agent whose branch ended reaches that same branch, woken', async () => {
  const { tested } = await branched()
  const first = (await tested.raise.beforeMail(MAIL as never)) as { session: SessionId }
  await tested.settle()
  await (await sessions.get(first.session)).end()
  expect(await tested.raise.beforeMail({ ...MAIL, id: 8, text: 'Also bump the version.' } as never)).toEqual(first)
  expect(starts(tested)).toBe(1)
})

const startingWith = (start: (id: string) => Promise<unknown>): { asked: string[]; restore: () => void } => {
  const real = sessions.start
  const asked: string[] = []
  sessions.start = (async ({ id }: { id: string }) => {
    asked.push(id)
    return start(id)
  }) as never
  return { asked, restore: () => (sessions.start = real) }
}

test('mail goes on to its new branch while the branch still starts, so no later mail waits, and more mail from that agent gets the same branch', async () => {
  const { tested } = await branched()
  const { asked, restore } = startingWith(() => new Promise(() => undefined))
  try {
    const first = await tested.raise.beforeMail(MAIL as never)
    expect(await tested.raise.beforeMail({ ...MAIL, id: 8, text: 'Also bump the version.' } as never)).toEqual(first)
    const shop = await tested.raise.beforeMail({ ...MAIL, id: 9, from: 'shop', fromTitle: 'shop' } as never)
    await tested.settle()
    expect([first, shop]).toEqual(asked.map((id) => ({ session: SessionId.parse(id) })))
    expect(asked).toHaveLength(2)
  } finally {
    restore()
  }
})

test('a branch that fails to start is logged, and the next mail from that agent starts another', async () => {
  const { tested } = await branched()
  const { asked, restore } = startingWith(async () => Promise.reject(new Error('the computer has no room')))
  try {
    const first = await tested.raise.beforeMail(MAIL as never)
    await tested.settle()
    expect(tested.shown.debug.join('\n')).toContain('the computer has no room')
    expect(await tested.raise.beforeMail({ ...MAIL, id: 8 } as never)).not.toEqual(first)
    await tested.settle()
    expect(asked).toHaveLength(2)
  } finally {
    restore()
  }
})

test('mail from another agent gets a branch of its own', async () => {
  const { tested } = await branched({ sessions: [{ id: 'php', agent: 'ag_php', isRunning: true }, { id: 'shop', agent: 'ag_shop', isRunning: true }] })
  const php = (await tested.raise.beforeMail({ ...MAIL, from: 'php', fromTitle: 'php' } as never)) as { session: SessionId }
  const shop = (await tested.raise.beforeMail({ ...MAIL, id: 8, from: 'shop', fromTitle: 'shop' } as never)) as { session: SessionId }
  expect(shop.session).not.toBe(php.session)
  expect(tested.state.session.conversations).toEqual({ ag_php: String(php.session), ag_shop: String(shop.session) })
})

test('mail from a worker an agent started reaches the branch working for that agent', async () => {
  const { tested } = await branched({ sessions: [{ id: 'php', agent: 'ag_php', isRunning: true }, { id: 'php-worker', agent: 'ag_worker', parent: 'php', isRunning: true }] })
  const php = await tested.raise.beforeMail({ ...MAIL, from: 'php', fromTitle: 'php' } as never)
  expect(await tested.raise.beforeMail({ ...MAIL, id: 8, from: 'php-worker', fromTitle: 'php worker' } as never)).toEqual(php)
})

const lookups = (tested: TestedMod<TotalrecallState, readonly FakeProvider[]>, session: string): number =>
  tested.calls.filter(({ call, args }) => call === 'cmod.call' && (args[0] as { method: string }).method === 'cmod:session' && (args[0] as { input?: { session?: string } }).input?.session === session).length

test('a branched session asks cmod about each sender once, so its later mail routes without waiting on cmod', async () => {
  const { tested } = await branched({ sessions: [{ id: 'php', agent: 'ag_php', isRunning: true }, { id: 'php-worker', agent: 'ag_worker', parent: 'php', isRunning: true }] })
  const first = await tested.raise.beforeMail({ ...MAIL, from: 'php-worker', fromTitle: 'php worker' } as never)
  expect(await tested.raise.beforeMail({ ...MAIL, id: 8, from: 'php-worker', fromTitle: 'php worker' } as never)).toEqual(first)
  expect([lookups(tested, 'php-worker'), lookups(tested, 'php')]).toEqual([1, 1])
})

test('two posts by a person and one by an agent in one Board thread, sent together, start one branch, and an unblock in that thread reaches it', async () => {
  const { tested } = await branched()
  const answers = await Promise.all([posted(8, 'php-1', 'Is this past due?'), posted(9, 'php-1', 'Answer me.'), posted(10, 'php-1', 'Rev 2 is up.', { profile: 'php' })].map((mail) => tested.raise.beforeMail(mail)))
  await tested.settle()
  expect(answers[0]).toEqual({ session: expect.any(String) })
  expect([...answers, await tested.raise.beforeMail(unblocked(11, 'php-1'))]).toEqual(Array(4).fill(answers[0]))
  expect(starts(tested)).toBe(1)
})

test('a Board post reaches its thread’s own branch, never the branch that answers its author’s mail or another thread', async () => {
  const { tested } = await branched({ sessions: [{ id: 'php', agent: 'ag_php', isRunning: true }] })
  const mailed = await tested.raise.beforeMail({ ...MAIL, from: 'php', fromTitle: 'php' } as never)
  const first = await tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 is up.', { profile: 'php' }))
  const second = await tested.raise.beforeMail(posted(9, 'php-2', 'Rev 5 is up.', { profile: 'php' }))
  await tested.settle()
  expect(new Set([mailed, first, second].map((answer) => (answer as { session: string }).session)).size).toBe(3)
})

const asked = async (tested: TestedMod<TotalrecallState, readonly FakeProvider[]>, session: string, method: string, ...args: unknown[]): Promise<unknown> =>
  (await (tested.providers as unknown as { ask(event: string, payload: object): Promise<unknown[]> }[])[1]!.ask('Call', { session, method, args }))[0]
const REFUSED = { refuse: expect.stringContaining('works on #') }

test('a Board post in a thread the branched session wrote in during its running turn joins that turn as a note', async () => {
  const { tested } = await branched({ providers: [BOARD] })
  await tested.add({ type: Prompt, text: 'Review php-1' })
  expect(await asked(tested, 'test-session', 'reply', 'php-1', { text: 'NOT ACCEPTED, one gap.' })).toBeUndefined()
  expect(await tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 closes the gap.', { profile: 'php' }))).toEqual({ type: Note })
})

test('a thread a branch works on stays with it: the branched session’s write there is refused, and the next post reaches the branch', async () => {
  const { tested } = await branched({ providers: [BOARD] })
  const branch = (await tested.raise.beforeMail(posted(8, 'php-1', 'Is this past due?'))) as { session: SessionId }
  await tested.add({ type: Prompt, text: 'Review php-1' })
  expect(await asked(tested, 'test-session', 'reply', 'php-1', { text: 'Yes.' })).toEqual({ refuse: `another branch of you works on #php-1. Hand it your words: cmod sessions send ${branch.session} "<your words>"` })
  expect(await tested.raise.beforeMail(posted(9, 'php-1', 'Answer me.'))).toEqual(branch)
})

test('the branched session gives up its threads when its turn ends, so the next post there goes to a new branch', async () => {
  const { tested } = await branched({ providers: [BOARD] })
  await tested.add({ type: Prompt, text: 'Review php-1' })
  await asked(tested, 'test-session', 'reply', 'php-1', { text: 'NOT ACCEPTED, one gap.' })
  await tested.endTurn()
  await tested.settle()
  expect(tested.state.session.conversations).toEqual({})
  expect(await tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 closes the gap.'))).toEqual({ session: expect.any(String) })
})

test('a branched session that restarts while it holds a thread sends the next post there to a new branch, which takes the thread', async () => {
  const { tested } = await branched({ providers: [BOARD], state: { session: { conversations: { 'php-1': 'test-session', 'php-2': 'one' } } } })
  const { session: branch } = (await tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 closes the gap.'))) as { session: string }
  await tested.settle()
  expect(starts(tested)).toBe(1)
  expect(tested.state.session.conversations).toEqual({ 'php-1': branch, 'php-2': 'one' })
  expect(branch).not.toBe('test-session')
})

test('one of two branches that write in a free thread at once gets it, and the other’s verdict there is refused', async () => {
  const { tested } = await branched({ providers: [BOARD] })
  const verdict = { set: { verdict: 'accepted' } }
  expect(await Promise.all([asked(tested, 'one', 'label', 'php-1', verdict), asked(tested, 'two', 'label', 'php-1', verdict)])).toEqual([undefined, REFUSED])
  expect(tested.state.session.conversations).toEqual({ 'php-1': 'one' })
})

const read = (tested: TestedMod<TotalrecallState, readonly FakeProvider[]>, session: string): Promise<unknown> => asked(tested, session, 'thread', 'php-1')
const labelThenReply = async (tested: TestedMod<TotalrecallState, readonly FakeProvider[]>, session: string): Promise<unknown[]> => [
  await asked(tested, session, 'label', 'php-1', { set: { verdict: 'rejected' } }),
  await asked(tested, session, 'reply', 'php-1', { text: 'NOT ACCEPTED any more.' }),
]
const heldBy = (one: object) =>
  branched({ providers: [BOARD], sessions: [{ id: 'one', ...one }, { id: 'two', isRunning: true }, { id: 'three', isRunning: true }], state: { session: { conversations: { 'php-1': 'one' } } } })
const ENDED = { isRunning: false }
const READ_FIRST = { refuse: 'Another branch of you worked on #php-1 and has ended. Read it with cmod board read php-1, and it is yours. Then write what it still lacks.' }
const HAND_OVER = { refuse: 'another branch of you works on #php-1. Hand it your words: cmod sessions send one "<your words>"' }

test('a label and a reply in the thread of an ended branch are both refused until the branch that writes them reads the thread', async () => {
  const { tested } = await heldBy(ENDED)
  expect(await labelThenReply(tested, 'two')).toEqual([READ_FIRST, READ_FIRST])
  expect(await read(tested, 'two')).toBeUndefined()
  expect(await labelThenReply(tested, 'two')).toEqual([undefined, undefined])
})

test('the next post in the thread of an ended branch reaches the branch that took the thread', async () => {
  const { tested } = await heldBy(ENDED)
  await labelThenReply(tested, 'two')
  await read(tested, 'two')
  expect(await tested.raise.beforeMail(posted(8, 'php-1', 'Answer me.'))).toEqual({ session: SessionId.parse('two') })
  expect(starts(tested)).toBe(0)
})

test('the branched session takes the thread of an ended branch by reading it too, and gives it up when its turn ends', async () => {
  const { tested } = await heldBy(ENDED)
  await tested.add({ type: Prompt, text: 'Review php-1' })
  expect(await labelThenReply(tested, 'test-session')).toEqual([READ_FIRST, READ_FIRST])
  await read(tested, 'test-session')
  expect(await labelThenReply(tested, 'test-session')).toEqual([undefined, undefined])
  await tested.endTurn()
  await tested.settle()
  expect(tested.state.session.conversations).toEqual({})
})

test('a branch that reads the thread of an ended branch with no refused write there leaves the thread as it is', async () => {
  const { tested } = await heldBy(ENDED)
  await labelThenReply(tested, 'two')
  expect(await read(tested, 'three')).toBeUndefined()
  expect(tested.state.session.conversations).toEqual({ 'php-1': 'one' })
})

test.each([['runs', { isRunning: true }], ['is starting', { isRunning: false, process: { status: 'starting' } }]])('a write in the thread of a branch that %s is refused with the command that hands it the words, also after a read', async (_, one) => {
  const { tested } = await heldBy(ENDED)
  records({ one })
  expect(await labelThenReply(tested, 'two')).toEqual([HAND_OVER, HAND_OVER])
  await read(tested, 'two')
  expect(await labelThenReply(tested, 'two')).toEqual([HAND_OVER, HAND_OVER])
})

test('one of two refused branches that read the thread of an ended branch at once gets it, and the other’s next write is refused', async () => {
  const { tested } = await heldBy(ENDED)
  await Promise.all([labelThenReply(tested, 'two'), labelThenReply(tested, 'three')])
  await Promise.all([read(tested, 'two'), read(tested, 'three')])
  const handOver = { refuse: HAND_OVER.refuse.replace('send one', 'send two') }
  expect([await labelThenReply(tested, 'two'), await labelThenReply(tested, 'three')]).toEqual([[undefined, undefined], [handOver, handOver]])
})

test('a branch cmod gives no answer about keeps its thread, as one that runs does', async () => {
  const { tested } = await heldBy(ENDED)
  await labelThenReply(tested, 'two')
  sessions.get = (async () => Promise.reject(new Error('cmod does not answer'))) as typeof sessions.get
  await read(tested, 'two')
  expect(await labelThenReply(tested, 'two')).toEqual([HAND_OVER, HAND_OVER])
  expect(tested.state.session.conversations).toEqual({ 'php-1': 'one' })
})

test('a branch’s inbox lists the threads it works on, from every page, and the branched session’s the ones no branch works on', async () => {
  const pages: Record<string, object> = { first: { items: [{ id: 'php-1' }, { id: 'free' }], older: '2' }, '2': { items: [{ id: 'php-2' }, { id: 'php-3' }], older: null } }
  const inboxItems = async (_session: string, query?: { before?: string }) => pages[query?.before ?? 'first']
  const { tested } = await branched({ providers: [{ ...BOARD, methods: { ...BOARD.methods, inboxItems } }], state: { session: { conversations: { 'php-1': 'one', 'php-2': 'one', 'php-3': 'two' } } } })
  const listed = async (session: string) => ((await asked(tested, session, 'inbox.items', { unread: true })) as { result: { items: { id: string }[] } }).result.items.map(({ id }) => id)
  expect({ one: await listed('one'), two: await listed('two'), main: await listed('test-session') }).toEqual({ one: ['php-1', 'php-2'], two: ['php-3'], main: ['free'] })
})

const hearsBoard = (tested: TestedMod<TotalrecallState, readonly FakeProvider[]>): boolean =>
  tested.calls.some(({ call, args }) => call === 'cmod.call' && (args[0] as { method: string }).method === 'cmod:listenProvided' && JSON.stringify(args[0]).includes('"event":"Call"'))

test('a session with a linear history hears no Board call, so none waits for it, and hears them once its history is branched', async () => {
  const { tested } = setup({ status: 'running', providers: [BOARD] })
  await tested.type('/totalrecall user linear')
  await tested.settle()
  expect(hearsBoard(tested)).toBe(false)
  await tested.type('/totalrecall branched')
  await tested.settle()
  expect(hearsBoard(tested)).toBe(true)
})

test('a branch hears no Board call, as its main session decides them', async () => {
  const { tested } = setup({ branchOf: 'source', providers: [BOARD] })
  await tested.type('/totalrecall user branched')
  await tested.settle()
  expect(hearsBoard(tested)).toBe(false)
})

test('a branched session hears its agent’s Board calls before its first branch starts, as cmod copies them to the branch at that start', async () => {
  const { tested } = await branched({ providers: [BOARD] })
  expect([hearsBoard(tested), starts(tested)]).toEqual([true, 0])
})

test('a child’s report reaches its branched session as a note, which starts no turn', async () => {
  const { tested } = await branched()
  expect(await tested.raise.beforeMail({ ...MAIL, from: 'child', task: 'child', text: 'Task child (Ship the release notes) [answered]:\nShipped.' } as never)).toEqual({ type: Note })
})

test('a note no agent sent, such as cmod’s bounce, stays in the branched session and starts no branch', async () => {
  const { tested } = await branched()
  expect(await tested.raise.beforeMail({ ...MAIL, from: null, fromTitle: null, type: Note, text: 'Mail 27563 to session reviewer bounced: its connection closed.' } as never)).toBeUndefined()
  expect(tested.calls.filter(({ call, args }) => call === 'cmod.call' && (args[0] as { method: string }).method === 'cmod:start')).toEqual([])
})

test('a branched session keeps the mail its own branch sends it, which comes from the session itself', async () => {
  const { tested } = await branched()
  const { session: child } = (await tested.raise.beforeMail(MAIL as never)) as { session: string }
  expect(await tested.raise.beforeMail({ ...MAIL, id: 8, from: 'test-session', sender: child, text: 'Which notes?' } as never)).toBeUndefined()
})

test('a branched session keeps the mail its own running worker sends it', async () => {
  const { tested } = await branched({ sessions: [{ id: 'worker', parent: 'test-session', isRunning: true }] })
  expect(await tested.raise.beforeMail({ ...MAIL, id: 8, from: 'worker', text: 'Which notes?' } as never)).toBeUndefined()
})

test('a linear session takes its mail itself', async () => {
  const { tested } = setup({ status: 'running' })
  await tested.type('/totalrecall linear')
  expect(await tested.raise.beforeMail(MAIL as never)).toBeUndefined()
})

test('a branch leaves its mail as written, as cmod sends it from its agent', async () => {
  const { tested } = setup({ branchOf: 'source' })
  await tested.type('/totalrecall branched')
  expect(await tested.raise.beforeSend({ session: SessionId.parse('reviewer'), text: 'Shipped.' })).toBeUndefined()
})

test('a child ends from its first turn, before its filter is in place', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-30T23:55:00.000Z' })
  await tested.start()
  await sessions.current.update({ metadata: { memory: 'user', history: 'branched' } })
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await tested.endTurn()
  await tested.settle()
  expect(tested.shown.ended.map(({ session }) => String(session))).toEqual(['test-session'])
})

test('a child ends once its turn lands', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-30T23:55:00.000Z' })
  await tested.type('/totalrecall branched')
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await tested.endTurn()
  await tested.settle()
  expect(tested.shown.ended.map(({ session }) => String(session))).toEqual(['test-session'])
})

test('a child ends after a turn that began before its mods last reloaded, as its process ran that turn itself', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-06-01T00:00:00.000Z', setUpAt: '2027-01-01T00:00:00.000Z' })
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await tested.type('/totalrecall branched')
  await tested.endTurn()
  await tested.settle()
  expect(tested.shown.ended.map(({ session }) => String(session))).toEqual(['test-session'])
})

test('a child stays when the turn it forked open ends before its own prompt runs', async () => {
  const { tested } = setup({ branchOf: 'source', setUpAt: '2027-01-01T00:00:00.000Z' })
  await tested.type('/totalrecall branched')
  await tested.add({ type: Prompt, text: 'Read the three files' })
  await tested.endTurn()
  await tested.settle()
  expect(tested.shown.ended).toEqual([])
})

test('a child ends after its own prompt even when that prompt opened before its session started', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-30T23:55:00.000Z' })
  await tested.type('/totalrecall branched')
  await tested.add({ type: Prompt, text: 'Reply with the word PLOVER' })
  await tested.startSession({ source: 'resume' })
  await tested.endTurn()
  await tested.settle()
  expect(tested.shown.ended.map(({ session }) => String(session))).toEqual(['test-session'])
})

const withBranchTimer = (tested: ReturnType<typeof setup>['tested']) => {
  const timers: { ms: number; fire: () => unknown }[] = []
  tested.fakes.clock.after = ((ms: number, fire: () => unknown) => {
    const timer = ms < 1000 ? setTimeout(fire, ms) : undefined
    if (timer === undefined) timers.push({ ms, fire })
    return { cancel: () => clearTimeout(timer) }
  }) as never
  return async () => {
    await tested.settle()
    for (const timer of timers.filter(({ ms }) => ms === 600_000)) await timer.fire()
    await tested.settle()
  }
}

test('a child that never gets its message ends once a redirect can no longer reach it', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready' })
  const lapse = withBranchTimer(tested)
  await tested.start()
  await sessions.current.update({ metadata: { memory: 'user', history: 'branched' } })
  await lapse()
  expect(tested.shown.ended.map(({ session }) => String(session))).toEqual(['test-session'])
})

test('a child that never gets its message ends once its redirect window has passed since its process started, though its mods reloaded since', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2026-12-31T23:00:00.000Z', setUpAt: '2027-01-01T00:00:00.000Z', metadata: { totalrecall: { memory: 'user', history: 'branched' } } })
  withBranchTimer(tested)
  await tested.start()
  await tested.settle()
  expect(tested.shown.ended.map(({ session }) => String(session))).toEqual(['test-session'])
})

test('a child whose own turn ended without ending it, as when its plugins reload at that moment, ends at its next look', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-31T00:00:00.000Z', metadata: { totalrecall: { memory: 'user', history: 'branched' } } })
  const lapse = withBranchTimer(tested)
  const call = tested.fakes.cmod.call
  let isCut = true
  tested.fakes.cmod.call = (async (request: { method: string }) => {
    if (isCut && request.method.includes('mail')) throw new Error('the reload cut this call short')
    return call?.(request as never)
  }) as never
  await tested.start()
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await tested.endTurn()
  await tested.settle()
  isCut = false
  await lapse()
  expect(tested.shown.ended.map(({ session }) => String(session))).toEqual(['test-session'])
})

test('a child whose look hangs on a cmod call that never answers still ends at its next look', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-31T00:00:00.000Z', metadata: { totalrecall: { memory: 'user', history: 'branched' } } })
  const timers: (() => unknown)[] = []
  tested.fakes.clock.after = ((ms: number, fire: () => unknown) => (ms === 600_000 && timers.push(fire), { cancel: () => undefined })) as never
  const call = tested.fakes.cmod.call
  let isLooking = false
  tested.fakes.cmod.call = (async (request: { method: string }) => {
    if (request.method === 'cmod:turns' && isLooking) {
      isLooking = false
      return new Promise(() => undefined)
    }
    return call?.(request as never)
  }) as never
  await tested.start()
  await tested.settle()
  isLooking = true
  void timers.shift()?.()
  await tested.settle()
  await timers.shift()?.()
  await tested.settle()
  expect(tested.shown.ended.map(({ session }) => String(session))).toEqual(['test-session'])
})

test('a child that is busy when its redirect window closes looks again one window later', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'running', metadata: { totalrecall: { memory: 'user', history: 'branched' } } })
  const timers: number[] = []
  const after = tested.fakes.clock.after
  tested.fakes.clock.after = ((ms: number, fire: () => unknown) => (ms === 600_000 && timers.push(ms) === 1 ? (void Promise.resolve().then(fire), { cancel: () => undefined }) : after?.(ms, fire as never) ?? { cancel: () => undefined })) as never
  await tested.start()
  await tested.settle()
  expect(timers.length).toBe(2)
  expect(tested.shown.ended).toEqual([])
})

test('a child still on its message when a redirect can no longer reach it keeps working', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'running', setUpAt: '2026-12-11T10:00:00.000Z' })
  const lapse = withBranchTimer(tested)
  await tested.start()
  await sessions.current.update({ metadata: { memory: 'user', history: 'branched' } })
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await lapse()
  expect(tested.shown.ended).toEqual([])
})

test('a child whose copy ends in the turn its parent had open still ends when no message reaches it', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', messages: [{ type: Prompt, text: 'what is your hooks status?' }] })
  const lapse = withBranchTimer(tested)
  await tested.start()
  await sessions.current.update({ metadata: { memory: 'user', history: 'branched' } })
  await lapse()
  expect(tested.shown.ended.map(({ session }) => String(session))).toEqual(['test-session'])
})

test('a session that is no child stays however long nothing reaches it', async () => {
  const { tested } = setup({ status: 'ready' })
  const lapse = withBranchTimer(tested)
  await tested.start()
  await tested.type('/totalrecall branched')
  await lapse()
  expect(tested.shown.ended).toEqual([])
})

test('a child whose background work still runs stays until a later turn ends with none', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'running', hasBackgroundWork: true })
  await tested.type('/totalrecall branched')
  await tested.add({ type: Prompt, text: 'Watch the deploy' })
  await tested.endTurn()
  await tested.settle()
  expect(tested.shown.ended).toEqual([])
})

test('a child whose turn ends while a mail is still on its way to it stays for that mail', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', mail: [{ id: 9, session: SessionId.parse('test-session'), from: SessionId.parse('reviewer'), type: Prompt, text: 'One more thing.', via: [SessionId.parse('source')], sentAt: '2026-01-01T00:00:06.000Z' }] })
  await tested.type('/totalrecall branched')
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await tested.endTurn()
  await tested.settle()
  expect(tested.shown.ended).toEqual([])
})

test('/totalrecall turns recall on again in the session /clear starts, and Claude keeps zoom and date', async () => {
  const { tested, filters } = setup()
  await tested.type('/totalrecall')
  await tested.startSession({ source: 'clear', id: 'cleared' })
  expect(await tested.type('/totalrecall global branched')).toEqual({ text: expect.stringContaining('Total recall is on') })
  expect(filters.at(-1)).toMatchObject({ method: 'addFilter', input: { metadata: { session: 'cleared', history: expect.any(String) } } })
  expect(await tested.callTool('zoom', { id: 0, n: 1 })).toEqual({ result: [{ type: 'text', text: '0+1|user: hello' }] })
})

test('another mod in the session reads whether recall is on, its scope, and whether it is branched, and hears each change', async () => {
  const { tested } = setup({ status: 'ready' })
  await tested.start()
  const [recall] = await providers('totalrecall/Recall')
  const heard: unknown[] = []
  recall!.onChange((change) => void heard.push(change))
  expect(await recall!.state()).toBeNull()
  await tested.type('/totalrecall project branched')
  await tested.settle()
  expect(await recall!.state()).toEqual({ scope: 'project', isBranched: true })
  await tested.type('/totalrecall off')
  await tested.settle()
  expect(await recall!.state()).toBeNull()
  expect(heard).toHaveLength(2)
})

test('a branch knows itself from cmod’s record, as a fork of a session of its own agent, and names that session to the filter', async () => {
  const { tested, filters } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-30T23:55:00.000Z', metadata: { totalrecall: { memory: 'user', history: 'branched' } } })
  await tested.start()
  await tested.settle()
  expect(metadataOf(filters)).toMatchObject({ session: 'test-session', copyOf: 'source' })
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await tested.endTurn()
  await tested.settle()
  expect(tested.shown.ended.map(({ session }) => String(session))).toEqual(['test-session'])
  expect(await tested.raise.beforeMail(MAIL as never)).toBeUndefined()
})

test('a fork with an agent of its own is no branch: it routes its mail and outlives its turns', async () => {
  const { tested, filters } = setup({ status: 'ready', processStartedAt: '2025-12-30T23:55:00.000Z', metadata: { totalrecall: { memory: 'user', history: 'branched' } } })
  records({ 'test-session': { forkedFrom: SessionId.parse('source'), agent: AGENT }, source: { agent: 'ag_someone_else' } })
  await tested.start()
  await tested.settle()
  expect(metadataOf(filters)['copyOf']).toBeUndefined()
  expect(await tested.raise.beforeMail(MAIL as never)).toMatchObject({ session: expect.any(String) })
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await tested.endTurn()
  await tested.settle()
  expect(tested.shown.ended).toEqual([])
})

test('a recall change that fails at start is tried again until it lands, so the session never runs a turn without recall', async () => {
  const { tested, filters, oneclaude } = setup({ status: 'ready', metadata: { totalrecall: { memory: 'user' } } })
  const clock = clockOf(tested)
  oneclaude.refusal = 'oneclaude did not answer in time, so Claude Code went on without it.'
  await tested.start()
  await tested.settle()
  expect(filters).toEqual([])
  delete oneclaude.refusal
  await clock.pass(1000)
  expect(metadataOf(filters)['history']).toBe('user/claude')
  expect(await shownRecall()).toEqual({ scope: 'user', isBranched: false })
})

test('a reply asks cmod once for the mail it answers, so routing it waits on one lookup', async () => {
  const { tested } = await branched({ sessions: [{ id: 'reviewer', isRunning: true }], mail: [{ id: 3, session: SessionId.parse('reviewer'), from: SessionId.parse('test-session'), text: 'Which notes?' }] })
  const calls = tested.calls.length
  await tested.raise.beforeMail({ ...MAIL, replyTo: 3, text: 'The 0.7 notes.' } as never)
  const methods = tested.calls.slice(calls).flatMap(({ call, args }) => (call === 'cmod.call' ? [(args[0] as { method: string; input?: { id?: number } }).method + (JSON.stringify((args[0] as { input?: unknown }).input ?? '').includes('"id":3') ? ':3' : '')] : []))
  expect(methods.filter((method) => method.endsWith(':3'))).toHaveLength(1)
})

const FILTERED = (metadata: object) => ({ name: 'totalrecall', interface: 'totalrecall/Filter', metadata, responses: true, timeoutSeconds: 120, failOpen: true })
const STRIPPED = { name: 'totalrecall', interface: 'totalrecall/Filter', metadata: { strip: true }, timeoutSeconds: 120, failOpen: true }
const PROJECT = { status: 'ready', metadata: { totalrecall: { memory: 'project' } } }
const setMemory = (memory: string) => sessions.current.update({ metadata: { memory } })
const startedProject = async (stall?: Oneclaude['stall'], silence?: Oneclaude['silence']) => {
  const set = setup(PROJECT)
  const clock = clockOf(set.tested)
  if (silence !== undefined) set.oneclaude.silence = silence
  if (stall !== undefined) set.oneclaude.stall = stall
  await set.tested.start()
  await set.tested.settle()
  return { ...set, clock }
}

test('idle: a pass whose filter oneclaude saved ends the loop, and a change of the wanted recall starts the next', async () => {
  const { tested, oneclaude, clock } = await startedProject()
  expect(oneclaude.calls).toBe(1)
  expect(clock.rests()).toEqual([])
  await setMemory('user')
  await tested.settle()
  expect(oneclaude.calls).toBe(2)
  expect(await shownRecall()).toEqual({ scope: 'user', isBranched: false })
})

test('idle: a filter that leaves oneclaude later, as when the pool refuses it after a stall, is added again', async () => {
  const { tested, oneclaude, pool } = await startedProject()
  oneclaude.taken = []
  pool.refuse('the pool refused it.')
  await tested.settle()
  expect(oneclaude.calls).toBe(2)
  expect(await shownRecall()).toEqual({ scope: 'project', isBranched: false })
})

test('trying: a change of the wanted recall adds one more pass after the one under way, and never a second beside it', async () => {
  const { tested, oneclaude, pool } = await startedProject('once it saved')
  await setMemory('local')
  await setMemory('user')
  await tested.settle()
  expect(oneclaude.calls).toBe(1)
  delete oneclaude.stall
  pool.passDeadline()
  await tested.settle()
  expect(oneclaude.calls).toBe(2)
  expect(await shownRecall()).toEqual({ scope: 'user', isBranched: false })
})

test('trying: oneclaude’s Change starts no pass, and the footer follows it', async () => {
  const { tested, oneclaude, pool } = await startedProject('once it saved')
  expect(await shownRecall()).toBeNull()
  pool.take()
  await tested.settle()
  expect(oneclaude.calls).toBe(1)
  expect(await shownRecall()).toEqual({ scope: 'project', isBranched: false })
})

test('trying: a refusal waits 1, 2, 4, 8, 16, then 30 seconds between passes, and its Change shortens none of them', async () => {
  const { tested, oneclaude, pool, clock } = await startedProject('once it saved')
  for (const [index, ms] of [1000, 2000, 4000, 8000, 16_000].entries()) {
    pool.refuse('the pool refused it.')
    await tested.settle()
    expect(oneclaude.calls).toBe(index + 1)
    expect(clock.rests()).toEqual([ms])
    await clock.pass(ms)
    expect(oneclaude.calls).toBe(index + 2)
  }
  pool.refuse('the pool refused it.')
  await tested.settle()
  expect(clock.rests()).toEqual([])
  await clock.pass(30_000)
  expect(oneclaude.calls).toBe(7)
})

test('waiting: a change of the wanted recall starts a pass at once and stops the timer', async () => {
  const { tested, oneclaude, pool, clock } = await startedProject('before it saves')
  pool.passDeadline()
  await tested.settle()
  expect(clock.rests()).toEqual([1000])
  delete oneclaude.stall
  await setMemory('user')
  await tested.settle()
  expect(clock.rests()).toEqual([])
  expect(oneclaude.calls).toBe(2)
  expect(await shownRecall()).toEqual({ scope: 'user', isBranched: false })
})

test('waiting: oneclaude’s Change starts no pass, as the timer brings the next', async () => {
  const { tested, oneclaude, pool, clock } = await startedProject('before it saves')
  pool.passDeadline()
  await tested.settle()
  pool.take()
  await tested.settle()
  expect(oneclaude.calls).toBe(1)
  expect(clock.rests()).toEqual([1000])
})

test('a call that passes its deadline with the filter saved is not made again, and the footer shows the recall once the pool takes it', async () => {
  const { tested, oneclaude, pool, clock } = await startedProject('once it saved')
  expect(await tested.callTool('zoom', { id: 0, n: 1 })).toEqual({ result: [{ type: 'text', text: '0+1|user: hello' }] })
  expect(await tested.callTool('date', { id: 0 })).toEqual({ result: 'Friday' })
  pool.passDeadline()
  await tested.settle()
  expect(clock.rests()).toEqual([])
  expect(await shownRecall()).toBeNull()
  pool.take()
  await tested.settle()
  expect(oneclaude.calls).toBe(1)
  expect(await shownRecall()).toEqual({ scope: 'project', isBranched: false })
})

test('a call that passes its deadline with nothing saved is made again after the rest, and Claude’s zoom and date answer meanwhile', async () => {
  const { tested, oneclaude, pool, clock, asked } = await startedProject('before it saves')
  expect(await tested.callTool('zoom', { id: 0, n: 1 })).toEqual({ result: [{ type: 'text', text: '0+1|user: hello' }] })
  expect(await tested.callTool('date', { id: 0 })).toEqual({ result: 'Friday' })
  expect(asked.map(({ args }) => args[0])).toEqual([expect.stringMatching(/^project\/claude\//), expect.stringMatching(/^project\/claude\//)])
  expect(await tested.raise.beforeContextEnd()).toBeUndefined()
  pool.passDeadline()
  await tested.settle()
  expect(oneclaude.calls).toBe(1)
  delete oneclaude.stall
  await clock.pass(1000)
  expect(oneclaude.calls).toBe(2)
})

for (const silence of ['never answers', 'fails'] as const) {
  test(`while oneclaude ${silence}, zoom and date answer on the history the session is set to, and the footer shows no recall`, async () => {
    const { tested, asked } = await startedProject('before it saves', silence)
    expect(await tested.callTool('zoom', { id: 0, n: 1 })).toEqual({ result: [{ type: 'text', text: '0+1|user: hello' }] })
    expect(await tested.callTool('date', { id: 0 })).toEqual({ result: 'Friday' })
    expect(asked.map(({ args }) => args[0])).toEqual([expect.stringMatching(/^project\/claude\//), expect.stringMatching(/^project\/claude\//)])
    expect(await shownRecall()).toBeNull()
    expect(await tested.raise.beforeContextEnd()).toBeUndefined()
  })

  test(`while oneclaude ${silence}, a session set to off has no zoom and no date`, async () => {
    const { tested, oneclaude } = setup({ status: 'ready', metadata: { totalrecall: { memory: 'off' } } })
    oneclaude.silence = silence
    await tested.start()
    await tested.settle()
    expect(tested.calls.filter(({ call }) => call === 'tool.register')).toEqual([])
  })
}

for (const stall of ['before it saves', 'once it saved'] as const) {
  test(`/totalrecall typed while oneclaude stalls ${stall} answers after 1 second and keeps project`, async () => {
    const { tested, clock } = await startedProject(stall)
    let reply: unknown
    void tested.type('/totalrecall').then((answer) => (reply = answer))
    while (!clock.rests().includes(1000)) await tested.settle()
    expect(reply).toBeUndefined()
    await clock.pass(1000)
    while (reply === undefined) await tested.settle()
    expect(reply).toMatchObject({ text: 'Total recall is set to project in this session, and applies as soon as oneclaude has it.' })
    expect(sessions.current.metadata['totalrecall']).toEqual({ memory: 'project' })
  })
}

test('/totalrecall with no words, set to project and shown as project, turns recall off', async () => {
  const { tested } = await startedProject()
  expect(await tested.type('/totalrecall')).toMatchObject({ text: 'Total recall is off in this session.' })
  expect(sessions.current.metadata['totalrecall']).toEqual({ memory: 'off' })
})

test('/totalrecall with no words, set to off while the footer still shows project, keeps off', async () => {
  const { tested, oneclaude, clock } = await startedProject()
  oneclaude.stall = 'once it saved'
  await setMemory('off')
  await tested.settle()
  expect(await shownRecall()).toEqual({ scope: 'project', isBranched: false })
  let reply: unknown
  void tested.type('/totalrecall').then((answer) => (reply = answer))
  while (!clock.rests().includes(1000)) await tested.settle()
  await clock.pass(1000)
  while (reply === undefined) await tested.settle()
  expect(reply).toMatchObject({ text: 'Total recall is set to off in this session, and applies as soon as oneclaude has it.' })
  expect(sessions.current.metadata['totalrecall']).toEqual({ memory: 'off' })
})

test('/totalrecall with no words, set to off and shown as off, turns on the recall of the agent’s file', async () => {
  const { tested } = setup({ agents: [{ name: 'architect', settings: { recall: 'user' } }] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', agent_type: 'architect' })
  await tested.settle()
  await tested.type('/totalrecall off')
  expect(await tested.type('/totalrecall')).toMatchObject({ text: 'Total recall is on. This session\'s history is user/architect.' })
})

const savedProject = async (): Promise<object> => {
  const { oneclaude } = await startedProject()
  return oneclaude.saved[0]!
}

test('a restart shows the recall the pool took with nothing typed and no call, as after a force quit', async () => {
  const filter = await savedProject()
  const { tested, oneclaude } = setup({ ...PROJECT, saved: filter, taken: filter })
  await tested.start()
  await tested.settle()
  expect(await shownRecall()).toEqual({ scope: 'project', isBranched: false })
  expect(await tested.callTool('date', { id: 0 })).toEqual({ result: 'Friday' })
  expect(oneclaude.calls).toBe(0)
})

test('a restart during a try shows what the pool took, and Claude’s tools read the history oneclaude saved', async () => {
  const filter = await savedProject()
  const { tested, asked } = setup({ ...PROJECT, saved: filter, taken: FILTERED({ device: 'mac-studio:/', history: 'user/claude' }) })
  await tested.start()
  await tested.settle()
  expect(await shownRecall()).toEqual({ scope: 'user', isBranched: false })
  await tested.callTool('date', { id: 0 })
  expect(asked.at(-1)!.args[0]).toStartWith('project/claude/')
})

test('a restart while waiting, with nothing saved, shows what the pool took until the filter is added again, and Claude’s tools read that history', async () => {
  const { tested, oneclaude, asked } = setup({ ...PROJECT, taken: FILTERED({ device: 'mac-studio:/', history: 'user/claude' }) })
  oneclaude.stall = 'before it saves'
  await tested.start()
  await tested.settle()
  expect(oneclaude.calls).toBe(1)
  expect(await shownRecall()).toEqual({ scope: 'user', isBranched: false })
  await tested.callTool('date', { id: 0 })
  expect(asked.at(-1)!.args[0]).toBe('user/claude')
})

test('a session whose recall was already off asks oneclaude for nothing when it starts again, so sessions without recall cost oneclaude no calls', async () => {
  const { tested, oneclaude } = setup({ status: 'ready', metadata: { totalrecall: { memory: 'off' } }, saved: STRIPPED, taken: STRIPPED })
  await tested.start()
  await tested.settle()
  expect(oneclaude.calls).toBe(0)
  expect(await shownRecall()).toBeNull()
})
