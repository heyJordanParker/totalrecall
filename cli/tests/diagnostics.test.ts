import { afterEach, expect, setSystemTime, test } from 'bun:test'
import { Diagnostics } from '../src/diagnostics.ts'
import type { Body } from '../src/filter.ts'
import { CACHE, chatBlocks, TURN_BLOCK_LINES } from '../src/render.ts'

afterEach(() => void setSystemTime())

const text = (value: string) => ({ type: 'text', text: value })
const file = (path: string, value: string): string => `Contents of ${path} (the person's instructions for all projects):\n\n${value}`
const START = (tone = 'Be brief.') => [text(`<system-reminder>\nThe instructions are below.\n\n${file('/rules/tests.md', 'Run every test.')}\n\n${file('/rules/tone.md', tone)}\n</system-reminder>`), text(`<system-reminder>\nThe following skills are available: commit.\n${'x'.repeat(400)}\n</system-reminder>`)]
const TOOLS = [{ name: 'Bash', description: 'Runs a command.' }, { name: 'Read', description: 'Reads a file.' }]
const SYSTEM = [text('x-anthropic-billing-header: cc_version=2.1.310;'), text('You are Claude Code.'), text('Fold the chat.')]
const request = (changes: Partial<Body> = {}, start = START()): Body => ({
  model: 'opus', thinking: { type: 'adaptive' }, output_config: { effort: 'high' }, system: SYSTEM, tools: TOOLS,
  messages: [{ role: 'user', content: [...start, text(`<chat>\n${'0+1|user: hello\n'.repeat(200)}</chat>`), text('go on')] }],
  ...changes,
})
const KEPT = { asked: () => undefined, keepAsked: () => undefined }
const NOTHING = { input_tokens: 10, cache_creation_input_tokens: 990, cache_read_input_tokens: 0 }

const reasonOf = (next: Body, isWhole = false): string | undefined => {
  setSystemTime(new Date('2026-01-01T10:00:00.000Z'))
  const diagnostics = new Diagnostics(KEPT)
  diagnostics.asked('main', request(), true, false)
  setSystemTime(new Date('2026-01-01T10:02:00.000Z'))
  const line = diagnostics.missed('b', diagnostics.asked('main', next, true, isWhole), NOTHING)
  const opening = 'totalrecall: a turn of b read 0 of 1000 tokens from the cache, 2 min after the last: '
  expect(line).toStartWith(opening)
  return line!.slice(opening.length)
}

test('a turn that missed the cache names the first part of its request that changed', () => {
  expect(reasonOf(request({ output_config: { effort: 'low' }, tools: [] }))).toBe('the effort changed')
  expect(reasonOf(request({ tools: [{ name: 'Bash', description: 'Runs it.' }, { name: 'CronCreate' }, { name: 'CronList' }] }))).toBe('tools changed: added CronCreate, CronList; removed Read; changed Bash')
  expect(reasonOf(request({ tools: [...TOOLS].reverse() }))).toBe('tools changed: another order')
  expect(reasonOf(request({ system: [SYSTEM[0]!, SYSTEM[1]!, text('Fold the chat well.')] }, START('Be plain.')))).toBe('system block 2 changed: Fold the chat well.')
  expect(reasonOf(request({}, START('Be plain.')))).toBe("start block 1 changed: Contents of /rules/tone.md (the person's instructions for al: Be plain.")
  expect(reasonOf(request({}, START().slice(0, 1)))).toBe('start block 2 is gone: The following skills are available: commit. xxxxxxxxxxxxxxxx')
  expect(reasonOf(request())).toBe('nothing before the view changed')
  expect(reasonOf(request({ messages: [{ role: 'user', content: [text('go on')] }] }), true)).toBe('it went through whole, as its messages wait for their summaries')
})

test('a block that changed is named by how it opens and by the first line that changed', () => {
  const lines = (tenth: string): string => ['# Environment', ...Array.from({ length: 8 }, (_, line) => `Fact ${line + 1}.`), tenth, 'The last fact.'].join('\n\n')
  const reason = (before: string, now: string): string | undefined => {
    const diagnostics = new Diagnostics(KEPT)
    diagnostics.asked('main', request({ system: [text(before)] }), true, false)
    return diagnostics.asked('main', request({ system: [text(now)] }), true, false)?.reason
  }
  expect(reason(lines('It is Tuesday.'), lines('It is Wednesday.'))).toStartWith('system block 1 changed: # Environment Fact 1. ')
  expect(reason(lines('It is Tuesday.'), lines('It is Wednesday.'))).toEndWith(': It is Wednesday.')
  expect(reason(`${lines('It is Tuesday.')}\n\nOne more.`, lines('It is Tuesday.'))).toEndWith(': One more. is gone')
})

test('a tool that waits to be loaded is no part of what the cache holds', () => {
  expect(reasonOf(request({ tools: [...TOOLS, { name: 'CronCreate', defer_loading: true }] }))).toBe('nothing before the view changed')
})

test('the billing line of Claude Code is named only when nothing else changed', () => {
  const system = [text('x-anthropic-billing-header: cc_version=2.1.311;'), ...SYSTEM.slice(1)]
  expect(reasonOf(request({ system }))).toBe('only the billing line of Claude Code changed')
  expect(reasonOf(request({ system }, START('Be plain.')))).toStartWith('start block 1 changed')
})

