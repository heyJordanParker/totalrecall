import { afterEach, expect, setSystemTime, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chat } from '../src/chat.ts'
import { AT_ONCE, Compactor } from '../src/compactor.ts'
import { ANSWER_MS, Folds, HOLD_MS, PULL_BYTES } from '../src/folds.ts'
import { Tally } from '../src/tally.ts'
import { folding } from '../src/routes.ts'
import type { Fold, FoldLine } from '../../src/protocol.ts'

afterEach(() => {
  setSystemTime()
})

const FOLD: Fold = { system: [{ text: 'You fold a chat.', cache: true }], content: [{ type: 'text', text: '<chat>\n</chat>' }], maxTokens: 32_000, effort: 'high', thinking: true }

const line = (id: number, text = 'user: a line'): FoldLine => ({ id, answer: { isAnswered: true, text } })

const at = (ms: number): void => {
  setSystemTime(new Date(Date.UTC(2026, 11, 21) + ms))
}

test('a fold the compactor asks for goes to the session that pulls, and that session’s answer is the compactor’s', async () => {
  at(0)
  const tally = new Tally()
  const folds = new Folds(tally, 10, 0)
  const answered = folds.complete(FOLD)
  const pulled = await folds.pull('s1', [], [])
  expect(pulled).toEqual({ folds: [{ ...FOLD, id: 0 }], isMore: false })
  await folds.pull('s1', [], [{ id: 0, answer: { isAnswered: true, text: 'user: a line', usage: { input_tokens: 5, cache_read_input_tokens: 95 } } }])
  expect(await answered).toEqual({ isAnswered: true, text: 'user: a line', usage: { input_tokens: 5, cache_read_input_tokens: 95 } })
  expect(tally.report()).toEqual(['totalrecall: 1 summaries in the last hour read 95.0% of their 100 input tokens from the cache'])
})

test('a pull with no fold waiting gets the next fold the compactor asks for', async () => {
  at(0)
  const folds = new Folds(new Tally(), 60_000, 0)
  const pulled = folds.pull('s1', [], [])
  void folds.complete(FOLD)
  expect(await pulled).toEqual({ folds: [{ ...FOLD, id: 0 }], isMore: false })
})

test('a pull that waits with no fold coming answers at once to pull again', async () => {
  at(0)
  const folds = new Folds(new Tally(), 10, 0)
  expect(await folds.pull('s1', [], [])).toEqual({ waitMs: 0 })
})

test('one session holds the folds, so every fold takes one route and reads one cache', async () => {
  at(0)
  const folds = new Folds(new Tally(), 10, 0)
  await folds.pull('s1', [], [])
  at(HOLD_MS - 1)
  void folds.complete(FOLD)
  expect(await folds.pull('s2', [], [])).toEqual({ waitMs: HOLD_MS })
  expect(await folds.pull('s1', [], [])).toEqual({ folds: [{ ...FOLD, id: 0 }], isMore: false })
})

test('the folds pass to the next session that pulls once the holder stops pulling', async () => {
  at(0)
  const folds = new Folds(new Tally(), 10, 0)
  await folds.pull('s1', [], [])
  at(HOLD_MS)
  void folds.complete(FOLD)
  expect(await folds.pull('s2', [], [])).toEqual({ folds: [{ ...FOLD, id: 0 }], isMore: false })
})

test('a fold no session answers goes to the next pull, and the first answer to come back is the compactor’s', async () => {
  at(0)
  const folds = new Folds(new Tally(), 10, 0)
  const answered = folds.complete(FOLD)
  await folds.pull('s1', [], [])
  at(ANSWER_MS - 1)
  expect(await folds.pull('s1', [0], [])).toEqual({ folds: [], isMore: false })
  at(ANSWER_MS)
  expect(await folds.pull('s1', [0], [])).toEqual({ folds: [{ ...FOLD, id: 0 }], isMore: false })
  await folds.pull('s1', [], [{ id: 0, answer: { isAnswered: false, reason: 'api-error', status: 529 } }])
  await folds.pull('s1', [], [line(0, 'too late')])
  expect(await answered).toEqual({ isAnswered: false, reason: 'api-error', status: 529 })
})

