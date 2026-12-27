import { afterEach, expect, test } from 'bun:test'
import { BelowPrompt, Prompt, Reply, SessionId, providers, sessions, ToolCall, ToolResult } from '../node_modules/@cmodjs/core/mod.js'
import { claudeCodeOf } from '../node_modules/@cmodjs/core/testing/claude-code.js'
import { cleanUp, clockOf, get, setup, CHECKER, metadataOf, released, shownRecall, MAIL } from './kit.js'

afterEach(cleanUp)

const POOL_HOST = { id: 'pool-host-id', name: 'pool-host' }

test('zoom with a subagent’s name reads that subagent’s own session through cmod, and takes every number also as text', async () => {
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
  expect(await tested.callTool('zoom', { id: 'Check the ads', at: '6' })).toEqual({
    result: [{ type: 'text', text: 'Check every ad.\n\ntool: Bash {"command":"ads list"}\n\necho: 13 ads, all live\n\nclaude: All 13 ads are live.' }],
  })
  expect(await tested.callTool('zoom', { id: 'Check the boats' })).toEqual({ result: [{ type: 'text', text: '0+1|user: hello' }] })
  expect(await tested.callTool('zoom', { id: '0', n: '1' })).toEqual({ result: [{ type: 'text', text: '0+1|user: hello' }] })
  expect(asked.map(({ method, args }) => [method, ...args])).toEqual([
    ['agent', 'everything', 'Check the ads'],
    ['agent', 'everything', 'Check the ads'],
    ['agent', 'everything', 'Check the boats'],
    ['zoom', 'everything', { id: 'Check the boats' }],
    ['agent', 'everything', '0'],
    ['zoom', 'everything', { id: '0', n: '1' }],
  ])
})

test('/totalrecall puts the session through the filter on the global history, and gives Claude zoom and date', async () => {
  const { tested, filters, asked } = setup()
  expect(await tested.type('/totalrecall')).toMatchObject({ text: 'Total recall is on. This session\'s history is everything.' })
  expect(filters.at(-1)).toEqual({ method: 'addFilter', input: { name: 'totalrecall', interface: 'totalrecall/Filter', metadata: metadataOf(filters), responses: true, timeoutSeconds: 30, failOpen: true } })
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
  expect(filters.at(-1)).toEqual({ method: 'addFilter', input: { name: 'totalrecall', interface: 'totalrecall/Filter', metadata: { strip: true }, timeoutSeconds: 30, failOpen: true } })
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
  const pass = clockOf(tested)
  await tested.start()
  await tested.settle()
  expect(metadataOf(filters)).toMatchObject({ session: 'test-session', copyOf: 'source' })
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await tested.endTurn()
  await pass(10)
  expect(released(tested)).toEqual(['test-session'])
  expect(await tested.raise.beforeMail(MAIL as never)).toBeUndefined()
})
