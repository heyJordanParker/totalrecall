import { afterEach, expect, setSystemTime, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Branches, STALE_MS } from '../src/branches.ts'
import { Chat } from '../src/chat.ts'
import { Compactor } from '../src/compactor.ts'
import { Filter, OWN_TOOLS, type Tool } from '../src/filter.ts'
import { filterOn, zoom } from '../src/routes.ts'
import type { Block } from '../src/pool.ts'
import { Senders } from '../src/senders.ts'
import { Sessions } from '../src/sessions.ts'

process.env.TZ = 'UTC'

afterEach(() => void setSystemTime())

const setup = (folder = mkdtempSync(join(tmpdir(), 'totalrecall-branches-'))) => {
  const chat = new Chat(folder)
  const compactor = new Compactor(chat, async () => ({ isAnswered: false, reason: 'api-error', status: 500 }), () => Promise.resolve())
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

test('zoom gives a message whole also when its number, n, and at come as text', async () => {
  const { chat, branches } = setup()
  chat.log('user', 'the first')
  chat.log('claude', 'y'.repeat(40_000))
  expect(zoom({ chat, branches }, { id: '0', n: '1' })).toEqual([{ type: 'text', text: '0|user: the first' }])
  expect(zoom({ chat, branches }, { id: '0', n: '2' })).toEqual(zoom({ chat, branches }, { id: 0, n: 2 }))
  expect(zoom({ chat, branches }, { id: '1', n: '1', at: '30000' })).toEqual(zoom({ chat, branches }, { id: 1, n: 1, at: 30_000 }))
  expect(zoom({ chat, branches }, { id: '99' })).toEqual([{ type: 'text', text: expect.stringMatching(/^There is no message 99\./) }])
})

test('zoom finds an open branch by its name first, also when the name is a number, and says when a text is neither', async () => {
  const { chat, branches, filter } = setup()
  chat.log('user', 'the first')
  await filter.request(DEVICE, { id: 'r1', path: '/v1/messages', headers: headers('s1'), body: body([said('0')]) }, BRANCHED)
  expect(zoom({ chat, branches }, { id: '0', n: 1 })).toEqual([{ type: 'text', text: 'user: 0' }])
  expect(zoom({ chat, branches }, { id: 'the signup page' })).toEqual([{ type: 'text', text: 'No agent is named the signup page.' }])
  expect(zoom({ chat, branches }, { id: '' })).toEqual([{ type: 'text', text: 'No agent is named .' }])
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

const compactedInTurn = async () => {
  const { chat, branches, filter } = setup()
  await filter.request(DEVICE, { id: 'r1', path: '/v1/messages', headers: headers('s1'), body: body([said('fix the login bug')]) }, BRANCHED)
  answer(filter, 'r1', { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'make' } })
  const open = `user: fix the login bug\n\ntool: Bash {"command":"make","device":"${DEVICE}"}`
  const view = `<chat>\n</chat>${branches.own('s1')}`
  const next = async (...openings: string[]): Promise<string[]> => {
    const answered = await filter.request(DEVICE, { id: 'r2', path: '/v1/messages', headers: headers('s1'), body: body([{ role: 'user', content: [view, ...openings].map((text) => ({ type: 'text', text })) }]) }, BRANCHED)
    return (answered.body as { messages: { content: Block[] }[] }).messages[0]!.content.map((block) => String(block['text']))
  }
  const logged = (): string[] => Array.from({ length: chat.total }, (_, id) => chat.message(id).text)
  return { open, next, logged }
}

test.each([['the person’s words', 'now the signup page'], ['a message a plugin sent', 'The cmod plugin sent a message:\nMessage 7 from reviewer: now the signup page\n\nThis is how Claude Code surfaces a prompt a plugin submits between turns — it starts this turn in the user\'s place. Address the message above.']])('a session that compacts in an open turn logs that turn once, and the view its next context opens with is never the person’s words, when %s open the next turn', async (_, opening) => {
  const { open, next, logged } = await compactedInTurn()
  const texts = await next(opening)
  expect(logged()).toEqual(['fix the login bug', `Bash {"command":"make","device":"${DEVICE}"}`])
  expect(texts.at(-1)).toBe(opening)
  expect(texts.filter((text) => text.includes(open))).toEqual([])
})

test('a turn that goes on after its session compacted reads its steps so far whole, after the chat’s newest view', async () => {
  const { open, next, logged } = await compactedInTurn()
  const texts = await next()
  expect(logged()).toEqual(['fix the login bug', `Bash {"command":"make","device":"${DEVICE}"}`])
  expect(texts.at(-1)).toBe(`This session's turn so far, not yet in the chat:\n${open}`)
  expect(texts.filter((text) => text.startsWith('<chat>\n'))).toHaveLength(1)
})

test('a copy of a session never logs the conversation it copied again', async () => {
  const { chat, filter } = setup()
  setSystemTime(new Date('2026-12-17T01:02:00.000Z'))
  const first = said('fix the login bug')
  await filter.request(DEVICE, { id: 'r1', path: '/v1/messages', headers: headers('s1'), body: body([first]) }, BRANCHED)
  const reply = { type: 'text', text: 'Fixed.' }
  answer(filter, 'r1', reply)
  expect(chat.total).toBe(2)
  await filter.request(DEVICE, { id: 'r2', path: '/v1/messages', headers: headers('copy'), body: body([first, { role: 'assistant', content: [reply] }, said('and the signup page')]) }, { ...BRANCHED, copyOf: 's1' })
  answer(filter, 'r2', { type: 'text', text: 'Done too.' })
  expect([0, 1, 2, 3, 4].map((id) => chat.message(id).text)).toEqual(['fix the login bug', 'Fixed.', 'Branch "and the signup page" ran beside the main session, 01:02 to 01:02:', 'and the signup page', 'Done too.'])
  expect(chat.total).toBe(5)
})

test('a branch lands under a heading that names it and when it ran beside the main session', async () => {
  const { chat, filter } = setup()
  setSystemTime(new Date('2026-12-17T01:02:00.000Z'))
  await filter.request(DEVICE, { id: 'r1', path: '/v1/messages', headers: headers('copy'), body: body([said('fix the login bug')]) }, { ...BRANCHED, copyOf: 's1' })
  setSystemTime(new Date('2026-12-17T01:09:00.000Z'))
  answer(filter, 'r1', { type: 'text', text: 'Fixed the login bug.' })
  expect([0, 1, 2].map((id) => `${chat.message(id).kind}: ${chat.message(id).text}`)).toEqual([
    'note: Branch "fix the login bug" ran beside the main session, 01:02 to 01:09:',
    'user: fix the login bug',
    'claude: Fixed the login bug.',
  ])
})

test('a branch that opens while a turn runs shows at the end of that turn’s newest message, and stays there', async () => {
  const { filter } = setup()
  setSystemTime(new Date('2026-12-17T01:02:00.000Z'))
  const asked = said('plan the release')
  await filter.request(DEVICE, { id: 'r1', path: '/v1/messages', headers: headers('s1'), body: body([asked]) }, BRANCHED)
  const call = { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'git log' } }
  answer(filter, 'r1', call)
  await filter.request(DEVICE, { id: 'r2', path: '/v1/messages', headers: headers('copy'), body: body([said('fix the login bug')]) }, { ...BRANCHED, copyOf: 's1' })
  const result = { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'a1b2 release 0.7' }] }
  const second = await filter.request(DEVICE, { id: 'r3', path: '/v1/messages', headers: headers('s1'), body: body([asked, { role: 'assistant', content: [call] }, result]) }, BRANCHED)
  const line = 'Branch "fix the login bug" opened at 01:02.\nmcp__totalrecall__zoom("fix the login bug") reads its steps so far.'
  const sent = (second.body as { messages: { content: Block[] }[] }).messages
  expect(sent.at(-1)!.content.at(-1)).toMatchObject({ type: 'text', text: line })
  const next = { type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'git tag' } }
  answer(filter, 'r3', next)
  const third = await filter.request(DEVICE, { id: 'r4', path: '/v1/messages', headers: headers('s1'), body: body([asked, { role: 'assistant', content: [call] }, result, { role: 'assistant', content: [next] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't2', content: 'v0.7.34' }] }]) }, BRANCHED)
  const again = (third.body as { messages: { content: Block[] }[] }).messages
  expect(again[sent.length - 1]!.content.map((block) => block['text'])).toEqual(sent.at(-1)!.content.map((block) => block['text']))
  expect(again.flatMap((message) => message.content).filter((block) => block['text'] === line)).toHaveLength(1)
})