test('a waiting pull whose session went away takes no fold, so the next pull gets it', async () => {
  at(0)
  const folds = new Folds(new Tally(), 60_000, 0)
  const gone = new AbortController()
  const pulled = folds.pull('s1', [], [], gone.signal)
  gone.abort()
  void folds.complete(FOLD)
  expect(await pulled).toEqual({ waitMs: 0 })
  expect(await folds.pull('s1', [], [])).toEqual({ folds: [{ ...FOLD, id: 0 }], isMore: false })
})

test('a fold whose hand-out was lost goes out again at the next pull, ahead of the folds behind it', async () => {
  at(0)
  const folds = new Folds(new Tally(), 10, 0)
  void folds.complete(FOLD)
  await folds.pull('s1', [], [])
  void folds.complete(FOLD)
  expect(await folds.pull('s1', [], [])).toEqual({ folds: [{ ...FOLD, id: 0 }, { ...FOLD, id: 1 }], isMore: false })
  expect(await folds.pull('s1', [0], [])).toEqual({ folds: [{ ...FOLD, id: 1 }], isMore: false })
  expect(await folds.pull('s1', [0, 1], [])).toEqual({ folds: [], isMore: false })
})

test('the next session to hold the folds gets those the one before it left in work', async () => {
  at(0)
  const folds = new Folds(new Tally(), 10, 0)
  void folds.complete(FOLD)
  await folds.pull('s1', [], [])
  at(HOLD_MS)
  expect(await folds.pull('s2', [], [])).toEqual({ folds: [{ ...FOLD, id: 0 }], isMore: false })
})

test('a late line for a fold that waits again answers it, and nobody is asked for it', async () => {
  at(0)
  const folds = new Folds(new Tally(), 10, 0)
  const large: Fold = { ...FOLD, content: [{ type: 'text', text: 'x'.repeat(PULL_BYTES + 1) }] }
  void folds.complete(large)
  const late = folds.complete(FOLD)
  await folds.pull('s1', [], [])
  await folds.pull('s1', [0], [])
  expect(await folds.pull('s1', [], [])).toEqual({ folds: [{ ...large, id: 0 }], isMore: true })
  expect(await folds.pull('s1', [0], [line(1, 'user: late'), line(1, 'user: later still')])).toEqual({ folds: [], isMore: false })
  expect(await late).toEqual({ isAnswered: true, text: 'user: late' })
})

test('a program that starts again gives its folds new ids, so a line of the one before it answers none of them', async () => {
  at(0)
  const before = new Folds(new Tally(), 10)
  void before.complete(FOLD)
  const old = await before.pull('s1', [], [])
  at(5000)
  const after = new Folds(new Tally(), 10)
  void after.complete(FOLD)
  const fresh = await after.pull('s1', [], [])
  expect('folds' in old && 'folds' in fresh && old.folds[0]!.id !== fresh.folds[0]!.id).toBe(true)
})

test('a session gets every fold that waits in one pull', async () => {
  at(0)
  const folds = new Folds(new Tally(), 10, 0)
  for (let k = 0; k < 5; k += 1) void folds.complete(FOLD)
  expect(await folds.pull('s1', [], [])).toEqual({ folds: [0, 1, 2, 3, 4].map((id) => ({ ...FOLD, id })), isMore: false })
  expect(await folds.pull('s1', [0, 1, 2, 3, 4], [])).toEqual({ folds: [], isMore: false })
})

test('64 folds of a full chat go out in pulls cmod carries, in order, and none waits for another’s answer', async () => {
  at(0)
  const folds = new Folds(new Tally(), 10, 0)
  const full: Fold = { ...FOLD, content: [{ type: 'text', text: 'é'.repeat(42_000) }] }
  for (let k = 0; k < AT_ONCE; k += 1) void folds.complete(full)
  const taken: number[] = []
  for (let pulls = 0; taken.length < AT_ONCE && pulls < AT_ONCE; pulls += 1) {
    const pulled = await folds.pull('s1', taken, [])
    expect(Buffer.byteLength(JSON.stringify(pulled))).toBeLessThan(4 * 1024 * 1024)
    if ('folds' in pulled) taken.push(...pulled.folds.map(({ id }) => id))
  }
  expect(taken).toEqual(Array.from({ length: AT_ONCE }, (_, id) => id))
})

