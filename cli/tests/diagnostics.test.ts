import { afterEach, expect, setSystemTime, test } from 'bun:test'
import { Diagnostics } from '../src/diagnostics.ts'
import type { Body } from '../src/filter.ts'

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
  expect(reasonOf(request({ model: 'sonnet' }))).toBe('the model changed')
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
  expect(diagnostics.missed('b', diagnostics.asked('main', request(), true, false), NOTHING)).toBe('totalrecall: a turn of b read 0 of 1000 tokens from the cache: no earlier turn of this agent is known')
})

test('a turn that read its start, a later step of a turn, and a reply with no usage say nothing', () => {
  const diagnostics = new Diagnostics(KEPT)
  diagnostics.asked('main', request(), true, false)
  expect(diagnostics.missed('b', diagnostics.asked('main', request(), true, false), { input_tokens: 10, cache_creation_input_tokens: 690, cache_read_input_tokens: 300 })).toBeUndefined()
  expect(diagnostics.missed('b', diagnostics.asked('main', request({ model: 'sonnet' }), false, false), NOTHING)).toBeUndefined()
  expect(diagnostics.missed('b', diagnostics.asked('main', request({ model: 'sonnet' }), true, false), undefined)).toBeUndefined()
})
