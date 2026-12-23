import { expect, setSystemTime, test } from 'bun:test'
import { imported, now, replay, report, share, written } from './replay.ts'

test('turns and compactions after an import read at least 95% of their input from the cache, as UniiChat’s do', async () => {
  const { chat, uses, converse } = replay()
  chat.logImported(imported(750), new Date(now))
  await converse(1500)
  setSystemTime()
  console.log(report(uses))
  expect(share(uses.turn)).toBeGreaterThanOrEqual(0.95)
  expect(share(uses.compaction)).toBeGreaterThanOrEqual(0.95)
  expect(written(uses.compaction)).toBeLessThanOrEqual(0.05)
})
