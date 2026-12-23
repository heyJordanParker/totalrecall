import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { Chat } from '../src/chat.ts'
import { importOptions, Imports, picked, runImport, sources, summaries, type Cmod, type Listed, type Message } from '../src/import.ts'
import { Sessions } from '../src/sessions.ts'

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

const temporary = (): string => {
  const folder = mkdtempSync(join(tmpdir(), 'totalrecall-import-'))
  folders.push(folder)
  return folder
}

const jsonl = (records: unknown[]): string => records.map((record) => JSON.stringify(record)).join('\n') + '\n'
const ALL = { since: '', tools: true }
const SAYS = { since: '', tools: false }
const device = { id: 'd1', name: 'mac' }

const cmodOf = (sessions: Listed[], messages: Record<string, Message[]>): Cmod => ({
  device: () => device,
  sessions: () => sessions,
  messages: (session) => messages[session] ?? [],
})

const none = cmodOf([], {})

const at = (second: number): string => `2026-06-01T10:00:0${second}.000Z`

const claudeSession = cmodOf(
  [
    { id: 's1', harness: 'claude-code', project: '/work', lastAt: at(5), device },
    { id: 'elsewhere', harness: 'claude-code', project: '/work', lastAt: at(5), device: { id: 'd2', name: 'server' } },
  ],
  {
    s1: [
      { type: 'instructionFile', at: at(0), text: 'CLAUDE.md' },
      { type: 'note', at: at(0), text: 'a mod note' },
      { type: 'prompt', at: at(1), text: 'fix the build' },
      { type: 'reply', at: at(2), text: 'Running make.' },
      { type: 'toolCall', at: at(3), callId: 't1', name: 'Bash', input: { command: 'make' }, cwd: '/work/app' },
      { type: 'toolResult', at: at(4), callId: 't1', name: 'Bash', input: { command: 'make' }, output: 'ok' },
      { type: 'reply', at: at(5), task: 'a1', text: 'a subagent' },
    ],
  },
)

test('a Claude Code session on this computer imports the person’s words, Claude’s as ai, and its tool calls with their device, behind a note', () => {
  const found = sources([], claudeSession, '/nowhere', {})
  expect(found.map((source) => source.key)).toEqual(['claude-code:s1'])
  expect(picked(found[0]!, ALL, undefined)).toEqual([
    { kind: 'note', text: `Claude Code session in /work on mac, from ${new Date(at(1)).toLocaleString('sv-SE').slice(0, 16)} (imported)`, date: at(1) },
    { kind: 'user', text: 'fix the build', date: at(1) },
    { kind: 'claude', text: 'Running make.', date: at(2) },
    { kind: 'tool', text: 'Bash {"command":"make","device":"mac:/work/app"}', date: at(3) },
    { kind: 'echo', text: 'ok', date: at(4) },
  ])
  expect(picked(found[0]!, SAYS, undefined).map((entry) => entry.kind)).toEqual(['note', 'user', 'claude'])
  expect(picked(found[0]!, SAYS, at(1)).map((entry) => entry.kind)).toEqual(['note', 'claude'])
  expect(picked(found[0]!, { since: '2026-07-01', tools: false }, undefined)).toEqual([])
})

test('a session of another harness keeps the name cmod gives that harness, in its key, its note, and the list', async () => {
  const cmod = cmodOf([{ id: 'o1', harness: 'opencode', project: '/work', lastAt: at(2), device }], { o1: [{ type: 'prompt', at: at(1), text: 'fix the build' }] })
  const [source] = sources([], cmod, '/nowhere', {})
  expect(source!.key).toBe('opencode:o1')
  expect(picked(source!, ALL, undefined)[0]!.text).toStartWith('opencode session in /work on mac, from ')
  expect((await imported(cmod, [])).lines).toContain('opencode: 1 sessions, 1 new messages')
})

