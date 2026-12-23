import { afterEach, expect, test } from 'bun:test'
import { Prompt, SessionId, sessions } from '../node_modules/@cmodjs/core/mod.js'
import { cleanUp, AGENT, records, setup, metadataOf, MAIL } from './kit.js'

afterEach(cleanUp)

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
