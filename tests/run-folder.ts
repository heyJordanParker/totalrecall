import { afterAll } from 'bun:test'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

const PREFIX = 'totalrecall-run-'

const remove = (folder: string) => rmSync(folder, { recursive: true, force: true })

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}

const computer = tmpdir()

if (!basename(computer).startsWith(PREFIX)) {
  for (const name of readdirSync(computer)) {
    if (name.startsWith(PREFIX) && !isAlive(Number.parseInt(name.slice(PREFIX.length), 10))) remove(join(computer, name))
  }
  const folder = mkdtempSync(join(computer, `${PREFIX}${process.pid}-`))
  process.env.TMPDIR = folder
  afterAll(() => remove(folder))
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.once(signal, () => {
      remove(folder)
      process.exit(130)
    })
  }
}
