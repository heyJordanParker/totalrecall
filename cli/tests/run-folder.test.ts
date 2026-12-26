import { expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const MAKES_A_FOLDER = `mkdtempSync(join(tmpdir(), 'left-'))`
const HANGS = `${MAKES_A_FOLDER}; console.log('made'); await new Promise(() => setInterval(() => {}, 1000))`

const computer = () => mkdtempSync(join(tmpdir(), 'computer-'))

const run = (temporary: string, body: string, limit = 60_000) => {
  const file = join(mkdtempSync(join(tmpdir(), 'suite-')), 'one.test.ts')
  writeFileSync(file, `import { test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
test('one', async () => { ${body} }, ${limit})`)
  return Bun.spawn([process.execPath, 'test', file], { cwd: join(import.meta.dir, '..'), stdout: 'pipe', stderr: 'pipe', env: { ...process.env, TMPDIR: temporary } })
}

const stopped = async (temporary: string, signal: NodeJS.Signals) => {
  const running = run(temporary, HANGS)
  for await (const chunk of running.stdout) if (new TextDecoder().decode(chunk).includes('made')) break
  running.kill(signal)
  await running.exited
}

test('a run of the tests leaves nothing in the computer’s temporary folder', async () => {
  const temporary = computer()
  expect(await run(temporary, MAKES_A_FOLDER).exited).toBe(0)
  expect(readdirSync(temporary)).toEqual([])
})

test('a run stopped halfway leaves nothing in the computer’s temporary folder', async () => {
  const temporary = computer()
  await stopped(temporary, 'SIGTERM')
  expect(readdirSync(temporary)).toEqual([])
})

test('a run deletes what a killed run left in the computer’s temporary folder', async () => {
  const temporary = computer()
  await stopped(temporary, 'SIGKILL')
  expect(readdirSync(temporary)).toHaveLength(1)
  await run(temporary, MAKES_A_FOLDER).exited
  expect(readdirSync(temporary)).toEqual([])
})

test('a test that goes on after its time limit leaves nothing in the computer’s temporary folder', async () => {
  const temporary = computer()
  await run(temporary, `for (;;) { ${MAKES_A_FOLDER}; await new Promise(setImmediate) }`, 20).exited
  expect(readdirSync(temporary)).toEqual([])
})