test('the first turn of an agent says that no earlier one is known', () => {
  const diagnostics = new Diagnostics(KEPT)
  expect(diagnostics.missed('b', diagnostics.asked('main', request(), true, false), NOTHING)).toBe('totalrecall: a turn of b read 0 of 1000 tokens from the cache: no earlier turn of this agent on this model is known')
})

test('a turn that read its start, a later step of a turn, and a reply with no usage say nothing', () => {
  const diagnostics = new Diagnostics(KEPT)
  diagnostics.asked('main', request(), true, false)
  expect(diagnostics.missed('b', diagnostics.asked('main', request(), true, false), { input_tokens: 10, cache_creation_input_tokens: 690, cache_read_input_tokens: 300 })).toBeUndefined()
  expect(diagnostics.missed('b', diagnostics.asked('main', request({ tools: [] }), false, false), NOTHING)).toBeUndefined()
  expect(diagnostics.missed('b', diagnostics.asked('main', request({ tools: [] }), true, false), undefined)).toBeUndefined()
})

const READ_ITS_START = { input_tokens: 10, cache_creation_input_tokens: 790, cache_read_input_tokens: 200 }
const LINES = Array.from({ length: 64 }, (_, id) => `${id}+1|user: message ${id} ${'x'.repeat(80)}`)
const FOLDED = ['0+2|user: two messages', ...LINES.slice(2)]
const viewing = (lines: readonly string[]): Body => {
  const { blocks, marked } = chatBlocks(lines, TURN_BLOCK_LINES)
  return request({ messages: [{ role: 'user', content: [...START(), ...blocks.map((block, index) => (index === marked ? { ...block, cache_control: CACHE } : block)), text('go on')] }] })
}
const keeping = (saved = new Map<string, string>()) => ({ asked: (agent: string) => saved.get(agent), keepAsked: (agent: string, kept: string) => void saved.set(agent, kept) })
const viewReason = (before: Body, now: Body, usage = READ_ITS_START, kept: (saved: string) => string = (saved) => saved): string | undefined => {
  const saved = new Map<string, string>()
  new Diagnostics(keeping(saved)).asked('main', before, true, false)
  saved.set('main', kept(saved.get('main')!))
  const diagnostics = new Diagnostics(keeping(saved))
  return diagnostics.missed('b', diagnostics.asked('main', now, true, false), usage)?.replace(/^.*min after the last: /, '')
}

test('a turn that read its start and wrote the view again says what moved in the view, also after a restart', () => {
  const messages = (count: number): string[] => Array.from({ length: count }, (_, k) => `${64 + k}+1|user: message ${64 + k}`)
  const reworded = LINES.with(20, '20+1|user: another text')
  expect(viewReason(viewing(LINES), viewing(FOLDED))).toBe('the view folded at line 0+2')
  expect(viewReason(viewing(LINES), viewing(['0+2|user: two messages', ...reworded.slice(2)]))).toBe('the view folded at line 0+2')
  expect(viewReason(viewing(LINES), viewing(reworded))).toBe('line 20+1 of the view changed')
  expect(viewReason(viewing(LINES), viewing([...LINES, ...messages(160)]))).toBe("the view's mark moved 20 blocks")
  expect(viewReason(viewing(LINES), viewing([...LINES, ...messages(159)]))).toBe("nothing up to the view's mark changed")
})

test('a message that joins the middle of the view is no fold', () => {
  expect(viewReason(viewing(LINES.toSpliced(20, 1)), viewing(LINES))).toBe('line 20+1 of the view changed')
})

test('a line after the last mark is no reason, as the cache held none of it', () => {
  const open = [...LINES, '64+1|user: one', '65+1|user: two']
  expect(viewReason(viewing(open), viewing([...LINES, '64+2|user: both']))).toBe("nothing up to the view's mark changed")
})

test('a turn that read its marked view says nothing', () => {
  expect(viewReason(viewing(LINES), viewing(FOLDED), { input_tokens: 10, cache_creation_input_tokens: 90, cache_read_input_tokens: 900 })).toBeUndefined()
})

test('a turn that wrote the view again after a change before it names that change, and never the billing line it read past', () => {
  const now = viewing(FOLDED)
  expect(viewReason(viewing(LINES), { ...now, output_config: { effort: 'low' } })).toBe('the effort changed')
  expect(viewReason(viewing(LINES), { ...now, system: [text('x-anthropic-billing-header: cc_version=2.1.311;'), ...SYSTEM.slice(1)] })).toBe('the view folded at line 0+2')
})

test('a turn that read less than its start’s share, with nothing before the view changed, says so and names what moved in the view', () => {
  const less = { input_tokens: 10, cache_creation_input_tokens: 940, cache_read_input_tokens: 50 }
  expect(viewReason(viewing(LINES), viewing(FOLDED), less)).toBe('nothing before the view changed, and the view folded at line 0+2')
  expect(viewReason(viewing(LINES), viewing(LINES), less)).toBe('nothing before the view changed')
})

test('a last turn saved without the lines of its view names none', () => {
  const withoutView = (saved: string): string => {
    const { at, parts } = JSON.parse(saved) as { at: number; parts: { view?: object } }
    delete parts.view
    return JSON.stringify({ at, parts })
  }
  expect(viewReason(viewing(LINES), viewing(FOLDED), READ_ITS_START, withoutView)).toBe('nothing before the view changed')
})