test('a fold over the size of a pull goes out alone, and the next one follows it', async () => {
  at(0)
  const folds = new Folds(new Tally(), 10, 0)
  const large: Fold = { ...FOLD, content: [{ type: 'text', text: 'x'.repeat(PULL_BYTES + 1) }] }
  void folds.complete(large)
  void folds.complete(FOLD)
  expect(await folds.pull('s1', [], [])).toEqual({ folds: [{ ...large, id: 0 }], isMore: true })
  expect(await folds.pull('s1', [0], [])).toEqual({ folds: [{ ...FOLD, id: 1 }], isMore: false })
})

test('folds handed out together and lost on their way go out again together, ahead of the folds behind them', async () => {
  at(0)
  const folds = new Folds(new Tally(), 10, 0)
  for (let k = 0; k < 3; k += 1) void folds.complete(FOLD)
  await folds.pull('s1', [], [])
  void folds.complete(FOLD)
  expect(await folds.pull('s1', [], [])).toEqual({ folds: [0, 1, 2, 3].map((id) => ({ ...FOLD, id })), isMore: false })
})

test('with 70 messages to summarize and two sessions pulling, at most 64 folds are out at once, and all 70 get their line', async () => {
  at(0)
  const folds = new Folds(new Tally(), 5, 0)
  const chat = new Chat(mkdtempSync(join(tmpdir(), 'totalrecall-')))
  const compactor = new Compactor(chat, folds.complete)
  chat.listen(compactor)
  for (let k = 0; k < 70; k += 1) chat.log('user', `${k} `.repeat(400))
  const out = new Set<number>()
  let most = 0
  let ms = 0
  for (let round = 0; round < 60 && chat.unbuiltCount(0) > 0; round += 1) {
    for (const session of ['s1', 's2']) {
      at((ms += HOLD_MS))
      const pulled = await folds.pull(session, [...out], [])
      if ('folds' in pulled) for (const { id } of pulled.folds) out.add(id)
      most = Math.max(most, out.size)
    }
    at((ms += HOLD_MS))
    const pulled = await folds.pull('s1', [], [...out].map((id) => line(id)))
    out.clear()
    if ('folds' in pulled) for (const { id } of pulled.folds) out.add(id)
    most = Math.max(most, out.size)
  }
  expect(most).toBe(AT_ONCE)
  expect(chat.unbuiltCount(0)).toBe(0)
})

test('a pull with two lines brings the summary that merges them', async () => {
  at(0)
  const folds = new Folds(new Tally(), 60_000, 0)
  const chat = new Chat(mkdtempSync(join(tmpdir(), 'totalrecall-')))
  chat.listen(new Compactor(chat, folds.complete))
  for (let k = 0; k < 4; k += 1) chat.log('user', `${k} `.repeat(400))
  await folds.pull('s1', [], [])
  await folds.pull('s1', [], [line(0)])
  const pulled = await folds.pull('s1', [1], [line(2, 'user: a '.repeat(50)), line(3, 'user: b '.repeat(50))])
  expect(pulled).toMatchObject({ folds: [{ id: 4 }], isMore: false })
  expect(JSON.stringify(pulled)).toContain('merge lines 2+1 and 3+1')
})

test('a pull of a session with work in hand answers at once with nothing, and one of an idle session waits', async () => {
  at(0)
  const folds = new Folds(new Tally(), 60_000, 0)
  void folds.complete(FOLD)
  await folds.pull('s1', [], [])
  expect(await folds.pull('s1', [0], [])).toEqual({ folds: [], isMore: false })
  expect(await folds.pull('s1', [], [line(0)])).toEqual({ folds: [], isMore: false })
  const idle = folds.pull('s1', [], [])
  void folds.complete(FOLD)
  expect(await idle).toEqual({ folds: [{ ...FOLD, id: 1 }], isMore: false })
})

test('a pull of a session with an older mod finds no route, and takes the folds from nobody', async () => {
  at(0)
  const folds = new Folds(new Tally(), 10, 0)
  void folds.complete(FOLD)
  expect(await folding(folds, '/fold', { session: 'old', working: [] })).toBeUndefined()
  expect(await folds.pull('s1', [], [])).toEqual({ folds: [{ ...FOLD, id: 0 }], isMore: false })
})
