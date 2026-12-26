import { afterEach, expect, test } from 'bun:test'
import { Prompt, SessionId, sessions } from '../node_modules/@cmodjs/core/mod.js'
import { AGENT, acted, cleanUp, clockOf, records, released, setup, metadataOf, MAIL } from './kit.js'

afterEach(cleanUp)

const turnIn = async (tested: ReturnType<typeof setup>['tested'], text: string): Promise<void> => {
  await tested.add({ type: Prompt, text })
  await tested.endTurn()
}

const BRANCHED = { totalrecall: { memory: 'user', history: 'branched' } }

test('a child whose turn ended stays for 10 minutes, so the next message finds it, and is released then', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-30T23:55:00.000Z', metadata: BRANCHED })
  const pass = clockOf(tested)
  await turnIn(tested, 'Ship the release notes')
  await pass(9)
  expect(released(tested)).toEqual([])
  await pass(1)
  expect(released(tested)).toEqual(['test-session'])
})

test('a child that answers a second message 6 minutes after the first is released 10 minutes after the second', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-30T23:55:00.000Z', metadata: BRANCHED })
  const pass = clockOf(tested)
  await turnIn(tested, 'Ship the release notes')
  await pass(6)
  await turnIn(tested, 'Now the changelog')
  await pass(9)
  expect(released(tested)).toEqual([])
  await pass(1)
  expect(released(tested)).toEqual(['test-session'])
})

test('a child asks for one compaction once it passes 80% of the window, and stays open for 10 minutes after the turn that asked', async () => {
  const saved = { name: 'totalrecall', interface: 'totalrecall/Filter', metadata: { session: 'test-session', history: 'user/claude' } }
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-30T23:55:00.000Z', metadata: BRANCHED, saved, taken: saved })
  tested.fakes.session.usage = (async () => ({ startedAt: Date.now(), context: { window: 1_000 }, rateLimits: [] })) as never
  const pass = clockOf(tested)
  await turnIn(tested, 'short')
  await tested.settle()
  expect(acted(tested, 'compact')).toEqual([])
  await turnIn(tested, 'x'.repeat(4_000))
  await turnIn(tested, 'go on')
  await pass(9)
  expect(acted(tested, 'compact')).toEqual(['test-session'])
  expect(released(tested)).toEqual([])
  await pass(1)
  expect(released(tested)).toEqual(['test-session'])
})

test('a child that compacted after its last turn is released 10 minutes later, though Claude Code never ends the turn its /compact opened', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-30T23:55:00.000Z', metadata: BRANCHED })
  const pass = clockOf(tested)
  await turnIn(tested, 'Ship the release notes')
  await tested.add({ type: Prompt, text: '/compact' })
  await tested.compact()
  await pass(9)
  expect(released(tested)).toEqual([])
  await pass(1)
  expect(released(tested)).toEqual(['test-session'])
})

const lastTurn = (tested: ReturnType<typeof setup>['tested'], openedAt: string, closedAt: string): void => {
  const call = tested.fakes.cmod.call
  const prompt = { id: 'message-1', at: openedAt, type: 'prompt', text: 'Ship the release notes', from: [], images: [], session: 'test-session', context: 1, turn: 'message-1' }
  tested.fakes.cmod.call = (async (request: { method: string }) => (request.method === 'cmod:turns' ? [{ prompt, context: 1, openedAt, closedAt }] : call?.(request as never))) as never
}

test('a child whose mods reload 4 minutes after its turn is released 6 minutes later', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-30T23:00:00.000Z', setUpAt: '2025-12-31T00:04:00.000Z', metadata: BRANCHED })
  const pass = clockOf(tested)
  lastTurn(tested, '2025-12-30T23:59:00.000Z', '2025-12-31T00:00:00.000Z')
  await tested.start()
  await pass(5)
  expect(released(tested)).toEqual([])
  await pass(1)
  expect(released(tested)).toEqual(['test-session'])
})

test('a child opened again hours after its last turn waits 10 minutes from its start for the message', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-31T00:00:00.000Z', metadata: BRANCHED })
  const pass = clockOf(tested)
  lastTurn(tested, '2025-12-30T20:00:00.000Z', '2025-12-30T20:01:00.000Z')
  await tested.start()
  await pass(9)
  expect(released(tested)).toEqual([])
  await pass(1)
  expect(released(tested)).toEqual(['test-session'])
})