test('a branch that opens beside a message Claude Code sends once keeps its note out of every assistant message', async () => {
  const { filter } = setup()
  setSystemTime(new Date('2026-12-17T01:02:00.000Z'))
  const asked = said('plan the release')
  await filter.request(DEVICE, { id: 'r1', path: '/v1/messages', headers: headers('s1'), body: body([asked]) }, BRANCHED)
  const call = { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'git log' } }
  answer(filter, 'r1', call)
  await filter.request(DEVICE, { id: 'r2', path: '/v1/messages', headers: headers('copy'), body: body([said('fix the login bug')]) }, { ...BRANCHED, copyOf: 's1' })
  const result = { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'a1b2 release 0.7' }] }
  const once = { role: 'system', content: [{ type: 'text', text: '<system-reminder>The release branch is protected.</system-reminder>' }] }
  await filter.request(DEVICE, { id: 'r3', path: '/v1/messages', headers: headers('s1'), body: body([asked, { role: 'assistant', content: [call] }, result, once]) }, BRANCHED)
  const next = { type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'git tag' } }
  answer(filter, 'r3', next)
  const later = await filter.request(DEVICE, { id: 'r4', path: '/v1/messages', headers: headers('s1'), body: body([asked, { role: 'assistant', content: [call] }, result, { role: 'assistant', content: [next] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't2', content: 'v0.7.34' }] }]) }, BRANCHED)
  const sent = (later.body as { messages: { role: string; content: Block[] }[] }).messages
  expect(sent.filter((message) => message.role === 'assistant').map((message) => message.content.map((block) => block.type))).toEqual([['tool_use'], ['tool_use']])
  expect(sent.flatMap((message) => message.content).filter((block) => String(block['text']).startsWith('Branch "fix the login bug" opened at 01:02.'))).toHaveLength(1)
})

