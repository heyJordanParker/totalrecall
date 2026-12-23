import { afterEach, expect, test } from 'bun:test'
import { sessions } from '../node_modules/@cmodjs/core/mod.js'
import { claudeCodeOf } from '../node_modules/@cmodjs/core/testing/claude-code.js'
import { cleanUp, type Oneclaude, setup, metadataOf, shownRecall } from './kit.js'

afterEach(cleanUp)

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

const FILTERED = (metadata: object) => ({ name: 'totalrecall', interface: 'totalrecall/Filter', metadata, responses: true, timeoutSeconds: 30, failOpen: true })
const STRIPPED = { name: 'totalrecall', interface: 'totalrecall/Filter', metadata: { strip: true }, timeoutSeconds: 30, failOpen: true }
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

test('a restart with a filter saved with a limit of 120 seconds adds it again with 30', async () => {
  const filter = { ...await savedProject(), timeoutSeconds: 120 }
  const { tested, oneclaude } = setup({ ...PROJECT, saved: filter, taken: filter })
  await tested.start()
  await tested.settle()
  expect(oneclaude.calls).toBe(1)
  expect(oneclaude.saved).toEqual([{ ...filter, timeoutSeconds: 30 }])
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
