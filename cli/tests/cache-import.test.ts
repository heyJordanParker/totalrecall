import { expect, setSystemTime, test } from 'bun:test'
import { imported, later, now, replay, report, settle, share, written } from './replay.ts'

test('an import’s summaries read at least 95% of their input from the cache', async () => {
  const { chat, uses } = replay()
  const backlog = imported(3000)
  for (let k = 0; k < backlog.length; k += 500) later(k * 20, () => chat.logImported(backlog.slice(k, k + 500), new Date(now)))
  await settle()
  setSystemTime()
  console.log(report(uses))
  expect(share(uses.compaction)).toBeGreaterThanOrEqual(0.95)
  expect(written(uses.compaction)).toBeLessThanOrEqual(0.05)
})
