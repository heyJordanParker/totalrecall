import { expect, setSystemTime, test } from 'bun:test'
import { replay, settle, share } from './replay.ts'

test('a long turn misses the cache only where it is opened again, and then still reads all that stands before the view', async () => {
  const { asked, converse, work } = replay()
  await converse(300)
  const before = asked.length
  await work(90)
  await settle()
  setSystemTime()
  const steps = asked.slice(before + 1)
  const openings = steps.filter(({ messages }, k) => k > 0 && messages < steps[k - 1]!.messages)
  const missed = steps.filter(({ use }) => share(use) < 0.85)
  const largest = Math.max(...steps.map(({ use }) => use.read + use.write + use.input))
  console.log(`${steps.length} steps, ${openings.length} openings, largest ${Math.round(largest / 4)} tokens, openings read ${openings.map(({ use }) => `${Math.round(100 * share(use))}%`).join(', ')}`)
  expect(openings.length).toBeGreaterThanOrEqual(2)
  expect(missed).toEqual(openings)
  expect(Math.min(...openings.map(({ use }) => use.read))).toBeGreaterThan(20_000 + 30_000 + 80_000)
})