test('a Claude Code session with nothing past its last import is never read again', () => {
  let reads = 0
  const counting: Cmod = { ...claudeSession, messages: (session) => ((reads += 1), claudeSession.messages(session)) }
  const [source] = sources([], counting, '/nowhere', {})
  expect(picked(source!, ALL, at(5))).toEqual([])
  expect(picked(source!, { since: '2026-07-01', tools: true }, undefined)).toEqual([])
  expect(reads).toBe(0)
})

test('an imported subagent’s report is its work, with no pointer to a chat the import never brought', () => {
  const when = '2026-06-03T10:00:00.000Z'
  const [source] = sources(
    [],
    cmodOf([{ id: 's2', harness: 'claude-code', project: '/work', lastAt: when, device }], {
      s2: [
        { type: 'prompt', at: when, text: 'check the ads' },
        { type: 'toolCall', at: when, callId: 't1', name: 'Agent', input: { description: 'Check the ads' } },
        { type: 'toolResult', at: when, callId: 't1', name: 'Agent', input: { description: 'Check the ads' }, output: 'All ads are live.\nagentId: a1b2c3' },
      ],
    }),
    '/nowhere',
    {},
  )
  expect(picked(source!, SAYS, undefined).at(-1)).toEqual({ kind: 'work', text: '[Check the ads] All ads are live.\nagentId: a1b2c3', date: when })
})

test('a background subagent’s later report is named by its Agent call', () => {
  const when = '2026-06-03T10:00:00.000Z'
  const [source] = sources(
    [],
    cmodOf([{ id: 's3', harness: 'claude-code', project: '/work', lastAt: when, device }], {
      s3: [
        { type: 'prompt', at: when, text: 'check the ads' },
        { type: 'toolCall', at: when, callId: 't1', name: 'Agent', input: { description: 'Check the ads' } },
        { type: 'toolResult', at: when, callId: 't1', name: 'Agent', input: { description: 'Check the ads' }, output: 'Async agent launched successfully.\nagentId: a1b2c3' },
        { type: 'note', at: when, from: { type: 'task', id: 'a1b2c3' }, text: 'Agent "Check the ads" completed', result: 'All ads are live.' },
        { type: 'note', at: when, from: { type: 'task', id: 'b9' }, text: 'Background command "make" completed (exit code 0)' },
      ],
    }),
    '/nowhere',
    {},
  )
  expect(picked(source!, ALL, undefined).slice(-2)).toEqual([
    { kind: 'work', text: '[Check the ads] All ads are live.', date: when },
    { kind: 'echo', text: 'Background command "make" completed (exit code 0)', date: when },
  ])
})

test('a tool result keeps the tools a search loaded and the images Claude read', () => {
  const when = '2026-06-03T10:00:00.000Z'
  const [source] = sources(
    [],
    cmodOf([{ id: 's4', harness: 'claude-code', project: '/work', lastAt: when, device }], {
      s4: [
        { type: 'prompt', at: when, text: 'look' },
        { type: 'toolResult', at: when, callId: 't1', name: 'ToolSearch', output: '', loadedTools: ['mcp__dent__schema'] },
        { type: 'toolResult', at: when, callId: 't2', name: 'Read', output: '', images: [{ mediaType: 'image/png', data: 'iVBORw0' }] },
      ],
    }),
    '/nowhere',
    {},
  )
  expect(picked(source!, ALL, undefined).slice(-2).map((entry) => entry.text)).toEqual(['[loaded mcp__dent__schema]', '[image]\n[image]'])
})

