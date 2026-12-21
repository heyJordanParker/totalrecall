import { afterEach, expect, setSystemTime, test } from 'bun:test'
import { ANSWER_MS, Folds, HOLD_MS } from '../src/folds.ts'
import type { Fold } from '../../src/protocol.ts'

afterEach(() => {
  setSystemTime()
})

const FOLD: Fold = { system: [{ text: 'You fold a chat.', cache: true }], content: [{ type: 'text', text: '<chat>\n</chat>' }], maxTokens: 32_000, effort: 'high', thinking: true }

const at = (ms: number): void => {
  setSystemTime(new Date(Date.UTC(2026, 11, 21) + ms))
}

test('a fold the compactor asks for goes to the session that pulls, and that session’s answer is the compactor’s', async () => {
  at(0)
  const folds = new Folds(10)
  const answered = folds.complete(FOLD)
  const pulled = await folds.pull('s1')
  expect(pulled).toEqual({ fold: { ...FOLD, id: 0 } })
  folds.answer(0, { isAnswered: true, text: 'user: a line' })
  expect(await answered).toEqual({ isAnswered: true, text: 'user: a line' })
})

test('a pull with no fold waiting gets the next fold the compactor asks for', async () => {
  at(0)
  const folds = new Folds(60_000)
  const pulled = folds.pull('s1')
  void folds.complete(FOLD)
  expect(await pulled).toEqual({ fold: { ...FOLD, id: 0 } })
})

test('a pull that waits with no fold coming answers at once to pull again', async () => {
  at(0)
  const folds = new Folds(10)
  expect(await folds.pull('s1')).toEqual({ waitMs: 0 })
})

test('one session holds the folds, so every fold takes one route and reads one cache', async () => {
  at(0)
  const folds = new Folds(10)
  await folds.pull('s1')
  at(HOLD_MS - 1)
  void folds.complete(FOLD)
  expect(await folds.pull('s2')).toEqual({ waitMs: HOLD_MS })
  expect(await folds.pull('s1')).toEqual({ fold: { ...FOLD, id: 0 } })
})

test('the folds pass to the next session that pulls once the holder stops pulling', async () => {
  at(0)
  const folds = new Folds(10)
  await folds.pull('s1')
  at(HOLD_MS)
  void folds.complete(FOLD)
  expect(await folds.pull('s2')).toEqual({ fold: { ...FOLD, id: 0 } })
})

test('a fold no session answers goes to the next pull, and the first answer to come back is the compactor’s', async () => {
  at(0)
  const folds = new Folds(10)
  const answered = folds.complete(FOLD)
  await folds.pull('s1')
  at(ANSWER_MS - 1)
  expect(await folds.pull('s1')).toEqual({ waitMs: 0 })
  at(ANSWER_MS)
  expect(await folds.pull('s1')).toEqual({ fold: { ...FOLD, id: 0 } })
  folds.answer(0, { isAnswered: false, reason: 'api-error', status: 529 })
  folds.answer(0, { isAnswered: true, text: 'too late' })
  expect(await answered).toEqual({ isAnswered: false, reason: 'api-error', status: 529 })
})

test('a waiting pull whose session went away takes no fold, so the next pull gets it', async () => {
  at(0)
  const folds = new Folds(60_000)
  const gone = new AbortController()
  const pulled = folds.pull('s1', gone.signal)
  gone.abort()
  void folds.complete(FOLD)
  expect(await pulled).toEqual({ waitMs: 0 })
  expect(await folds.pull('s1')).toEqual({ fold: { ...FOLD, id: 0 } })
})

test('the folds of each hour report how much of their input the cache held', async () => {
  at(0)
  const folds = new Folds(10)
  void folds.complete(FOLD)
  void folds.complete(FOLD)
  await folds.pull('s1')
  await folds.pull('s1')
  folds.answer(0, { isAnswered: true, text: 'a', usage: { input_tokens: 10, cache_creation_input_tokens: 90, cache_read_input_tokens: 0 } })
  folds.answer(1, { isAnswered: true, text: 'b', usage: { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 90 } })
  expect(folds.report()).toBe('totalrecall: 2 summaries in the last hour read 45.0% of their 200 input tokens from the cache')
  expect(folds.report()).toBeUndefined()
})