test('a child is released after its first turn, before its filter is in place', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-30T23:55:00.000Z' })
  const pass = clockOf(tested)
  await tested.start()
  await sessions.current.update({ metadata: { memory: 'user', history: 'branched' } })
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await tested.endTurn()
  await pass(10)
  expect(released(tested)).toEqual(['test-session'])
})

test('a child whose turn is over is released, and does not end itself, so one a person has open stays', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-30T23:55:00.000Z' })
  const pass = clockOf(tested)
  await tested.type('/totalrecall branched')
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await tested.endTurn()
  await pass(10)
  expect(released(tested)).toEqual(['test-session'])
  expect(tested.shown.ended).toEqual([])
})

const whenReleased = (tested: ReturnType<typeof setup>['tested'], answer: () => unknown): void => {
  const call = tested.fakes.cmod.call
  tested.fakes.cmod.call = (async (request: { method: string; input?: { action?: string } }) =>
    request.method === 'cmod:act' && request.input?.action === 'release' ? answer() : call?.(request as never)) as never
}

test('a child a person has open is released again after it answers a second prompt', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-30T23:55:00.000Z' })
  const pass = clockOf(tested)
  whenReleased(tested, () => null)
  await tested.type('/totalrecall branched')
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await tested.endTurn()
  await pass(10)
  await tested.add({ type: Prompt, text: 'Now the changelog' })
  await tested.endTurn()
  await pass(10)
  expect(released(tested)).toEqual(['test-session', 'test-session'])
})

test('a child cmod does not release, as when a person resumed it in their own terminal, stays, and logs no fault', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-30T23:55:00.000Z' })
  const pass = clockOf(tested)
  whenReleased(tested, () => Promise.reject(new Error('Session test-session runs in a process cmod did not open, so cmod does not release it.')))
  await tested.type('/totalrecall branched')
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await tested.endTurn()
  await pass(10)
  expect(released(tested)).toEqual(['test-session'])
  expect(tested.shown.ended).toEqual([])
  expect(tested.shown.debug.filter((line) => line.includes('does not release it'))).toEqual([])
})

test('a child ends after a turn that began before its mods last reloaded, as its process ran that turn itself', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-06-01T00:00:00.000Z', setUpAt: '2027-01-01T00:00:00.000Z' })
  const pass = clockOf(tested)
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await tested.type('/totalrecall branched')
  await tested.endTurn()
  await pass(10)
  expect(released(tested)).toContain('test-session')
})

test('a child stays when the turn it forked open ends before its own prompt runs', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-31T00:00:00.000Z' })
  const pass = clockOf(tested)
  await tested.type('/totalrecall branched')
  await tested.add({ type: Prompt, text: 'Read the three files' })
  await tested.endTurn()
  await pass(9)
  expect(released(tested)).toEqual([])
})

test('a child ends after its own prompt even when that prompt opened before its session started', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-30T23:55:00.000Z' })
  const pass = clockOf(tested)
  await tested.type('/totalrecall branched')
  await tested.add({ type: Prompt, text: 'Reply with the word PLOVER' })
  await tested.startSession({ source: 'resume' })
  await tested.endTurn()
  await pass(10)
  expect(released(tested)).toEqual(['test-session'])
})

test('a child that never gets its message ends once a redirect can no longer reach it', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready' })
  const pass = clockOf(tested)
  await tested.start()
  await sessions.current.update({ metadata: { memory: 'user', history: 'branched' } })
  await pass(10)
  expect(released(tested)).toEqual(['test-session'])
})

test('a child that never gets its message ends once its redirect window has passed since its process started, though its mods reloaded since', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2026-12-31T23:00:00.000Z', setUpAt: '2027-01-01T00:00:00.000Z', metadata: { totalrecall: { memory: 'user', history: 'branched' } } })
  clockOf(tested)
  await tested.start()
  await tested.settle()
  expect(released(tested)).toEqual(['test-session'])
})

test('a child whose look failed, as when its plugins reload at that moment, ends at its next look', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-31T00:00:00.000Z', metadata: { totalrecall: { memory: 'user', history: 'branched' } } })
  const pass = clockOf(tested)
  const call = tested.fakes.cmod.call
  let isCut = true
  tested.fakes.cmod.call = (async (request: { method: string }) => {
    if (isCut && request.method.includes('mail')) throw new Error('the reload cut this call short')
    return call?.(request as never)
  }) as never
  await tested.start()
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await tested.endTurn()
  await pass(10)
  expect(released(tested)).toEqual([])
  isCut = false
  await pass(10)
  expect(released(tested)).toEqual(['test-session'])
})