test('a branch named by a long first line carries no space at the end of its name', async () => {
  const { branches, filter } = setup()
  setSystemTime(new Date('2026-12-17T01:02:00.000Z'))
  await filter.request(DEVICE, { id: 'r1', path: '/v1/messages', headers: headers('copy'), body: body([said('[cto] Run the shell command date ten times, each as its own separate Bash call, one after another')]) }, { ...BRANCHED, copyOf: 's1' })
  expect(branches.opened('s1')[0]!.line).toStartWith('Branch "[cto] Run the shell command date ten times, each as its own separate Bash call," opened at 01:02.')
})

test('two branches of one session that open while a summary is being written each log their own messages, once', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'totalrecall-branches-'))
  let land = (): void => {}
  const summary = new Promise<{ isAnswered: true; text: string }>((resolve) => (land = () => resolve({ isAnswered: true, text: 'user: a long thing' })))
  const chat = new Chat(folder)
  const compactor = new Compactor(chat, () => summary as never, () => Promise.resolve())
  chat.listen(compactor)
  const branches = new Branches(join(folder, 'branches'), chat)
  const filter = new Filter(chat, compactor, new Sessions(join(folder, 'sessions')), new Senders(async () => { throw new Error('no cmod') }), () => false, branches)
  chat.log('user', 'x'.repeat(600), [])
  const send = (id: string, session: string, messages: unknown[]) => filter.request(DEVICE, { id, path: '/v1/messages', headers: headers(session), body: body(messages) }, { ...BRANCHED, copyOf: 's1' })
  const call = (id: string) => [{ role: 'assistant', content: [{ type: 'tool_use', id, name: 'Bash', input: { command: `echo ${id}` } }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: `out ${id}` }] }]
  const a = [said('work for a')]
  const b = [said('work for b')]
  const waiting = [send('a1', 'a', a), send('b1', 'b', b)]
  await Bun.sleep(1)
  const a2 = [...a, ...call('ta')]
  await send('a2', 'a', a2)
  land()
  await Promise.all(waiting)
  answer(filter, 'a2', { type: 'text', text: 'a is done' })
  answer(filter, 'b1', { type: 'text', text: 'b is done' })
  await Bun.sleep(5)
  const texts = Array.from({ length: chat.total }, (_, id) => chat.message(id).text)
  for (const text of ['work for a', 'out ta', 'a is done', 'work for b', 'b is done']) expect([text, texts.filter((t) => t === text).length]).toEqual([text, 1])
})

const both = (one: string, two: string) => [
  { role: 'assistant', content: [one, two].map((id) => ({ type: 'tool_use', id, name: 'Bash', input: { command: `echo ${id}` } })) },
  { role: 'user', content: [one, two].map((id) => ({ type: 'tool_result', tool_use_id: id, content: `out ${id}` })) },
]
const only = (id: string) => [{ role: 'assistant', content: [{ type: 'tool_use', id, name: 'Bash', input: { command: `echo ${id}` } }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: `out ${id}` }] }]
const replied = (text: string) => ({ role: 'assistant', content: [{ type: 'text', text }] })
const textsOf = (chat: Chat): string[] => Array.from({ length: chat.total }, (_, id) => chat.message(id).text)
const sender = (filter: Filter) => {
  let next = 0
  return async (session: string, messages: unknown[], reply: string, copyOf?: string): Promise<void> => {
    const id = `${session}-${(next += 1)}`
    await filter.request(DEVICE, { id, path: '/v1/messages', headers: headers(session), body: body(messages) }, copyOf === undefined ? {} : { ...BRANCHED, copyOf })
    answer(filter, id, { type: 'text', text: reply })
    await Bun.sleep(1)
  }
}

