import { mkdirSync } from 'node:fs'
import { AT_ONCE } from './compactor.ts'
import { Histories } from './histories.ts'
import { runImport } from './import.ts'
import { Folds } from './folds.ts'
import { folding, imports, onFilter, recall } from './routes.ts'
import { Tally } from './tally.ts'
import { cmodJson, Senders } from './senders.ts'
import { PORT, poolAddresses, poolUrl } from './service.ts'
import plugin from '../../.claude-plugin/plugin.json' with { type: 'json' }

const VERSION = plugin.version

const bodyOf = (request: Request): Promise<Record<string, unknown> | undefined> =>
  request.json().then((input) => input as Record<string, unknown>, () => undefined)

const notJson = (request: Request): Response => {
  console.error(`totalrecall: ${request.method} ${new URL(request.url).pathname} from ${request.headers.get('user-agent') ?? 'an unnamed client'} sent no JSON body`)
  return new Response('The body must be JSON.', { status: 400 })
}

const POOL_CHECK_MS = 60_000
const REPORT_MS = 3_600_000

const isPoolHere = (): Promise<boolean> =>
  poolAddresses().then(
    ({ isHere }) => isHere,
    (error: unknown) => {
      console.error(`totalrecall: could not find the pool at ${poolUrl()}: ${error instanceof Error ? error.message : String(error)}`)
      return false
    },
  )

const serve = async (folder: string): Promise<void> => {
  while (!(await isPoolHere())) await Bun.sleep(POOL_CHECK_MS)
  mkdirSync(folder, { recursive: true })
  const tally = new Tally()
  const folds = new Folds(tally)
  setInterval(() => {
    for (const line of tally.report()) console.error(line)
  }, REPORT_MS).unref()
  const histories = new Histories(folder, folds.complete, new Senders(cmodJson), tally)
  const error = (failure: Error): Response => {
    console.error(`totalrecall: ${failure.message}`)
    return new Response(failure.message, { status: 500 })
  }
  Bun.serve({
    hostname: '127.0.0.1',
    port: PORT,
    async fetch(request, server) {
      server.timeout(request, 0)
      const url = new URL(request.url)
      const input = await bodyOf(request)
      if (input === undefined) return notJson(request)
      return imports(histories, url.pathname, input) ?? recall(histories, url.pathname, input) ?? (await folding(folds, url.pathname, input, request.signal)) ?? (await onFilter(histories.get(url.searchParams.get('history') ?? undefined), url, input))
    },
    error,
  })
  const { addresses } = await poolAddresses()
  for (const address of addresses.filter((each) => !isLoopback(each))) {
    Bun.serve({
      hostname: address,
      port: PORT,
      async fetch(request) {
        const input = await bodyOf(request)
        if (input === undefined) return notJson(request)
        return imports(histories, new URL(request.url).pathname, input) ?? new Response('Only imported and import answer here.', { status: 404 })
      },
      error,
    })
  }
  console.log(`127.0.0.1:${PORT}`)
  console.error(`totalrecall serves the chat in ${folder} on port ${PORT}, beside the pool at ${poolUrl()}.`)
}

const isLoopback = (address: string): boolean => address === '::1' || address.startsWith('127.')

const program = (path: string, body: object): Promise<unknown> => {
  const host = new URL(poolUrl()).hostname
  const url = `http://${host}:${PORT}${path}`
  return fetch(url, { method: 'POST', body: JSON.stringify(body) }).then(async (response) => {
    if (!response.ok) throw new Error(`${url} answered ${response.status}: ${await response.text()}`)
    return response.json()
  })
}

const [command, argument] = process.argv.slice(2)
if (command === '--version') console.log(VERSION)
else if (command === 'serve' && argument === undefined && process.env['CMOD_DATA'] !== undefined) await serve(process.env['CMOD_DATA'])
else if (command === 'import') {
  await runImport(process.argv.slice(3), program, (line) => console.log(line), AT_ONCE).catch((error: unknown) => {
    console.error(`totalrecall import: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  })
} else {
  console.error('Usage: totalrecall serve, which cmod runs with CMOD_DATA | totalrecall import [since <YYYY-MM-DD>] [tools] [<export>…] [go]')
  process.exit(2)
}
