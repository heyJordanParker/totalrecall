import { expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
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

type Message = { role: string; content: Block[] }
type Sent = { tools: Tool[]; messages: Message[] }

const ANSWERS: Model = async () => ({ isAnswered: true, text: 'echo: a summary' })
const NEVER: Model = () => new Promise(() => {})
const COPY: Speaker = { isBranched: true, copyOf: 'main' }
const EARLIER = '<system-reminder>\nThis turn\'s earlier steps are in the chat above. mcp__totalrecall__zoom(id, 1) reads each one whole.\n</system-reminder>'

const start = (folder = mkdtempSync(join(tmpdir(), 'totalrecall-long-')), model = ANSWERS) => {
  const chat = new Chat(folder)
  const compactor = new Compactor(chat, model, () => Bun.sleep(1))
  chat.listen(compactor)
  const branches = new Branches(join(folder, 'branches'), chat)
  const filter = new Filter(chat, compactor, new Sessions(join(folder, 'sessions')), new Senders(async () => ({})), () => false, branches)
  const texts = (): string[] => Array.from({ length: chat.total }, (_, id) => chat.message(id).text)
  const summarized = async (): Promise<void> => {
    while (!compactor.isSummarized(0, chat.total)) await Bun.sleep(1)
  }
  return { folder, chat, branches, filter, texts, summarized }
}

const TOOLS: Tool[] = [
  { name: 'Bash', input_schema: { type: 'object' } },
  { name: OWN_TOOLS.zoom, input_schema: { type: 'object' } },
  { name: 'Monitor', input_schema: { type: 'object' }, defer_loading: true },
]
const text = (said: string): Block => ({ type: 'text', text: said })
const user = (...said: string[]): Message => ({ role: 'user', content: said.map(text) })
const thought = (id: string): Block => ({ type: 'thinking', thinking: `thought ${id}`, signature: `signed ${id}` })
const call = (id: string): Block => ({ type: 'tool_use', id, name: 'Bash', input: { command: `echo ${id}` } })
const step = (id: string, output: unknown = `out ${id}`): Message[] => [
  { role: 'assistant', content: [thought(id), call(id)] },
  { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: output }] },
]
const big = (id: string, characters = 50_000): Message[] => step(id, `${id} `.repeat(characters / (id.length + 1)))
const withoutThought = ([asked, answered]: Message[]): Message[] => [{ ...asked!, content: asked!.content.slice(1) }, answered!]

const ask = async (filter: Filter, id: string, messages: unknown[], session = 'main', speaker: Speaker = {}): Promise<Sent> => {
  const body = { model: 'claude-opus-5-6', max_tokens: 64_000, stream: true, system: [text("You are Claude Code, Anthropic's official CLI for Claude.")], tools: TOOLS, messages }
  const { body: sent } = await filter.request('mac:/work', { id, path: '/v1/messages', headers: { 'x-claude-code-session-id': session, 'anthropic-beta': 'inline-tools-2026-09-15' }, body }, speaker)
  return JSON.parse(JSON.stringify(sent, (key, value: unknown) => (key === 'cache_control' ? undefined : value))) as Sent
}
const answer = (filter: Filter, id: string, block: Block, held: number): Promise<void> =>
  filter.response({ id, body: { type: 'message', content: [block], usage: { input_tokens: 10, cache_read_input_tokens: held - 10 } }, endOfStream: true })
const opening = ({ messages }: Sent): string[] => messages[0]!.content.map((block) => String(block['text']))
const viewIn = (sent: Sent): string => opening(sent).filter((said, index, all) => index <= all.findIndex((each) => each.endsWith('</chat>'))).join('')

const run = async (model = ANSWERS) => {
  const set = start(undefined, model)
  const asked = [user('Find the leak.')]
  await ask(set.filter, 'r1', asked)
  await answer(set.filter, 'r1', call('t1'), 135_000)
  return { ...set, asked }
}

