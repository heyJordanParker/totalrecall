import { afterEach, expect, setSystemTime, spyOn, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Branches } from '../src/branches.ts'
import { Chat } from '../src/chat.ts'
import { Compactor } from '../src/compactor.ts'
import { Filter, OWN_TOOLS, type Speaker, type Tool } from '../src/filter.ts'
import type { Model } from '../src/folds.ts'
import type { Block } from '../src/pool.ts'
import { Senders } from '../src/senders.ts'
import { Sessions } from '../src/sessions.ts'

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

const BUSY: Model = async () => ({ isAnswered: false, reason: 'api-error', status: 500 })

const start = (folder = mkdtempSync(join(tmpdir(), 'totalrecall-restart-')), model = BUSY) => {
  if (!folders.includes(folder)) folders.push(folder)
  const chat = new Chat(folder)
  const compactor = new Compactor(chat, model, () => Bun.sleep(1))
  chat.listen(compactor)
  const sessions = new Sessions(join(folder, 'sessions'))
  const senders = new Senders(async (args) => { throw new Error(`no cmod in this test: ${args.join(' ')}`) })
  const filter = new Filter(chat, compactor, sessions, senders, () => false, new Branches(join(folder, 'branches'), chat))
  return { folder, chat, compactor, sessions, filter }
}

const TOOLS: Tool[] = ['Bash', 'Skill', OWN_TOOLS.zoom].map((name) => ({ name, input_schema: { type: 'object' } }))
const SYSTEM = [{ type: 'text', text: "You are Claude Code, Anthropic's official CLI for Claude." }]
const MAIN: Speaker = { isBranched: true }
const BRANCH: Speaker = { isBranched: true, copyOf: 'main' }
const said = (...texts: string[]) => ({ role: 'user', content: texts.map((text) => ({ type: 'text', text })) })
const CALL = (id: string): Block => ({ type: 'tool_use', id, name: 'Bash', input: { command: `echo ${id}` } })
const step = (id: string) => [{ role: 'assistant', content: [CALL(id)] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: `out ${id}` }] }]
const answered = (text: string) => ({ role: 'assistant', content: [{ type: 'text', text }] })

type Sent = { system: Block[]; tools: Tool[]; messages: { role: string; content: Block[] }[] }

const ask = async (filter: Filter, id: string, session: string, messages: unknown[], speaker: Speaker = {}): Promise<Sent> => {
  const body = { model: 'claude-opus-5-5', max_tokens: 128_000, stream: true, system: SYSTEM, tools: TOOLS, messages }
  const answer = await filter.request('mac:/work', { id, path: '/v1/messages', headers: { 'x-claude-code-session-id': session, 'anthropic-beta': 'inline-tools-2026-09-15' }, body }, speaker)
  return JSON.parse(JSON.stringify(answer.body, (key, value: unknown) => (key === 'cache_control' ? undefined : value))) as Sent
}
const reply = (filter: Filter, id: string, block: Block): Promise<void> => filter.response({ id, body: { type: 'message', content: [block] }, endOfStream: true })

const expectToGoOn = (after: Sent, before: Sent, id: string): void =>
  expect(after).toEqual({ ...before, messages: [...before.messages, ...step(id)] })

const instructions = (tone: string): string => `<system-reminder>\nThe instructions are below.\n\nContents of /rules/tone.md (the person's instructions for all projects):\n\n${tone}\n</system-reminder>`
const skills = (...names: string[]) => ({ role: 'system', content: [{ type: 'text', text: `The following skills are available for use with the Skill tool:\n\n${names.map((name) => `- ${name}: Does ${name}.`).join('\n')}` }] })

test('a turn that a restart interrupts goes on with the instructions and lists its branches share', async () => {
  const { folder, filter } = start()
  await ask(filter, 'm1', 'main', [said(instructions('Be brief.'), 'plan the work'), skills('commit', 'build')], MAIN)
  const turn = [said(instructions('Be plain.'), 'work for b'), skills('commit', 'review')]
  const before = await ask(filter, 'b1', 'b', turn, BRANCH)
  expect(before.messages[0]!.content[0]!['text']).toBe(instructions('Be brief.'))
  await reply(filter, 'b1', CALL('t1'))
  expectToGoOn(await ask(start(folder).filter, 'b2', 'b', [...turn, ...step('t1')], BRANCH), before, 't1')
})

test('a turn of a session without branches that a restart interrupts goes on with the notes it began with', async () => {
  const { folder, filter } = start()
  const status = (text: string): string => `<system-reminder>\n# gitStatus\n${text}\n</system-reminder>`
  await ask(filter, 'm1', 'main', [said(instructions('Be brief.'), status('On branch main'), 'plan the work')])
  const turn = [said('<chat>\n0+1|user: plan the work\n</chat>'), said(instructions('Be brief.'), status('?? notes.md'), 'build it')]
  const before = await ask(filter, 'm2', 'main', turn)
  expect(before.messages[0]!.content[1]!['text']).toBe(status('On branch main'))
  await reply(filter, 'm2', CALL('t1'))
  expectToGoOn(await ask(start(folder).filter, 'm3', 'main', [...turn, ...step('t1')]), before, 't1')
})

