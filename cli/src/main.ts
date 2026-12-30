import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { provide } from '@cmodjs/core/mod.js'
import { connect, type Connection } from '@cmodjs/core/rpc.js'
import { holderOf, type Reach } from '../../src/holder.ts'
import type { Device } from '../../src/protocol.ts'
import { AT_ONCE } from './compactor.ts'
import { BufferCleanup } from './cleanup.ts'
import { Histories } from './histories.ts'
import { HELP, importOptions, runImport } from './import.ts'
import { Folds } from './folds.ts'
import { filterOn, folding, homing, imports, recall } from './routes.ts'
import { Tally } from './tally.ts'
import { cmodJson, Senders } from './senders.ts'
import { Home } from './home.ts'
import { Holders } from './holders.ts'
import { oldHolders } from './old-holders.ts'
import { Threads } from './threads.ts'
import plugin from '../../.claude-plugin/plugin.json' with { type: 'json' }

const VERSION = plugin.version

const bodyOf = (request: Request): Promise<Record<string, unknown> | undefined> =>
  request.json().then((input) => input as Record<string, unknown>, () => undefined)

const notJson = (request: Request): Response => {
  console.error(`totalrecall: ${request.method} ${new URL(request.url).pathname} from ${request.headers.get('user-agent') ?? 'an unnamed client'} sent no JSON body`)
  return new Response('The body must be JSON.', { status: 400 })
}

const REPORT_MS = 3_600_000

const chat = async (connection: Connection): Promise<(path: string, body: object) => Promise<unknown>> => {
  const named = [plugin.name, plugin.name]
  const reach: Reach = async (device, path, input) => {
    const { url, socketPath } = (await connection.call('cmod/Programs', 'forward', [...named, device.id])) as { url: string; socketPath?: string }
    const response = await fetch(`${url}${path}`, { method: 'POST', body: JSON.stringify(input), ...(socketPath === undefined ? {} : { unix: socketPath }) })
    if (!response.ok) throw new Error(`total recall on ${device.name} answered ${path} with ${response.status}: ${await response.text()}`)
    return response.json()
  }
  const holder = await holderOf((await connection.call('cmod/Programs', 'devices', named)) as readonly Device[], reach)
  return (path, body) => reach(holder, path, body)
}

const serve = async (data: string, cache: string): Promise<void> => {
  const home = new Home(data)
  const tally = new Tally()
  const folds = new Folds(tally)
  setInterval(() => {
    for (const line of tally.report()) console.error(line)
  }, REPORT_MS).unref()
  mkdirSync(data, { recursive: true })
  const connected = connect()
  void connected.then((cmod) => {
    const threads = new Threads(new Holders(join(data, 'holders.sqlite')), cmod, oldHolders)
    provide('totalrecall/Threads', { decide: (call) => threads.decide(call), route: (mail, newBranch) => threads.route(mail, newBranch), release: (session) => threads.release(session) })
  }).catch((error: unknown) => console.error(`totalrecall decides no Board call and routes no mail: ${error instanceof Error ? error.message : String(error)}`))
  let histories: Histories | undefined
  const hold = (): void => {
    const held = new Histories(data, folds.complete, new Senders(cmodJson), tally)
    histories = held
    const cleanup = new BufferCleanup(async (...asked) => (await connected).call(...asked))
    void connected.then(() => provide('totalrecall/Filter', filterOn(held, cleanup)))
    console.error(`totalrecall holds the chat in ${data}.`)
  }
  if (home.held().holds) hold()
  mkdirSync(cache, { recursive: true })
  const socket = join(cache, 'totalrecall.sock')
  rmSync(socket, { force: true })
  Bun.serve({
    unix: socket,
    async fetch(request, server) {
      server.timeout(request, 0)
      const { pathname } = new URL(request.url)
      const input = await bodyOf(request)
      if (input === undefined) return notJson(request)
      const homed = homing(home, hold, pathname, input)
      if (homed !== undefined) return homed
      if (histories === undefined) return new Response('This computer holds no chat.', { status: 404 })
      return imports(histories, pathname, input) ?? recall(histories, pathname, input) ?? (await folding(folds, pathname, input, request.signal)) ?? new Response('No such route.', { status: 404 })
    },
    error(failure) {
      console.error(`totalrecall: ${failure.message}`)
      return new Response(failure.message, { status: 500 })
    },
  })
  console.log(`unix:${socket}`)
}

const ask = async (question: string): Promise<string> => {
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  const ended = new Promise<string>((resolve) => terminal.once('close', () => resolve('n')))
  const answer = await Promise.race([terminal.question(question), ended])
  terminal.close()
  return answer
}

const [command, argument] = process.argv.slice(2)
const { CMOD_DATA: data, CMOD_CACHE: cache, CMOD_SESSION: session } = process.env
if (command === '--version') console.log(VERSION)
else if (command === 'serve' && argument === undefined && data !== undefined && cache !== undefined) {
  const own = session === undefined ? undefined : join(cache, session.slice(0, 8))
  await serve(own ?? data, own ?? cache)
}
else if (command === 'import') {
  const args = process.argv.slice(3)
  if (args.includes('--help')) {
    console.log(HELP)
    process.exit(0)
  }
  process.env['CMOD_MOD'] = plugin.name
  await Promise.resolve(args)
    .then(importOptions)
    .then(async (options) => runImport(options, await connect().then(chat), (line) => console.log(line), AT_ONCE, process.stdin.isTTY && process.stdout.isTTY ? ask : undefined))
    .catch((error: unknown) => {
      console.error(`totalrecall import: ${error instanceof Error ? error.message : String(error)}`)
      process.exit(1)
    })
  process.exit(0)
} else {
  console.error('Usage: totalrecall serve, which cmod runs with CMOD_DATA and CMOD_CACHE | totalrecall import [--since <day>] [--tools] [--yes] [<export>…]')
  process.exit(2)
}
