import { expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { folderOf, Histories } from '../src/histories.ts'
import { Pool } from '../src/pool.ts'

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
  const histories = new Histories(folder, pool)
  histories.get('user/architect').chat.log('user', 'only the architect reads this')
  expect(histories.get('everything').chat.total).toBe(0)
  expect(histories.get('user/architect').chat.total).toBe(1)
  const again = new Histories(folder, pool)
  expect(again.get('user/architect').chat.rendered()).toEqual(['0+1|user: only the architect reads this'])
  expect(again.get().chat.total).toBe(0)
})

test('a team’s view names the agent that wrote each message', () => {
  const { chat } = new Histories(root(), pool).get('project/dent/~/dent')
  chat.log('user', 'plan the funnel', [], 'architect')
  chat.log('claude', 'triaged', [], 'triage')
  expect(chat.rendered()).toEqual(['0+1|user: [architect] plan the funnel', '1+1|claude: [triage] triaged'])
})
