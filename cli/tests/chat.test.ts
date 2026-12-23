import { afterEach, expect, test } from 'bun:test'
import { appendFileSync, copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chat, LINE_BYTES } from '../src/chat.ts'
import { PAGE_CHARACTERS } from '../../src/clip.ts'
import { end, first, UNBUILT, type Line } from '../src/view.ts'

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

const listening = (ready: Line[]) => ({ ready: (line: Line) => void ready.push(line) })

const open = () => {
  const folder = mkdtempSync(join(tmpdir(), 'totalrecall-chat-'))
  folders.push(folder)
  const ready: Line[] = []
  const chat = new Chat(folder)
  chat.listen(listening(ready))
  return { folder, chat, ready }
}

const covers = (lines: readonly Line[], total: number): void => {
  let next = 0
  for (const line of lines) {
    expect(first(line)).toBe(next)
    next = end(line)
  }
  expect(next).toBe(total)
}

test('a restarted server reads the same messages, nodes, and view it saved', () => {
  const { folder, chat } = open()
  for (let k = 0; k < 40; k += 1) chat.log('user', `message ${k}`)
  const again = new Chat(folder)
  expect(again.total).toBe(40)
  expect(again.message(17)).toMatchObject({ i: 17, kind: 'user', text: 'message 17' })
  expect(again.text({ l: 3, i: 2 })).toBe(chat.text({ l: 3, i: 2 }))
  expect(again.view).toEqual(chat.view)
  expect(again.compactionView).toEqual(chat.compactionView)
})

test('a chat from before the index rebuilds it from its day files', () => {
  const { folder, chat } = open()
  for (let k = 0; k < 10; k += 1) chat.log('user', `message ${k}`)
  rmSync(join(folder, 'main.index'))
  rmSync(join(folder, 'tree.index'))
  const again = new Chat(folder)
  expect(again.total).toBe(10)
  expect(again.message(9).text).toBe('message 9')
  expect(again.text({ l: 1, i: 0 })).toBe('user: message 0\nuser: message 1')
})

test('a line a crash cut short is skipped, and the chat goes on after it', () => {
  const { folder, chat } = open()
  chat.log('user', 'kept')
  const day = readdirSync(join(folder, 'main'))[0]!
  appendFileSync(join(folder, 'main', day), '{"i":1,"kind":"user","te')
  rmSync(join(folder, 'main.index'))
  const again = new Chat(folder)
  expect(again.total).toBe(1)
  again.log('user', 'after the crash')
  expect(new Chat(folder).message(1).text).toBe('after the crash')
})

test('a view saved before a crash reaches every message logged after it', () => {
  const { folder, chat } = open()
  for (let k = 0; k < 5; k += 1) chat.log('user', `message ${k}`)
  copyFileSync(join(folder, 'view.json'), join(folder, 'old-view.json'))
  for (let k = 5; k < 10; k += 1) chat.log('user', `message ${k}`)
  copyFileSync(join(folder, 'old-view.json'), join(folder, 'view.json'))
  covers(new Chat(folder).view.lines, 10)
})

test('a restarted server queues every node it still has to build', () => {
  const { folder, chat } = open()
  chat.log('user', 'x'.repeat(600))
  chat.log('user', 'y'.repeat(600))
  chat.build({ l: 0, i: 0 }, 'user: x')
  const ready: Line[] = []
  new Chat(folder).listen(listening(ready))
  expect(ready).toEqual([{ l: 0, i: 1 }])
})

test('a restarted server queues a merge whose halves are both built once', () => {
  const { folder, chat } = open()
  chat.log('user', 'x'.repeat(600))
  chat.log('user', 'y'.repeat(600))
  chat.build({ l: 0, i: 0 }, 'z'.repeat(300))
  chat.build({ l: 0, i: 1 }, 'w'.repeat(300))
  const ready: Line[] = []
  new Chat(folder).listen(listening(ready))
  expect(ready).toEqual([{ l: 1, i: 0 }])
})

test('a short message is its own node, and two short lines merge without a model', () => {
  const { chat, ready } = open()
  chat.log('user', 'hello')
  chat.log('claude', 'hi')
  expect(chat.text({ l: 1, i: 0 })).toBe('user: hello\nclaude: hi')
  expect(ready).toEqual([])
})

test('a long message waits for a model, and a merge waits for both halves', () => {
  const { chat, ready } = open()
  chat.log('user', 'x'.repeat(LINE_BYTES))
  chat.log('claude', 'short')
  expect(ready).toEqual([{ l: 0, i: 0 }])
  chat.build({ l: 0, i: 0 }, 'z'.repeat(500))
  expect(ready).toEqual([{ l: 0, i: 0 }, { l: 1, i: 0 }])
  expect(chat.isBuilt({ l: 1, i: 0 })).toBe(false)
})

test('a text too long for one message is logged as several in a row, each ending at a line', () => {
  const { chat } = open()
  const lines = Array.from({ length: 4_000 }, (_, k) => `line ${String(k).padStart(14, '0')}`)
  const ids = chat.log('echo', lines.join('\n'))
  expect(ids.length).toBe(3)
  expect(ids.map((id) => chat.message(id).text).join('')).toBe(lines.join('\n'))
  expect(chat.message(0).text.length).toBeLessThanOrEqual(PAGE_CHARACTERS)
  expect(chat.message(0).text).toEndWith('\n')
})

