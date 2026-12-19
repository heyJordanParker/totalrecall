import { expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { folderOf, Histories } from '../src/histories.ts'
import { Pool } from '../src/pool.ts'
import { recall } from '../src/routes.ts'
import { Senders } from '../src/senders.ts'

const NO_CMOD = new Senders(async (args) => {
  throw new Error(`no cmod in this test: ${args.join(' ')}`)
})

const root = () => mkdtempSync(join(tmpdir(), 'histories-'))
const pool = new Pool('http://127.0.0.1:9')

test('the global history stays where the one chat always lived, and every other history gets its own folder', () => {
  expect(folderOf('/data', 'everything')).toBe('/data')
  expect(folderOf('/data', 'user/architect')).toBe('/data/histories/user/architect')
  expect(folderOf('/data', 'project/dent/~/Developer/dent')).toBe('/data/histories/project/dent/~%2FDeveloper%2Fdent')
  expect(folderOf('/data', 'local/triage/mac-studio:/Users/me/dent')).toBe('/data/histories/local/triage/mac-studio%3A%2FUsers%2Fme%2Fdent')
})

test('a history that names no scope, no agent, or a place its scope does not take is refused', () => {
  for (const key of ['user', 'team/a', '../../etc', 'user/', 'user/a/b', 'project/a', 'local/a', 'user/..', 'project/../..', 'local/a/..']) expect(() => folderOf('/data', key)).toThrow(`${key} is no history`)
})

test('each history keeps its own messages, and comes back after a restart', () => {
  const folder = root()
  const histories = new Histories(folder, pool, NO_CMOD)
  histories.get('user/architect').chat.log('user', 'only the architect reads this')
  expect(histories.get('everything').chat.total).toBe(0)
  expect(histories.get('user/architect').chat.total).toBe(1)
  const again = new Histories(folder, pool, NO_CMOD)
  expect(again.get('user/architect').chat.rendered()).toEqual(['0+1|user: only the architect reads this'])
  expect(again.get().chat.total).toBe(0)
})

test('a team’s view names the agent that wrote each message', () => {
  const { chat } = new Histories(root(), pool, NO_CMOD).get('project/dent/~/dent')
  chat.log('user', 'plan the funnel', [], 'architect')
  chat.log('claude', 'triaged', [], 'triage')
  expect(chat.rendered()).toEqual(['0+1|user: [architect] plan the funnel', '1+1|claude: [triage] triaged'])
})

test('the program answers zoom, date, agent, and view on its own address, from the history each call names', async () => {
  const histories = new Histories(root(), pool, NO_CMOD)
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

test('the program says whether the history logged a session, so a branch it never logged is kept', async () => {
  const histories = new Histories(root(), pool, NO_CMOD)
  histories.get('user/architect').sessions.keep('branch', ['k1'], 0)
  const asked = async (session: string) => recall(histories, '/logged', { history: 'user/architect', session })?.json()
  expect(await asked('branch')).toBe(true)
  expect(await asked('never-logged')).toBe(false)
})