test('a child whose look hangs on a cmod call that never answers still ends at its next look', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', processStartedAt: '2025-12-31T00:00:00.000Z', metadata: { totalrecall: { memory: 'user', history: 'branched' } } })
  const timers: (() => unknown)[] = []
  tested.fakes.clock.after = ((ms: number, fire: () => unknown) => (ms === 600_000 && timers.push(fire), { cancel: () => undefined })) as never
  const call = tested.fakes.cmod.call
  let isLooking = false
  tested.fakes.cmod.call = (async (request: { method: string }) => {
    if (request.method.includes('mail') && isLooking) {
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
  expect(released(tested)).toEqual(['test-session'])
})

test('a child that is busy when its redirect window closes looks again one window later', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'running', metadata: { totalrecall: { memory: 'user', history: 'branched' } } })
  const timers: number[] = []
  const after = tested.fakes.clock.after
  tested.fakes.clock.after = ((ms: number, fire: () => unknown) => (ms === 600_000 && timers.push(ms) === 1 ? (void Promise.resolve().then(fire), { cancel: () => undefined }) : after?.(ms, fire as never) ?? { cancel: () => undefined })) as never
  await tested.start()
  await tested.settle()
  expect(timers.length).toBe(2)
  expect(released(tested)).toEqual([])
})

test('a child still on its message when a redirect can no longer reach it keeps working', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'running', setUpAt: '2026-12-11T10:00:00.000Z' })
  const pass = clockOf(tested)
  await tested.start()
  await sessions.current.update({ metadata: { memory: 'user', history: 'branched' } })
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await pass(10)
  expect(released(tested)).toEqual([])
})

test('a child whose copy ends in the turn its parent had open still ends when no message reaches it', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', messages: [{ type: Prompt, text: 'what is your hooks status?' }] })
  const pass = clockOf(tested)
  await tested.start()
  await sessions.current.update({ metadata: { memory: 'user', history: 'branched' } })
  await pass(10)
  expect(released(tested)).toEqual(['test-session'])
})

test('a session that is no child stays however long nothing reaches it', async () => {
  const { tested } = setup({ status: 'ready' })
  const pass = clockOf(tested)
  await tested.start()
  await tested.type('/totalrecall branched')
  await pass(10)
  expect(released(tested)).toEqual([])
})

test('a child whose background work still runs stays until a later turn ends with none', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', hasBackgroundWork: true })
  const pass = clockOf(tested)
  await tested.type('/totalrecall branched')
  await tested.add({ type: Prompt, text: 'Watch the deploy' })
  await tested.endTurn()
  await pass(10)
  expect(released(tested)).toEqual([])
})

test('a child whose turn ends while a mail is still on its way to it stays for that mail', async () => {
  const { tested } = setup({ branchOf: 'source', status: 'ready', mail: [{ id: 9, session: SessionId.parse('test-session'), from: SessionId.parse('reviewer'), type: Prompt, text: 'One more thing.', via: [SessionId.parse('source')], sentAt: '2026-01-01T00:00:06.000Z' }] })
  const pass = clockOf(tested)
  await tested.type('/totalrecall branched')
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await tested.endTurn()
  await pass(10)
  expect(released(tested)).toEqual([])
})

test('a fork with an agent of its own is no branch: it routes its mail and outlives its turns', async () => {
  const { tested, filters } = setup({ status: 'ready', processStartedAt: '2025-12-30T23:55:00.000Z', metadata: { totalrecall: { memory: 'user', history: 'branched' } } })
  const pass = clockOf(tested)
  records({ 'test-session': { forkedFrom: SessionId.parse('source'), agent: AGENT }, source: { agent: 'ag_someone_else' } })
  await tested.start()
  await tested.settle()
  expect(metadataOf(filters)['copyOf']).toBeUndefined()
  expect(await tested.raise.beforeMail(MAIL as never)).toMatchObject({ session: expect.any(String) })
  await tested.add({ type: Prompt, text: 'Ship the release notes' })
  await tested.endTurn()
  await pass(10)
  expect(released(tested)).toEqual([])
})
