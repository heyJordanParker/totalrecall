import { afterEach, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Branches, STALE_MS } from '../src/branches.ts'
import { Chat } from '../src/chat.ts'
import { Compactor } from '../src/compactor.ts'
import { Filter, OWN_TOOLS, type Tool } from '../src/filter.ts'
import { zoom } from '../src/routes.ts'
import { Pool, type Block } from '../src/pool.ts'
import { Senders } from '../src/senders.ts'
import { Sessions } from '../src/sessions.ts'

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

const setup = (folder = mkdtempSync(join(tmpdir(), 'totalrecall-branches-'))) => {
  folders.push(folder)
  const chat = new Chat(folder)
  const compactor = new Compactor(chat, new Pool('http://pool', (async () => new Response('', { status: 500 })) as unknown as typeof fetch), 'totalrecall-compaction', () => Promise.resolve())
  const sessions = new Sessions(join(folder, 'sessions'))
  const branches = new Branches(join(folder, 'branches'), chat)
  const filter = new Filter(chat, compactor, sessions, new Senders(async (args) => { throw new Error(`no cmod in this test: ${args.join(' ')}`) }), () => false, branches)
  return { folder, chat, branches, filter, sessions }
}

const DEVICE = 'mac:/work'
const TOOLS: Tool[] = [{ name: 'Bash', description: 'Runs a command.', input_schema: { type: 'object' } }, { name: OWN_TOOLS.zoom, description: 'zoom', input_schema: { type: 'object' } }]
const BRANCHED = { isBranched: true }
const said = (text: string) => ({ role: 'user', content: [{ type: 'text', text }] })
const body = (messages: unknown[]) => ({ model: 'claude-opus-5-5', max_tokens: 128_000, stream: true, system: [], tools: TOOLS, messages })
const headers = (session: string) => ({ 'x-claude-code-session-id': session })

const answer = (filter: Filter, id: string, block: Block): void => {
  filter.response({ id, body: { type: 'message', content: [block] }, endOfStream: true })
}

const deviceBlock = (answered: { body?: unknown }): string => {
  const sent = answered.body as { messages: { content: Block[] }[] }
  return String(sent.messages[0]!.content.find((block) => String(block['text']).startsWith('device: '))!['text'])
}

test('a branched turn lands in the chat as one block when it ends, after what other sessions said meanwhile', async () => {
  const { chat, filter } = setup()
  await filter.request(DEVICE, { id: 'r1', path: '/v1/messages', headers: headers('s1'), body: body([said('fix the login bug')]) }, BRANCHED)
  expect(chat.total).toBe(0)
  const other = await filter.request(DEVICE, { id: 'r2', path: '/v1/messages', headers: headers('s2'), body: body([said('what time is it')]) })
  expect(deviceBlock(other)).toContain('- "fix the login bug": mcp__totalrecall__zoom("fix the login bug")')
  answer(filter, 'r1', { type: 'text', text: 'Fixed the login bug.' })
  expect([0, 1, 2].map((id) => chat.message(id).text)).toEqual(['what time is it', 'fix the login bug', 'Fixed the login bug.'])
})

test('zoom reads an open branch’s steps so far', async () => {
  const { chat, branches, filter } = setup()
  await filter.request(DEVICE, { id: 'r1', path: '/v1/messages', headers: headers('s1'), body: body([said('fix the login bug')]) }, BRANCHED)
  answer(filter, 'r1', { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'make' } })
  expect(zoom({ chat, branches }, { id: 'fix the login bug' })).toEqual([{ type: 'text', text: `user: fix the login bug\n\ntool: Bash {"command":"make","device":"${DEVICE}"}` }])
})

test('an interrupted turn lands when its session sends its next request', async () => {
  const { chat, filter } = setup()
  const first = said('fix the login bug')
  await filter.request(DEVICE, { id: 'r1', path: '/v1/messages', headers: headers('s1'), body: body([first]) }, BRANCHED)
  const call = { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'make' } }
  answer(filter, 'r1', call)
  expect(chat.total).toBe(0)
  await filter.request(DEVICE, { id: 'r2', path: '/v1/messages', headers: headers('s1'), body: body([first, { role: 'assistant', content: [call] }, said('stop, do the signup page')]) }, BRANCHED)
  expect([0, 1].map((id) => chat.message(id).text)).toEqual(['fix the login bug', `Bash {"command":"make","device":"${DEVICE}"}`])
  expect(chat.total).toBe(2)
})

test('an open branch lands an hour after its last step, and survives a restart until then', async () => {
  const { folder, filter } = setup()
  await filter.request(DEVICE, { id: 'r1', path: '/v1/messages', headers: headers('s1'), body: body([said('fix the login bug')]) }, BRANCHED)
  const again = setup(folder)
  again.branches.landStale(new Date(Date.now() + STALE_MS / 2))
  expect(again.chat.total).toBe(0)
  again.branches.landStale(new Date(Date.now() + STALE_MS))
  expect(again.chat.message(0).text).toBe('fix the login bug')
  expect(setup(folder).branches.shown()).toBe('')
})

test('a compaction mid-turn reads the session’s own open branch', async () => {
  const { branches, filter } = setup()
  await filter.request(DEVICE, { id: 'r1', path: '/v1/messages', headers: headers('s1'), body: body([said('fix the login bug')]) }, BRANCHED)
  expect(branches.own('s1')).toBe('\n\nThis session\'s turn so far, not yet in the chat:\nuser: fix the login bug')
  expect(branches.own('s2')).toBe('')
})

test('a copy of a session never logs the conversation it copied again', async () => {
  const { chat, filter } = setup()
  const first = said('fix the login bug')
  await filter.request(DEVICE, { id: 'r1', path: '/v1/messages', headers: headers('s1'), body: body([first]) }, BRANCHED)
  const reply = { type: 'text', text: 'Fixed.' }
  answer(filter, 'r1', reply)
  expect(chat.total).toBe(2)
  await filter.request(DEVICE, { id: 'r2', path: '/v1/messages', headers: headers('copy'), body: body([first, { role: 'assistant', content: [reply] }, said('and the signup page')]) }, { ...BRANCHED, copyOf: 's1' })
  answer(filter, 'r2', { type: 'text', text: 'Done too.' })
  expect([0, 1, 2, 3].map((id) => chat.message(id).text)).toEqual(['fix the login bug', 'Fixed.', 'and the signup page', 'Done too.'])
  expect(chat.total).toBe(4)
})
