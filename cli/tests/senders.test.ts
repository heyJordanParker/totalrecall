import { afterEach, expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Senders } from '../src/senders.ts'

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

test('a cmod call that never answers ends after its time and fails', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'totalrecall-cmod-'))
  folders.push(folder)
  writeFileSync(join(folder, 'cmod'), '#!/bin/sh\nexec tail -f /dev/null\n')
  chmodSync(join(folder, 'cmod'), 0o755)
  const call = `import { cmodJson } from '${join(import.meta.dir, '../src/senders.ts')}'
await cmodJson(['sessions', 'list', '--device', 'mac'], 300).catch((error) => console.log(error.message))`

  const started = Date.now()
  const run = Bun.spawn(['bun', '-e', call], { stdout: 'pipe', env: { ...process.env, PATH: `${folder}:${process.env['PATH']}` } })

  expect((await new Response(run.stdout).text()).trim()).toBe('cmod sessions list --device mac gave no answer in 0.3 s')
  expect(Date.now() - started).toBeLessThan(4_000)
})

test("lookups of one computer's senders share one running list", async () => {
  const asked: string[][] = []
  let answer: (running: object[]) => void = () => {}
  const senders = new Senders((args) => {
    asked.push([...args])
    return new Promise((resolve) => (answer = resolve))
  })

  const first = senders.ofProcess('mac', 10, undefined)
  const second = senders.ofProcess('mac', 20, undefined)
  answer([
    { process: { pid: 10 }, metadata: { totalrecall: { agent: 'cto' } } },
    { process: { pid: 20 }, agentType: 'engineer' },
  ])

  expect(await Promise.all([first, second])).toEqual(['cto', 'engineer'])
  expect(asked).toEqual([['sessions', 'list', '--device', 'mac', '--running', '--every-project']])

  const third = senders.ofProcess('mac', 30, undefined)
  answer([{ process: { pid: 30 } }])
  expect(await third).toBe('claude')
  expect(asked.length).toBe(2)
})
