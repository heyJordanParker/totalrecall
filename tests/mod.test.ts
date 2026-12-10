import { expect, test } from 'bun:test'
import { DeviceId, Prompt } from '../node_modules/@cmodjs/core/mod.js'
import { testMod } from '../node_modules/@cmodjs/core/testing.js'
import { claudeCodeOf } from '../node_modules/@cmodjs/core/testing/claude-code.js'
import { totalrecall } from '../src/mod.js'

const VIEW = '<chat>\n0+1|user: hello\n</chat>'

const setup = (options: { pool?: string; isServing?: boolean; agents?: string[] } = {}) => {
  const filters: { method: string; input: object }[] = []
  const posted: string[] = []
  const ran: string[] = []
  const tested = testMod(totalrecall, {
    ...(options.agents === undefined ? {} : { options: { agents: options.agents } }),
    dependencies: {
      oneclaude: {
        addFilter: async (input: object) => void filters.push({ method: 'addFilter', input }),
        removeFilter: async (input: object) => void filters.push({ method: 'removeFilter', input }),
      } as never,
    },
  })
  tested.fakes.settings.read = (async () => (options.pool === undefined ? {} : { env: { ANTHROPIC_BASE_URL: options.pool } })) as never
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
  tested.fakes.http.fetch = (async (url: string) => {
    posted.push(url)
    if (options.isServing === false) throw new Error('connection refused')
    const path = new URL(url).pathname
    const answer = path === '/zoom' ? { content: [{ type: 'text', text: '0+1|user: hello' }] } : path === '/view' ? { text: VIEW } : { text: 'Friday' }
    return { status: 200, ok: true, headers: {}, text: JSON.stringify(answer) }
  }) as never
  return { tested, filters, posted, ran }
}

test('/totalrecall puts the session through the filter with its device, and gives Claude zoom and date', async () => {
  const { tested, filters, posted } = setup()
  expect(await tested.type('/totalrecall')).toMatchObject({ text: 'Total recall is on. This session joins the one chat that never ends.' })
  const added = filters.at(-1)!.input as { url: string }
  expect(filters.at(-1)).toEqual({ method: 'addFilter', input: { name: 'totalrecall', url: added.url, responses: true, timeoutSeconds: 120, failOpen: true } })
  expect(added.url).toStartWith('http://127.0.0.1:8320/on?device=mac-studio%3A%2F')
  expect(await tested.callTool('zoom', { id: 0, n: 1 })).toEqual({ result: [{ type: 'text', text: '0+1|user: hello' }] })
  expect(await tested.callTool('date', { id: 0 })).toEqual({ result: 'Friday' })
  expect(posted).toEqual(['http://127.0.0.1:8320/zoom', 'http://127.0.0.1:8320/date'])
})

test('a session whose pool is on another machine asks that machine’s program, and still registers the filter on loopback', async () => {
  const { tested, filters, posted } = setup({ pool: 'http://devbox:8317' })
  await tested.type('/totalrecall')
  await tested.callTool('zoom', { id: 0, n: 1 })
  expect(posted).toEqual(['http://devbox:8320/zoom'])
  expect((filters.at(-1)!.input as { url: string }).url).toStartWith('http://127.0.0.1:8320/on?')
})

test('every prompt puts a session with total recall on back through the filter', async () => {
  const { tested, filters } = setup()
  await tested.type('/totalrecall')
  await tested.raise.beforePrompt({ text: 'hello' })
  expect(filters.slice(-2).map(({ method }) => method)).toEqual(['addFilter', 'addFilter'])
})

test('turning it off mid-session keeps the filter only to take its tools out', async () => {
  const { tested, filters } = setup()
  await tested.type('/totalrecall')
  expect(await tested.type('/totalrecall')).toMatchObject({ text: 'Total recall is off in this session.' })
  expect(filters.at(-1)).toEqual({ method: 'addFilter', input: { name: 'totalrecall', url: 'http://127.0.0.1:8320/strip', timeoutSeconds: 120, failOpen: true } })
})

test('a session that runs a listed agent starts with total recall on', async () => {
  const { tested, filters } = setup({ agents: ['orchestrator'] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', agent_type: 'orchestrator' })
  await tested.settle()
  expect(tested.state.session.isOn).toBe(true)
  expect((filters.at(-1)!.input as { url: string }).url).toStartWith('http://127.0.0.1:8320/on?device=mac-studio%3A%2F')
})

test('a listed agent’s session comes back with total recall on when another computer resumes it', async () => {
  const { tested } = setup({ agents: ['orchestrator'] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'resume', agent_type: 'orchestrator' })
  await tested.settle()
  expect(tested.state.session.isOn).toBe(true)
})

test('a session that runs an agent nobody listed starts with total recall off', async () => {
  const { tested, filters } = setup({ agents: ['orchestrator'] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', agent_type: 'Explore' })
  await tested.settle()
  expect(tested.state.session.isOn).toBe(false)
  expect(filters.map(({ method }) => method)).toEqual(['removeFilter'])
})

test('a session that never turned it on stays out of the filter', async () => {
  const { tested, filters } = setup()
  await tested.settle()
  await tested.raise.beforePrompt({ text: 'hello' })
  expect(filters.map(({ method }) => method)).toEqual(['removeFilter', 'removeFilter'])
})

test('a recall session’s compaction starts the new context from the chat’s view, and no model runs', async () => {
  const { tested } = setup()
  await tested.add({ type: Prompt, text: 'hello' })
  expect(await tested.raise.beforeContextEnd()).toBeUndefined()
  await tested.type('/totalrecall')
  expect(await tested.raise.beforeContextEnd()).toEqual({ summary: VIEW })
})

test('a recall session refuses a compaction while its program does not answer', async () => {
  const { tested } = setup({ isServing: false })
  await tested.add({ type: Prompt, text: 'hello' })
  await tested.type('/totalrecall')
  expect(await tested.raise.beforeContextEnd()).toMatchObject({ refuse: expect.stringContaining('can\'t reach its program') })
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
