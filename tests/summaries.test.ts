import { afterEach, expect, test } from 'bun:test'
import { Prompt } from '../node_modules/@cmodjs/core/mod.js'
import { cleanUp, VIEW, setup } from './kit.js'

afterEach(cleanUp)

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