test('a turn that grew by 130,000 tokens goes on from the newest view, with its prompt, its newest steps, the last tool’s answer, and a loaded Skill whole', async () => {
  const { filter, summarized, asked } = await run()
  const skill = 'Base directory for this skill: /skills/debug\n\n# Debug'
  const again = '(Re-invocation of /build: the arguments below are new.)\nBase directory for this skill: /skills/build\n\n# Build'
  const old = [...asked, ...step('t1', 'the first answer'), user(skill), user(again), ...big('t2')]
  const before = await ask(filter, 'r2', old)
  expect(before.messages).toHaveLength(5)
  await summarized()
  await answer(filter, 'r2', call('t3'), 264_999)
  expect((await ask(filter, 'r3', [...old, ...step('t3')])).messages).toHaveLength(7)
  await answer(filter, 'r3', call('t4'), 265_000)
  await summarized()
  const sent = await ask(filter, 'r4', [...old, ...step('t3'), ...big('t4')])
  expect(viewIn(sent)).toContain('0+1|user: Find the leak.\n')
  expect(viewIn(sent)).toContain('|echo: the first answer\n')
  expect(opening(sent).slice(-4)).toEqual(['Find the leak.', skill, again, EARLIER])
  expect(sent.messages.slice(1)).toEqual([...withoutThought(step('t3')), ...withoutThought(big('t4'))])
})

test('the steps after an opening keep their thinking, and each request goes on from the one before', async () => {
  const { filter, summarized, asked } = await run()
  const old = [...asked, ...big('t1'), ...big('t2')]
  await ask(filter, 'r2', [...asked, ...big('t1')])
  await answer(filter, 'r2', call('t2'), 300_000)
  await summarized()
  const opened = await ask(filter, 'r3', old)
  expect(opened.messages).toHaveLength(3)
  await answer(filter, 'r3', call('t3'), 150_000)
  const next = await ask(filter, 'r4', [...old, ...step('t3')])
  expect(next).toEqual({ ...opened, messages: [...opened.messages, ...step('t3')] })
})

test('a turn grows until the steps that go have their summaries, and the steps it took meanwhile stay whole', async () => {
  let summarize = (): void => {}
  const waits = new Promise<void>((resolve) => (summarize = resolve))
  const { filter, summarized, asked } = await run(async (fold) => waits.then(() => ANSWERS(fold)))
  const old = [...asked, ...big('t1'), ...big('t2')]
  await ask(filter, 'r2', [...asked, ...big('t1')])
  await answer(filter, 'r2', call('t2'), 300_000)
  expect((await ask(filter, 'r3', old)).messages).toHaveLength(5)
  await answer(filter, 'r3', call('t3'), 310_000)
  summarize()
  await summarized()
  const sent = await ask(filter, 'r4', [...old, ...big('t3')])
  expect(sent.messages.slice(1)).toEqual([...withoutThought(big('t2')), ...withoutThought(big('t3'))])
})

test('a last answer larger than the size goes out whole once, and the next step drops it', async () => {
  const { filter, summarized, asked } = await run()
  const old = [...asked, ...step('t1'), ...big('t2')]
  await ask(filter, 'r2', [...asked, ...step('t1')])
  await answer(filter, 'r2', call('t2'), 270_000)
  const huge = big('t3', 900_000)
  await ask(filter, 'r3', old)
  await answer(filter, 'r3', call('t3'), 270_000)
  await summarized()
  const whole = await ask(filter, 'r4', [...old, ...huge])
  expect(whole.messages.slice(1)).toEqual(withoutThought(huge))
  await answer(filter, 'r4', call('t4'), 380_000)
  await summarized()
  const next = await ask(filter, 'r5', [...old, ...huge, ...step('t4')])
  expect(next.messages.slice(1)).toEqual(withoutThought(step('t4')))
})