test('a view over 128 KB still holds its summarized imported lines', () => {
  const { chat } = open()
  chat.logImported(Array.from({ length: 500 }, (_, k) => ({ kind: 'user' as const, text: `${k} ${'x'.repeat(290)}`, date: '2026-06-01T10:00:00.000Z' })))
  chat.log('user', 'hello')
  expect(chat.view.size).toBeGreaterThan(128_000)
  const shown = chat.rendered()
  expect(shown).toHaveLength(501)
  expect(shown[0]).toBe(`0+1|user: 0 ${'x'.repeat(290)}`)
  expect(shown.at(-1)).toBe('500+1|user: hello')
})

test('a restarted server shows an import its summaries finished, in a view of 64 to 128 KB', () => {
  const { folder, chat, ready } = open()
  chat.logImported(Array.from({ length: 1_024 }, (_, k) => ({ kind: 'user' as const, text: `${k} ${'x'.repeat(600)}`, date: '2026-06-01T10:00:00.000Z' })))
  while (ready.length > 0) {
    const next = ready.reduce((best, line, k) => (end(line) < end(ready[best]!) || (end(line) === end(ready[best]!) && line.l > ready[best]!.l) ? k : best), 0)
    chat.build(ready.splice(next, 1)[0]!, 's'.repeat(500))
  }
  const again = new Chat(folder)
  expect(again.view.size).toBeGreaterThanOrEqual(64_000)
  expect(again.view.size).toBeLessThanOrEqual(128_000)
  expect(again.rendered()).toHaveLength(again.view.lines.length)
})

test('imported messages wait on their own side, so live messages never wait behind them', () => {
  const { chat } = open()
  chat.log('user', 'live and short')
  chat.logImported([
    { kind: 'claude', text: 'an old reply', date: '2026-06-01T10:00:00.000Z' },
    { kind: 'user', text: 'p'.repeat(1_000), date: '2026-06-01T10:00:01.000Z' },
  ])
  chat.log('user', 'live again')
  expect(chat.message(1)).toMatchObject({ kind: 'claude', imported: true, date: '2026-06-01T10:00:00.000Z' })
  expect(chat.text({ l: 0, i: 1 })).toBe('ai: an old reply')
  expect(chat.unbuiltAt(0, 0)).toBe(chat.total)
  expect(chat.unbuiltAt(1, 0)).toBe(2)
  expect(chat.lineSide({ l: 0, i: 2 })).toBe(1)
  covers(chat.view.lines, 4)
})

test('a view up to a message holds every message before it and none after, also where one line covers both sides', () => {
  const { chat, ready } = open()
  for (let k = 0; k < 280; k += 1) chat.log('user', `${k} ${'x'.repeat(480)}`)
  while (ready.length > 0) chat.build(ready.shift()!, 's'.repeat(300))
  chat.log('user', 'last')
  const split = chat.view.lines.find((line) => line.l > 0)!
  const upto = first(split) + 1
  const shown = chat.rendered(upto).map((line) => /^(\d+)\+(\d+)\|/.exec(line)!.slice(1).map(Number))
  expect(shown.at(-1)).toEqual([upto - 1, 1])
  expect(shown.reduce((total, [, count]) => total + count!, 0)).toBe(upto)
})

test('a view stays within 128,000 bytes with 2,509 messages waiting for a summary, shows the newest ones’ starts, and has no mark once they are summarized', () => {
  const { chat, ready } = open()
  const summarize = (): void => {
    while (ready.length > 0) chat.build(ready.shift()!, 's'.repeat(470))
  }
  const long = (k: number) => ({ kind: 'echo' as const, text: `${k} ${'tool output words '.repeat(100)}` })
  const short = (k: number) => ({ kind: 'tool' as const, text: `${k} ${'small call '.repeat(20)}` })
  const linesOf = (view: readonly string[]) =>
    view.map((line) => {
      const [, id, n, text] = /^(\d+)\+(\d+)\|(.*)$/.exec(line)!
      return { id: Number(id), n: Number(n), text: text! }
    })
  const sizeOf = (view: readonly string[]): number => linesOf(view).reduce((total, { text }) => total + Buffer.byteLength(text), 0)
  for (let k = 0; k < 3_000; k += 1) {
    chat.logBlock([long(k), short(k)])
    summarize()
  }
  for (let k = 1; k <= 2_509; k += 1) {
    chat.logBlock([long(k), short(k)])
    if (k % 50 === 0) expect(sizeOf(chat.rendered())).toBeLessThanOrEqual(128_000)
    if (k === 33) expect(chat.rendered().filter((line) => line.endsWith(`… ${UNBUILT}`))).toHaveLength(33)
  }
  const view = chat.rendered()
  expect(sizeOf(view)).toBeLessThanOrEqual(128_000)
  let next = 0
  for (const { id, n } of linesOf(view)) {
    expect(id).toBe(next)
    next += n
  }
  expect(next).toBe(chat.total)
  expect(view.at(-2)).toStartWith(`${chat.total - 2}+1|echo: 2509 tool output words`)
  expect(view.filter((line) => line.endsWith(`… ${UNBUILT}`)).length).toBeGreaterThan(100)
  summarize()
  expect(chat.rendered().filter((line) => line.includes(UNBUILT))).toEqual([])
}, 60_000)
