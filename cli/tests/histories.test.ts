import { expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { folderOf, Histories } from '../src/histories.ts'
import type { Model } from '../src/folds.ts'
import { Home } from '../src/home.ts'
import { filterOn, homing, recall } from '../src/routes.ts'
import { Senders } from '../src/senders.ts'

const NO_CMOD = new Senders(async (args) => {
  throw new Error(`no cmod in this test: ${args.join(' ')}`)
})

const root = () => mkdtempSync(join(tmpdir(), 'histories-'))
const model: Model = async () => ({ isAnswered: false, reason: 'api-error', status: 500 })

test('the global history stays where the one chat always lived, and every other history gets its own folder', () => {
  expect(folderOf('/data', 'everything')).toBe('/data')
  expect(folderOf('/data', 'user/architect')).toBe('/data/histories/user/architect')
  expect(folderOf('/data', 'project/shop/~/Developer/shop')).toBe('/data/histories/project/shop/~%2FDeveloper%2Fshop')
  expect(folderOf('/data', 'local/triage/mac-studio:/Users/me/shop')).toBe('/data/histories/local/triage/mac-studio%3A%2FUsers%2Fme%2Fshop')
})

test('a history that names no scope, no agent, or a place its scope does not take is refused', () => {
  for (const key of ['user', 'team/a', '../../etc', 'user/', 'user/a/b', 'project/a', 'local/a', 'user/..', 'project/../..', 'local/a/..']) expect(() => folderOf('/data', key)).toThrow(`${key} is no history`)
})

test('each history keeps its own messages, and comes back after a restart', () => {
  const folder = root()
  const histories = new Histories(folder, model, NO_CMOD)
  histories.get('user/architect').chat.log('user', 'only the architect reads this')
  expect(histories.get('everything').chat.total).toBe(0)
  expect(histories.get('user/architect').chat.total).toBe(1)
  const again = new Histories(folder, model, NO_CMOD)
  expect(again.get('user/architect').chat.rendered()).toEqual(['0+1|user: only the architect reads this'])
  expect(again.get().chat.total).toBe(0)
})

test('a team’s view names the agent that wrote each message', () => {
  const { chat } = new Histories(root(), model, NO_CMOD).get('project/shop/~/shop')
  chat.log('user', 'plan the funnel', [], 'architect')
  chat.log('claude', 'triaged', [], 'triage')
  expect(chat.rendered()).toEqual(['0+1|user: [architect] plan the funnel', '1+1|claude: [triage] triaged'])
})

test('the program answers zoom, date, agent, and view on its own address, from the history each call names', async () => {
  const histories = new Histories(root(), model, NO_CMOD)
  histories.get('user/architect').chat.log('user', 'only the architect reads this')
  const asked = async (path: string, input: Record<string, unknown>) => recall(histories, path, input)?.json()
  expect(await asked('/zoom', { history: 'user/architect', zoom: { id: 0, n: 1 } })).toEqual([{ type: 'text', text: '0|user: only the architect reads this' }])
  expect(await asked('/zoom', { history: 'everything', zoom: { id: 0, n: 1 } })).toEqual([{ type: 'text', text: 'There is no message 0. The chat has messages 0 to -1.' }])
  expect(await asked('/date', { history: 'user/architect', id: 0 })).toMatch(/\d{4}/)
  expect(await asked('/agent', { history: 'user/architect', name: 'Check the ads' })).toBeNull()
  expect(await asked('/view', { history: 'user/architect', session: 'test-session' })).toContain('0+1|user: only the architect reads this')
  expect(await asked('/view', { history: 'everything', session: 'test-session' })).not.toContain('architect')
  expect(recall(histories, '/on', {})).toBeUndefined()
})

const SERVER = { id: 'b-server', name: 'server' }

test('a computer with no chat starts one only when asked, and says it holds it from then on', async () => {
  const folder = join(root(), 'data')
  const home = new Home(folder)
  const start = () => void new Histories(folder, model, NO_CMOD)
  expect(await homing(home, start, '/holds', {})!.json()).toEqual({ holds: false, home: null })
  expect(homing(home, start, '/start', {})!.status).toBe(200)
  expect(await homing(home, start, '/holds', {})!.json()).toEqual({ holds: true, home: null })
})

test('a computer that knows the chat lives on another never starts a second one', async () => {
  const folder = join(root(), 'data')
  const start = () => {
    throw new Error('a second chat')
  }
  homing(new Home(folder), start, '/home', { device: SERVER })
  const again = new Home(folder)
  expect(await homing(again, start, '/holds', {})!.json()).toEqual({ holds: false, home: SERVER })
  expect(homing(again, start, '/start', {})!.status).toBe(409)
})

test('each request goes to the history its session’s filter names, spoken as the agent it names', async () => {
  const histories = new Histories(root(), model, NO_CMOD)
  const request = { id: 'r1', path: '/v1/messages', headers: { 'x-claude-code-session-id': 's1' }, body: { system: [], tools: [{ name: 'Bash', input_schema: {} }, { name: 'mcp__totalrecall__zoom' }], messages: [{ role: 'user', content: 'plan the funnel' }] } }
  const filter = filterOn(histories)
  await filter.request({ request }, { session: 's1', device: 'mac:/shop', history: 'project/shop/~/shop', agent: 'architect' })
  expect(histories.get('project/shop/~/shop').chat.rendered()).toEqual(['0+1|user: [architect] plan the funnel'])
  expect(histories.get().chat.total).toBe(0)
  expect((await filter.request({ request }, { strip: true })).body).toMatchObject({ tools: [{ name: 'Bash' }] })
  expect(histories.get().chat.total).toBe(0)
})