test('a picture counts as 16,000 characters, so a turn of screenshots keeps its newest four', async () => {
  const { filter, summarized, asked } = await run()
  const shots = Array.from({ length: 8 }, (_, k) => step(`s${k}`, [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'x'.repeat(300_000) } }]))
  await ask(filter, 'r3', [...asked, ...step('t1'), ...shots.slice(0, 7).flat()])
  await answer(filter, 'r3', call('s7'), 310_000)
  await summarized()
  const sent = await ask(filter, 'r4', [...asked, ...step('t1'), ...shots.flat()])
  expect(sent.messages.slice(1)).toEqual(shots.slice(-4).flatMap(withoutThought))
})

test('a tool, a rules file, and an effort that came before the cut still stand in the request', async () => {
  const { filter, summarized } = await run()
  const rules = (tone: string): string => `<system-reminder>\nThe instructions are below.\n\nContents of /rules/tone.md (the person's instructions for all projects):\n\n${tone}\n</system-reminder>`
  const asked = [user(rules('Be brief.'), 'Plan.'), { role: 'assistant', content: [text('Planned.')] }, user('Watch the log.')]
  const loaded = [
    { role: 'assistant', content: [{ type: 'tool_use', id: 'load', name: 'ToolSearch', input: { query: 'monitor' } }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'load', content: [{ type: 'tool_reference', tool_name: 'Monitor' }] }] },
    { role: 'system', content: [text(rules('Be plain.'))], output_config: { effort: 'low' } },
  ]
  await ask(filter, 's1', asked, 'other')
  await answer(filter, 's1', loaded[0]!.content[0] as Block, 135_000)
  await ask(filter, 's2', [...asked, ...loaded], 'other')
  await answer(filter, 's2', call('t1'), 300_000)
  await summarized()
  const sent = await ask(filter, 's3', [...asked, ...loaded, ...big('t1', 90_000)], 'other')
  expect(sent.messages.slice(2)).toEqual(withoutThought(big('t1', 90_000)))
  expect(sent.messages[1]).toEqual({ role: 'system', output_config: { effort: 'low' }, content: [{ type: 'tool_addition', tool: { type: 'tool_definition', definition: { name: 'Monitor', input_schema: { type: 'object' } } } }] } as never)
  expect(opening(sent)).toContainEqual(expect.stringContaining('Be plain.'))
})

test('the prompt keeps its mail and the person’s words, and a rules file it came with never stands after the newer one', async () => {
  const { filter, summarized } = await run()
  const rules = (tone: string): Block => text(`<system-reminder>\nThe instructions are below.\n\nContents of /rules/tone.md (the person's instructions for all projects):\n\n${tone}\n</system-reminder>`)
  const note = (at: string): string => `<cmod_mod>\nAs of ${at}, this session runs on mac.\n</cmod_mod>`
  const mail = '<cmod-message id="7" from="s9" agent="reviewer">\nShip it.\n</cmod-message>'
  const asked = [{ role: 'user', content: [rules('Be brief.'), text('Plan.')] }, { role: 'assistant', content: [text('Planned.')] }, { role: 'user', content: [rules('Be slow.'), text(`<system-reminder>\n${note('10:00')}\n${mail}\n</system-reminder>`), text('Go on.')] }]
  const old = [...asked, ...big('t1'), { role: 'system', content: [rules('Be plain.'), text(note('11:00'))] }]
  await ask(filter, 'o1', asked, 'other')
  await answer(filter, 'o1', call('t1'), 135_000)
  await ask(filter, 'o2', old, 'other')
  await answer(filter, 'o2', call('t2'), 300_000)
  await summarized()
  const said = opening(await ask(filter, 'o3', [...old, ...big('t2')], 'other'))
  expect(said.slice(-3)).toEqual([`<system-reminder>\n${mail}\n</system-reminder>`, 'Go on.', EARLIER])
  expect(said.join('')).toContain('Be plain.')
  expect(said.join('')).not.toContain('Be slow.')
  expect(said.join('').match(/As of 1\d:00/g)).toEqual(['As of 10:00', 'As of 11:00'])
})

