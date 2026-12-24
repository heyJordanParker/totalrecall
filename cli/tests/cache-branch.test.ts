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

test('a branch whose system prompt differs from its main session’s reads the view the main session sent', async () => {
  const { chat, converse, branch } = replay()
  await converse(100)
  const view = chat.rendered().join('\n').length
  const asked = branch('main').then(async (main) => [main, await branch('one', `The agent’s newer prompt. ${'q'.repeat(20_000)}`)] as const)
  await settle()
  const [main, other] = await asked
  setSystemTime()
  console.log(`view: ${view}; main session: ${main.read} read; branch: ${other.read} read, ${other.write} written`)
  expect(main.write).toBeGreaterThan(view)
  expect(other.read - main.read).toBeGreaterThan(0.95 * view)
})