test('a turn that a restart interrupts keeps its line of open branches and the note of one that opened since, though both ended', async () => {
  const { folder, filter } = start()
  await ask(filter, 'a1', 'a', [said('work for a')], BRANCH)
  const turn = [said('plan the work')]
  await ask(filter, 'm1', 'main', turn, MAIN)
  await reply(filter, 'm1', CALL('t1'))
  await ask(filter, 'b1', 'b', [said('work for b')], BRANCH)
  const before = await ask(filter, 'm2', 'main', [...turn, ...step('t1')], MAIN)
  expect(JSON.stringify(before.messages[0])).toContain('- \\"work for a\\": mcp__totalrecall__zoom')
  expect(JSON.stringify(before.messages[2])).toContain('Branch \\"work for b\\" opened at')
  await reply(filter, 'm2', CALL('t2'))
  await reply(filter, 'a1', { type: 'text', text: 'a is done' })
  await reply(filter, 'b1', { type: 'text', text: 'b is done' })
  expectToGoOn(await ask(start(folder).filter, 'm3', 'main', [...turn, ...step('t1'), ...step('t2')], MAIN), before, 't2')
})

test('a turn that a restart interrupts keeps showing a message as it did, though its summary came since', async () => {
  const { folder, chat, filter } = start()
  chat.log('user', 'x'.repeat(600), [])
  const turn = [said('plan the work')]
  const before = await ask(filter, 'm1', 'main', turn)
  expect(JSON.stringify(before.messages[0])).toContain('not summarized yet')
  await reply(filter, 'm1', CALL('t1'))
  const again = start(folder, async () => ({ isAnswered: true, text: 'user: a long thing' }))
  while (!again.compactor.isSummarized(0, 1)) await Bun.sleep(1)
  expectToGoOn(await ask(again.filter, 'm2', 'main', [...turn, ...step('t1')]), before, 't1')
})

test('the first turn after a restart that misses the cache is logged with the part that changed and the time since the last', async () => {
  const { folder, filter } = start()
  setSystemTime(new Date('2026-01-01T10:00:00.000Z'))
  await ask(filter, 'm1', 'main', [said(instructions('Be brief.'), 'plan the work')])
  setSystemTime(new Date('2026-01-01T11:10:00.000Z'))
  const { filter: restarted } = start(folder)
  await ask(restarted, 'm2', 'main', [said(instructions('Be plain.'), 'plan the work'), answered('Planned.'), said('build it')])
  const logged = spyOn(console, 'error').mockImplementation(() => undefined)
  try {
    await restarted.response({ id: 'm2', body: { type: 'message', content: [{ type: 'text', text: 'Planned.' }], usage: { input_tokens: 10, cache_creation_input_tokens: 990, cache_read_input_tokens: 0 } }, endOfStream: true })
    expect(logged.mock.calls.flat().filter((line) => String(line).includes('from the cache'))).toEqual([expect.stringMatching(/^totalrecall: a turn of main read 0 of 1000 tokens from the cache, 70 min after the last: start block 1 changed: Contents of \/rules\/tone\.md .*: Be plain\.$/)])
  } finally {
    logged.mockRestore()
    setSystemTime()
  }
})

test('a first step sent again after a restart gets the same request', async () => {
  const { folder, filter } = start()
  const before = await ask(filter, 'm1', 'main', [said('plan the work')])
  expect(await ask(start(folder).filter, 'm1', 'main', [said('plan the work')])).toEqual(before)
})

test('the late reply of the turn before leaves the running turn saved, and the reply that ends a turn removes it', async () => {
  const { folder, filter, sessions } = start()
  const first = [said('plan the work')]
  await ask(filter, 'm1', 'main', first)
  const turn = [...first, answered('Planned.'), said('build it')]
  const before = await ask(filter, 'm2', 'main', turn)
  await reply(filter, 'm1', { type: 'text', text: 'Planned.' })
  const again = start(folder)
  expectToGoOn(await ask(again.filter, 'm3', 'main', [...turn, ...step('t1')]), before, 't1')
  await reply(again.filter, 'm3', { type: 'text', text: 'Built.' })
  expect(sessions.turn('main', 'mac:/work')).toBeUndefined()
})

test('a turn whose first step the program missed never reads the view of the turn before', async () => {
  const { folder, filter } = start()
  const first = [said('plan the work')]
  await ask(filter, 'm1', 'main', first)
  await reply(filter, 'm1', CALL('t1'))
  const sent = await ask(start(folder).filter, 'm3', 'main', [...first, ...step('t1'), said('build it'), ...step('t2')])
  expect(JSON.stringify(sent.messages[0])).toContain('user: plan the work')
})