test('a Skill the person typed imports as their words, and a command Claude Code ran itself is left out', () => {
  const when = '2026-06-03T10:00:00.000Z'
  const [source] = sources(
    [],
    cmodOf([{ id: 's5', harness: 'claude-code', project: '/work', lastAt: when, device }], {
      s5: [
        { type: 'command', at: when, name: '/reload-plugins', args: '' },
        { type: 'command', at: when, name: '/prompt-audit', args: 'agents/ponytail.md' },
        { type: 'skill', at: when, name: 'prompt-audit', text: 'Base directory for this skill' },
        { type: 'reply', at: when, text: 'Audited.' },
      ],
    }),
    '/nowhere',
    {},
  )
  expect(picked(source!, SAYS, undefined).slice(1).map((entry) => entry.text)).toEqual(['/prompt-audit agents/ponytail.md', 'Audited.'])
})

test('a Codex session imports its messages and calls, and an agent’s own rollout imports nothing', () => {
  const home = temporary()
  const folder = join(home, '.codex', 'sessions', '2026', '06')
  mkdirSync(folder, { recursive: true })
  const at = '2026-06-02T09:00:00.000Z'
  writeFileSync(
    join(folder, 'rollout-1.jsonl'),
    jsonl([
      { type: 'session_meta', timestamp: at, payload: { cwd: '/app' } },
      { type: 'response_item', timestamp: at, payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>x</environment_context>' }, { type: 'input_text', text: 'add a test' }] } },
      { type: 'response_item', timestamp: at, payload: { type: 'function_call', name: 'shell', arguments: '{"command":["ls"]}' } },
      { type: 'response_item', timestamp: at, payload: { type: 'function_call_output', output: 'a.ts' } },
      { type: 'response_item', timestamp: at, payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Added it.' }] } },
    ]),
  )
  writeFileSync(join(folder, 'rollout-2.jsonl'), jsonl([{ type: 'session_meta', timestamp: at, payload: { cwd: '/app', source: { subagent: 'review' } } }, { type: 'response_item', timestamp: at, payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'review' }] } }]))
  const found = sources([], none, home, {})
  const [main, agent] = [found.find((source) => source.key === 'codex:rollout-1')!, found.find((source) => source.key === 'codex:rollout-2')!]
  expect(picked(main, ALL, undefined).slice(1)).toEqual([
    { kind: 'user', text: 'add a test', date: at },
    { kind: 'tool', text: 'shell {"command":["ls"],"device":"mac:/app"}', date: at },
    { kind: 'echo', text: 'a.ts', date: at },
    { kind: 'claude', text: 'Added it.', date: at },
  ])
  expect(picked(main, ALL, undefined)[0]!.text).toStartWith('Codex session in /app on mac, from ')
  expect(picked(agent, ALL, undefined)).toEqual([])
})

const zip = (name: string, content: string): Buffer => {
  const data = deflateRawSync(Buffer.from(content))
  const file = Buffer.from(name)
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(8, 8)
  local.writeUInt32LE(data.length, 18)
  local.writeUInt32LE(content.length, 22)
  local.writeUInt16LE(file.length, 26)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(8, 10)
  central.writeUInt32LE(data.length, 20)
  central.writeUInt32LE(content.length, 24)
  central.writeUInt16LE(file.length, 28)
  central.writeUInt32LE(0, 42)
  const directory = Buffer.concat([central, file])
  const tail = Buffer.alloc(22)
  tail.writeUInt32LE(0x06054b50, 0)
  tail.writeUInt16LE(1, 8)
  tail.writeUInt16LE(1, 10)
  tail.writeUInt32LE(directory.length, 12)
  tail.writeUInt32LE(30 + file.length + data.length, 16)
  return Buffer.concat([local, file, data, directory, tail])
}

