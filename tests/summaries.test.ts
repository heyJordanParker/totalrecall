import { afterEach, expect, test } from 'bun:test'
import { Prompt } from '../node_modules/@cmodjs/core/mod.js'
import { cleanUp, VIEW, setup } from './kit.js'

afterEach(cleanUp)

const FOLD = { system: [{ text: 'You fold a chat.', cache: true }], content: [{ type: 'text', text: '<chat>\n</chat>', cache_control: { type: 'ephemeral' } }], maxTokens: 32_000, effort: 'high', thinking: true }
const LINE = { isAnswered: true, text: 'user: a line', usage: {} }
const handed = (...ids: number[]) => ({ folds: ids.map((id) => ({ ...FOLD, id })), isMore: false })

const timersOf = (tested: ReturnType<typeof setup>['tested']) => {
  const timers: { ms: number; fire: () => unknown }[] = []
  tested.fakes.clock.after = ((ms: number, fire: () => unknown) => {
    const timer = ms < 200 ? setTimeout(fire, ms) : undefined
    if (timer === undefined) timers.push({ ms, fire })
    return { cancel: () => clearTimeout(timer) }
  }) as never
  return {
    timers,
    pass: async (longest: number): Promise<void> => {
      const due = timers.filter(({ ms }) => ms <= longest)
      for (const timer of due) timers.splice(timers.indexOf(timer), 1)
      for (const { fire } of due) fire()
      await tested.settle()
    },
  }
}

test('a session asks the model each fold its program hands out, and its next pull a quarter of a second later carries the model’s line', async () => {
  const { tested, pulls, working, lines } = setup({ folds: [handed(7)] })
  const { pass } = timersOf(tested)
  const asked: unknown[] = []
  tested.fakes.model.complete = (async (request: unknown) => (asked.push(request), LINE)) as never
  await tested.add({ type: Prompt, text: 'hello' })
  await tested.settle()
  expect(asked).toEqual([{ model: 'haiku', system: FOLD.system, prompt: [{ role: 'user', content: FOLD.content }], maxTokens: 32_000, effort: 'high', thinking: true }])
  expect(pulls).toEqual(['test-session'])
  await pass(250)
  expect(lines).toEqual([[], [{ id: 7, answer: LINE }]])
  expect(working).toEqual([[], []])
})

test('a fold the model fails goes back as its failure, so the program decides whether to try again', async () => {
  const { tested, lines } = setup({ folds: [handed(3)] })
  const { pass } = timersOf(tested)
  tested.fakes.model.complete = (async () => ({ isAnswered: false, reason: 'api-error', status: 529, error: 'overloaded', usage: {} })) as never
  await tested.add({ type: Prompt, text: 'hello' })
  await tested.settle()
  await pass(250)
  expect(lines[1]).toEqual([{ id: 3, answer: { isAnswered: false, reason: 'api-error', status: 529, usage: {} } }])
})

test('64 folds finished between two pulls reach the program in one pull', async () => {
  const ids = Array.from({ length: 64 }, (_, id) => id)
  const { tested, pulls, lines } = setup({ folds: [handed(...ids)] })
  const { pass } = timersOf(tested)
  tested.fakes.model.complete = (async () => LINE) as never
  await tested.add({ type: Prompt, text: 'hello' })
  await tested.settle()
  await pass(250)
  expect(pulls).toHaveLength(2)
  expect(lines[1]).toEqual(ids.map((id) => ({ id, answer: LINE })))
})

test('the lines of a pull that failed go with the next one, and no model is asked again', async () => {
  const { tested, lines } = setup({ lostPulls: [false, true, true], folds: [handed(9)] })
  const { pass } = timersOf(tested)
  let calls = 0
  tested.fakes.model.complete = (async () => (calls++, LINE)) as never
  await tested.add({ type: Prompt, text: 'hello' })
  await tested.settle()
  await pass(250)
  await pass(1000)
  expect(lines).toEqual([[]])
  await pass(2000)
  expect(lines).toEqual([[], [{ id: 9, answer: LINE }]])
  expect(calls).toBe(1)
})

test('when more folds wait than one pull holds, the next pull goes at once, and names those in work', async () => {
  const { tested, working } = setup({ folds: [{ ...handed(1, 2, 3), isMore: true }, handed(4, 5)] })
  const { timers } = timersOf(tested)
  let calls = 0
  tested.fakes.model.complete = (() => (calls++, new Promise(() => {}))) as never
  await tested.add({ type: Prompt, text: 'hello' })
  await tested.settle()
  expect(calls).toBe(5)
  expect(working).toEqual([[], [1, 2, 3]])
  expect(timers.filter(({ ms }) => ms > 200 && ms <= 250)).toHaveLength(1)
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
