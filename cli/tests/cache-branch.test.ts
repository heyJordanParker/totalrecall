import { expect, setSystemTime, test } from 'bun:test'
import { replay, settle } from './replay.ts'

test('a new branch reads the view another branch of its agent sent, though each has its own git status', async () => {
  const { chat, converse, branch } = replay()
  await converse(300)
  const view = chat.rendered().join('\n').length
  const asked = branch('one').then(async (first) => [first, await branch('two')] as const)
  await settle()
  const [first, second] = await asked
  setSystemTime()
  console.log(`view: ${view}; first branch: ${first.read} read; second: ${second.read} read, ${second.write} written`)
  expect(first.read).toBeLessThan(view)
  expect(second.read - first.read).toBeGreaterThan(0.95 * view)
})