test('a ChatGPT export in its zip imports the thread shown, never a hidden message or an old branch', () => {
  const folder = temporary()
  const chat = {
    id: 'c1',
    title: 'Trip',
    create_time: 1_780_000_000,
    current_node: 'n3',
    mapping: {
      n1: { parent: null, message: { author: { role: 'user' }, create_time: 1_780_000_001, content: { content_type: 'text', parts: ['plan a trip'] } } },
      old: { parent: 'n1', message: { author: { role: 'assistant' }, recipient: 'all', content: { content_type: 'text', parts: ['an old answer'] } } },
      n2: { parent: 'n1', message: { author: { role: 'assistant' }, recipient: 'all', metadata: { is_visually_hidden_from_conversation: true }, content: { content_type: 'text', parts: ['hidden'] } } },
      n3: { parent: 'n2', message: { author: { role: 'assistant' }, recipient: 'all', create_time: 1_780_000_002, content: { content_type: 'text', parts: ['Go to Lisbon.'] } } },
    },
  }
  const path = join(folder, 'export.zip')
  writeFileSync(path, zip('conversations.json', JSON.stringify([chat])))
  const [source] = sources([path], none, join(folder, 'nowhere'), {})
  expect(source!.key).toBe('chatgpt:c1')
  expect(picked(source!, SAYS, undefined).map((entry) => [entry.kind, entry.text])).toEqual([
    ['note', expect.stringMatching(/^ChatGPT chat "Trip", from /)],
    ['user', 'plan a trip'],
    ['claude', 'Go to Lisbon.'],
  ])
})

test('an import adds only what is new, never a session total recall logged, and its note opens what it adds', () => {
  const folder = temporary()
  const chat = new Chat(join(folder, 'chat'))
  const sessions = new Sessions(join(folder, 'chat', 'sessions'))
  sessions.keep('live', ['user:1'], 0)
  const imports = new Imports(chat, sessions, join(folder, 'chat', 'imported.json'))
  const note = { kind: 'note' as const, text: 'Claude Code session in /work on mac, from 2026-06-01 10:00 (imported)', date: '2026-06-01T10:00:00.000Z' }
  const first = { kind: 'user' as const, text: 'first', date: '2026-06-01T10:00:01.000Z' }
  const second = { kind: 'user' as const, text: 'second', date: '2026-06-01T10:00:02.000Z' }
  expect(imports.add([{ key: 'claude-code:old', entries: [note, first] }, { key: 'claude-code:live', entries: [note, first] }])).toBe(2)
  expect(imports.add([{ key: 'claude-code:old', entries: [note, first] }])).toBe(0)
  expect(imports.add([{ key: 'claude-code:old', entries: [note, first, second] }])).toBe(2)
  expect([0, 1, 2, 3].map((id) => chat.message(id).text)).toEqual([note.text, 'first', note.text, 'second'])
  const again = new Imports(chat, sessions, join(folder, 'chat', 'imported.json'))
  expect(again.add([{ key: 'opencode:live', entries: [note, first] }])).toBe(0)
  expect(['old', 'live'].map((session) => again.has(session))).toEqual([true, false])
  expect(again.state()).toEqual({ done: { 'claude-code:old': '2026-06-01T10:00:02.000Z' }, logged: ['live'], total: 4, waiting: 0 })
})

test('the estimate counts a summary for each node whose source is over 512 bytes', () => {
  expect(summaries(0, [100, 100])).toBe(0)
  expect(summaries(0, [600, 100])).toBe(2)
  expect(summaries(1, [600])).toBe(2)
})

const leaving = (gone: Record<string, number>): { cmod: Cmod; reads: string[] } => {
  const reads: string[] = []
  const listed = ['first', 'gone', 'last'].map((id) => ({ id, harness: 'claude-code', title: `The ${id} chat`, project: '/work', lastAt: at(5), device }))
  return {
    reads,
    cmod: {
      device: () => device,
      sessions: () => listed,
      messages: (session) => {
        reads.push(session)
        if (reads.filter((read) => read === session).length >= (gone[session] ?? Infinity)) throw new Error(`cmod sessions: no session ${session} on any of your devices.`)
        return [{ type: 'prompt', text: `words of ${session}`, at: at(1) } as Message]
      },
    },
  }
}