test('a restart before an opening and after it sends the same request', async () => {
  const { folder, filter, summarized, asked } = await run()
  const old = [...asked, ...big('t1'), ...big('t2')]
  await ask(filter, 'r2', [...asked, ...big('t1')])
  await answer(filter, 'r2', call('t2'), 300_000)
  await summarized()
  const restarted = start(folder).filter
  const opened = await ask(restarted, 'r3', old)
  expect(opened).toEqual(await ask(filter, 'r3', old))
  expect(opened.messages).toHaveLength(3)
  await answer(restarted, 'r3', call('t3'), 150_000)
  const next = await ask(start(folder).filter, 'r4', [...old, ...step('t3')])
  expect(next).toEqual({ ...opened, messages: [...opened.messages, ...step('t3')] })
})

test('a turn whose first kept step is gone from the conversation starts at its prompt', async () => {
  const { filter, summarized, asked } = await run()
  const old = [...asked, ...big('t1'), ...big('t2')]
  await ask(filter, 'r2', [...asked, ...big('t1')])
  await answer(filter, 'r2', call('t2'), 300_000)
  await summarized()
  await ask(filter, 'r3', old)
  const sent = await ask(filter, 'r4', [...asked, ...step('t9')])
  expect(sent.messages.slice(1)).toEqual(withoutThought(step('t9')))
  expect(opening(sent).at(-1)).toBe('Find the leak.')
})

test('a turn the program first sees in the middle opens at its newest steps at once', async () => {
  const { filter } = start(undefined, NEVER)
  const sent = await ask(filter, 'r1', [user('Find the leak.'), ...big('t1'), ...big('t2'), ...step('t3')])
  expect(opening(sent).slice(-2)).toEqual(['Find the leak.', EARLIER])
  expect(sent.messages.slice(1)).toEqual([...withoutThought(big('t2')), ...withoutThought(step('t3'))])
})

test('a branch whose turn is opened again lands the steps that go, stays open, and lands the rest at its end, each step once', async () => {
  const { folder, branches, filter, texts, summarized } = start()
  const asked = [user('Fix the login.')]
  const old = [...asked, ...step('b1'), ...big('b2'), ...big('b3')]
  await ask(filter, 'b1', asked, 'b', COPY)
  await answer(filter, 'b1', call('b1'), 135_000)
  await ask(filter, 'b2', [...asked, ...step('b1'), ...big('b2')], 'b', COPY)
  await answer(filter, 'b2', call('b3'), 300_000)
  await ask(filter, 'b3', old, 'b', COPY)
  await answer(filter, 'b3', call('b4'), 310_000)
  await summarized()
  const sent = await ask(filter, 'b4', [...old, ...step('b4')], 'b', COPY)
  expect(viewIn(sent)).toContain('user: Fix the login.')
  expect(sent.messages.slice(1)).toEqual([...withoutThought(big('b3')), ...withoutThought(step('b4'))])
  expect(texts()).toEqual([expect.stringMatching(/^Branch "Fix the login\." ran beside the main session/), 'Fix the login.', expect.stringContaining('echo b1'), 'out b1', expect.stringContaining('echo b2'), expect.stringContaining('b2 b2')])
  expect(branches.shown()).toContain('"Fix the login."')
  const whole = branches.read('Fix the login.')
  expect(whole).toContain('out b1')
  expect(whole).toContain('out b4')
  const again = start(folder)
  await ask(again.filter, 'b5', [...old, ...step('b4')], 'b', COPY)
  await answer(again.filter, 'b5', text('Fixed.'), 160_000)
  expect(again.branches.shown()).toBe('')
  const landed = again.texts()
  for (const part of ['user: Fix', 'echo b1', 'out b1', 'echo b2', 'echo b3', 'echo b4', 'out b4', 'Fixed.']) {
    const said = part.replace('user: Fix', 'Fix the login.')
    expect([part, landed.filter((each) => each.includes(said) && !each.startsWith('Branch')).length]).toEqual([part, 1])
  }
})