test('a branch whose rebuilt conversation lost one of two parallel calls logs only what is new', async () => {
  const { chat, filter } = setup()
  const send = sender(filter)
  await send('main', [said('look around'), ...both('t1', 't2')], 'I looked.')
  const before = textsOf(chat).length
  await send('b', [said('look around'), ...only('t1'), replied('I looked.'), said('work for b')], 'b is done', 'main')
  expect(textsOf(chat).slice(before)).toEqual([expect.stringContaining('Branch "work for b"'), 'work for b', 'b is done'])
})

test('two branches that start before their main session’s compaction, with a restart between them, log only their own words', async () => {
  const { folder, chat, filter } = setup()
  const send = sender(filter)
  await send('main', [said('look around'), ...only('t1')], 'I looked.')
  await send('main', [said('go on after the compaction')], 'I went on.')
  const before = chat.total
  const old = [said('look around'), ...only('t1'), replied('I looked.')]
  await send('a', [...old, said('work for a')], 'a is done', 'main')
  const restarted = setup(folder)
  await sender(restarted.filter)('b', [...old, said('work for b')], 'b is done', 'main')
  expect(textsOf(restarted.chat).slice(before)).toEqual([expect.stringContaining('Branch "work for a"'), 'work for a', 'a is done', expect.stringContaining('Branch "work for b"'), 'work for b', 'b is done'])
})

test('a branch whose first request arrives with its source’s settings, and its next with its own, logs only its own words, and lands once', async () => {
  const { chat, filter } = setup()
  const on = filterOn({ get: () => ({ filter }) } as never)
  const send = async (id: string, session: string, messages: unknown[], reply: Block, settings: { session: string; copyOf?: string }): Promise<void> => {
    await on.request({ request: { id, path: '/v1/messages', headers: headers(session), body: body(messages) } }, { device: DEVICE, history: 'everything', branched: true, ...settings })
    answer(filter, id, reply)
    await Bun.sleep(1)
  }
  await send('r1', 'main', [said('look around'), ...only('t1')], { type: 'text', text: 'I looked.' }, { session: 'main' })
  const before = chat.total
  const opening = [said('look around'), ...only('t1'), replied('I looked.'), said('work for b')]
  await send('r2', 'b', opening, { type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'echo t2' } }, { session: 'main' })
  await send('r3', 'b', [...opening, ...only('t2')], { type: 'text', text: 'b is done' }, { session: 'b', copyOf: 'main' })
  expect(textsOf(chat).slice(before)).toEqual([expect.stringContaining('Branch "work for b"'), 'work for b', expect.stringContaining('echo t2'), 'out t2', 'b is done'])
})

test('a branch that 0.12.42 had partly landed loads, and lands only the steps the chat lacks', () => {
  const folder = mkdtempSync(join(tmpdir(), 'totalrecall-branches-'))
  mkdirSync(join(folder, 'branches'))
  const step = (kind: string, text: string) => ({ kind, text, date: '2026-12-27T10:00:00.000Z' })
  const lines = [step('user', 'work for b'), step('tool', 'echo t1'), step('echo', 'out t1'), { landed: 2 }, step('talk', 'b is done')]
  writeFileSync(join(folder, 'branches', 'b.jsonl'), lines.map((line) => `${JSON.stringify(line)}\n`).join(''))
  const { chat, branches } = setup(folder)
  branches.land('b')
  expect(textsOf(chat)).toEqual(['out t1', 'b is done'])
})

test('a turn that 0.12.42 saved partly cut goes on, and Claude reads its steps whole', async () => {
  const { folder, filter } = setup()
  const first = [said('look around'), ...only('t1')]
  await filter.request(DEVICE, { id: 'r1', path: '/v1/messages', headers: headers('s1'), body: body(first) })
  const saved = join(folder, 'sessions', 's1.turn')
  writeFileSync(saved, JSON.stringify({ ...JSON.parse(readFileSync(saved, 'utf8')), cut: 't1', unthought: 't1', base: 100_000 }))
  const answered = await setup(folder).filter.request(DEVICE, { id: 'r2', path: '/v1/messages', headers: headers('s1'), body: body([...first, ...only('t2')]) })
  const sent = JSON.stringify(answered.body)
  expect([sent.includes('out t1'), sent.includes('out t2')]).toEqual([true, true])
})