const imported = async (
  cmod: Cmod,
  args: readonly string[],
  { answer, post }: { answer?: string; post?: (path: string) => Promise<unknown> } = {},
): Promise<{ lines: string[]; keys: string[]; asked: string[] }> => {
  const lines: string[] = []
  const keys: string[] = []
  const asked: string[] = []
  const chat = async (path: string, body: object): Promise<unknown> => {
    if (path === '/imported') return { done: {}, logged: [], total: 0, waiting: 0 }
    if (post !== undefined) return post(path)
    const { sessions } = body as { sessions: { key: string }[] }
    keys.push(...sessions.map(({ key }) => key))
    return { messages: sessions.length }
  }
  const ask = answer === undefined ? undefined : async (question: string): Promise<string> => {
    asked.push(question)
    return answer
  }
  await runImport(importOptions(args), chat, (line) => lines.push(line), 4, ask, () => sources([], cmod, '/nowhere', {}))
  return { lines, keys, asked }
}

const LEFT_OUT = 'Left out The gone chat: cmod sessions: no session gone on any of your devices.'

test('a session that cannot be read is named and left out, and the others are counted', async () => {
  const { lines } = await imported(leaving({ gone: 1 }).cmod, [])
  expect(lines).toContain(LEFT_OUT)
  expect(lines).toContain('Claude Code: 2 sessions, 2 new messages')
})

test('a session deleted after it was counted is named and left out, and the others are imported', async () => {
  const { lines, keys } = await imported(leaving({ gone: 2 }).cmod, ['--yes'])
  expect(keys).toEqual(['claude-code:first', 'claude-code:last'])
  expect(lines.filter((line) => line === LEFT_OUT)).toHaveLength(1)
})

test('a chat that does not take the import ends it', async () => {
  const refused = imported(leaving({}).cmod, ['--yes'], { post: async () => Promise.reject(new Error('The chat on server does not answer.')) })
  await expect(refused).rejects.toThrow('The chat on server does not answer.')
})

const EVERY = ['claude-code:first', 'claude-code:gone', 'claude-code:last']

test.each(['', 'y', 'Y', 'yes'])('the answer "%s" imports what was listed', async (answer) => {
  const { keys, asked } = await imported(leaving({}).cmod, [], { answer })
  expect(asked).toEqual(['Do you want to import them? [Y/n] '])
  expect(keys).toEqual(EVERY)
})

test.each(['n', 'no', 'what'])('the answer "%s" imports nothing', async (answer) => {
  const { lines, keys } = await imported(leaving({}).cmod, [], { answer })
  expect(keys).toEqual([])
  expect(lines.at(-1)).toBe('Nothing imported.')
})

test('--yes imports with no question', async () => {
  const { keys, asked } = await imported(leaving({}).cmod, ['--yes'], { answer: 'n' })
  expect(asked).toEqual([])
  expect(keys).toEqual(EVERY)
})

test('with nobody to answer, an import lists what it found and names --yes', async () => {
  const { lines, keys } = await imported(leaving({}).cmod, [])
  expect(keys).toEqual([])
  expect(lines).toContain('Claude Code: 3 sessions, 3 new messages')
  expect(lines.at(-1)).toBe('Nothing imported yet. Add --yes to import them.')
})

test('the flags and the export files are read in any order', () => {
  const file = join(temporary(), 'export.zip')
  writeFileSync(file, '')
  expect(importOptions([file, '--tools', '--since', '2026-06-01', '--yes'])).toEqual({ since: '2026-06-01', tools: true, isYes: true, exports: [file] })
  expect(importOptions([])).toEqual({ since: '', tools: false, isYes: false, exports: [] })
})

test.each([
  [['go'], 'There is no file named go.'],
  [['--since', 'June'], '--since takes a day, such as 2026-06-01.'],
  [['--everything'], "Unknown option '--everything'"],
])('%j is refused with the usage', (args, reason) => {
  expect(() => importOptions(args)).toThrow(reason)
  expect(() => importOptions(args)).toThrow('Usage: totalrecall import')
})
