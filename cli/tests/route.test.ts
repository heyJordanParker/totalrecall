import { afterEach, expect, setSystemTime, test } from 'bun:test'
import type { Routed } from '../../src/protocol.ts'
import { channelOf, ENDED, IDLE, MAIN, process, program, WAITING, WORKING, type Program } from './cmod.ts'

afterEach(() => void setSystemTime())

const MAIL: Routed = { session: MAIN as never, from: 'reviewer', type: 'prompt', text: 'Ship the release notes\nThen tell me.' }
const NOTE = { type: 'note' as const }
const posted = (thread: string): Routed => ({ ...MAIL, from: null, text: `<board-event>${JSON.stringify({ type: 'message.posted', message: { id: `${thread}-8`, channel: channelOf(thread), thread, text: 'Is this past due?' } })}</board-event>` })
const routing = ({ threads }: Program) => {
  let branches = 0
  return (mail: Routed): Promise<string> => threads.route(mail, `new-${(branches += 1)}`)
}
const started = async (given: Parameters<typeof program>[0] = {}) => {
  const served = await program(given)
  return { ...served, route: routing(served) }
}

test('mail from an agent goes to one new branch, and its next mail to the same one', async () => {
  const { route, held } = await started({ others: { php: { agent: 'ag_php' } } })
  expect([await route({ ...MAIL, from: 'php' }), await route({ ...MAIL, from: 'php' })]).toEqual(['new-1', 'new-1'])
  expect(held()).toEqual({ ag_php: 'new-1' })
})

test('two mails of one new conversation that arrive at once go to one branch', async () => {
  const { route } = await started({ others: { php: { agent: 'ag_php' } } })
  const [first, second] = await Promise.all([route({ ...MAIL, from: 'php' }), route({ ...MAIL, from: 'php' })])
  expect(second).toBe(first!)
})

test('mail from another agent gets a branch of its own, and mail from a worker an agent started reaches the branch working for that agent', async () => {
  const { route } = await started({ others: { php: { agent: 'ag_php' }, shop: { agent: 'ag_shop' }, worker: { agent: 'ag_worker', parent: 'php' } } })
  expect([await route({ ...MAIL, from: 'php' }), await route({ ...MAIL, from: 'shop' }), await route({ ...MAIL, from: 'worker' })]).toEqual(['new-1', 'new-2', 'new-1'])
})

test('cmod is asked about each sender once', async () => {
  const { route, calls } = await started({ others: { php: { agent: 'ag_php' }, worker: { agent: 'ag_worker', parent: 'php' } } })
  for (let mail = 0; mail < 3; mail += 1) await route({ ...MAIL, from: 'worker' })
  expect(calls.filter((call) => call === 'session worker' || call === 'session php')).toEqual(['session worker', 'session php'])
})

test('posts in two threads of one channel, sent together, go to one branch, which is never the branch that answers their author’s mail, and gets both threads', async () => {
  const { route, held } = await started()
  const mailed = await route(MAIL)
  const [first, second] = await Promise.all([route(posted('php-1')), route(posted('php-2'))])
  expect(second).toBe(first!)
  expect(first).not.toBe(mailed)
  expect(held()).toEqual({ reviewer: mailed, '#php': first!, 'php-1': first!, 'php-2': first! })
})

test('posts in two channels go to two branches', async () => {
  const { route } = await started()
  expect([await route(posted('php-1')), await route(posted('shop-1'))]).toEqual(['new-1', 'new-2'])
})

test('three threads of one channel that three branches held before are answered by one new branch', async () => {
  const { route } = await started({ held: { 'php-1': 'one', 'php-2': 'two', 'php-3': 'three' } })
  expect(await Promise.all(['php-1', 'php-2', 'php-3'].map((thread) => route(posted(thread))))).toEqual(['new-1', 'new-1', 'new-1'])
})

test('a post in a channel whose branch ended reaches that same branch', async () => {
  const { route } = await started({ branches: { one: ENDED }, held: { '#php': 'one' } })
  expect(await route(posted('php-2'))).toBe('one')
})

test('a branch that did not start gives up its channel and thread, and the next post there goes to another', async () => {
  const { route, threads, held } = await started()
  const failed = await route(posted('php-1'))
  await threads.release(failed)
  expect(held()).toEqual({})
  expect(await route(posted('php-2'))).not.toBe(failed)
})

test('the same mail asked again for the same new branch gets the same answer', async () => {
  const { threads } = await started()
  expect([await threads.route(posted('php-1'), 'new'), await threads.route(posted('php-1'), 'new')]).toEqual(['new', 'new'])
})

test('a post goes to its channel’s branch though another branch wrote in the thread last, and that one’s next write is refused', async () => {
  for (const one of [WORKING, IDLE, ENDED]) {
    const { route, asked } = await started({ branches: { one, two: WORKING }, held: { '#shop': 'one', '#php': 'two' } })
    expect(await asked('one', 'reply', 'php-1', { text: 'Does this touch the shop?' })).toBeUndefined()
    expect(await route(posted('php-1'))).toBe('two')
    expect(await asked('one', 'reply', 'php-1', { text: 'Then I go on.' })).toEqual({ refuse: 'another branch of you works on #php-1. Hand it your words: cmod sessions send two "<your words>"' })
  }
})

test('a post in a thread the main session wrote in stays with it while its turn is open, and goes to a branch once that turn ended', async () => {
  const { route, asked, change } = await started({ main: WORKING })
  await asked(MAIN, 'reply', 'php-1', { text: 'NOT ACCEPTED, one gap.' })
  expect(await route(posted('php-1'))).toBe(MAIN)
  await change(MAIN, { process: process('ready'), lastTurn: { at: new Date().toISOString() } })
  expect(await route(posted('php-1'))).toBe('new-2')
})

test('a post in a thread a main session held as it stopped goes to a new branch, which takes the thread', async () => {
  const { route, held } = await started({ main: { isRunning: true, process: process('ready') }, held: { 'php-1': MAIN, 'php-2': 'one' } })
  const branch = await route(posted('php-1'))
  expect(branch).not.toBe(MAIN)
  expect(held()).toEqual({ '#php': branch, 'php-1': branch, 'php-2': 'one' })
})

test.each([['came to a question', WORKING, WAITING], ['stood at a question before the program started', WAITING, undefined]])('a post in a thread the main session wrote in goes to its channel’s branch once the main session %s, and the other threads stay with it after the answer', async (_, main, after) => {
  const { route, held, change } = await started({ main, branches: { one: IDLE }, held: { '#php': 'one', 'php-1': MAIN, 'php-2': MAIN } })
  if (after !== undefined) await change(MAIN, after)
  expect(await route(posted('php-1'))).toBe('one')
  expect(held()['php-1']).toBe('one')
  await change(MAIN, WORKING)
  expect([await route(posted('php-2')), await route(posted('php-1'))]).toEqual([MAIN, 'one'])
})

test.each([['stood at a question before the program started', WAITING, undefined], ['comes to a question later', WORKING, WAITING]])('two posts sent together in a channel whose branch %s go to one new branch, which has the channel', async (_, before, after) => {
  const { route, held, change } = await started({ branches: { one: before }, held: { '#php': 'one', 'php-1': 'one' } })
  if (after !== undefined) await change('one', after)
  const [first, second] = await Promise.all([route(posted('php-1')), route(posted('php-2'))])
  expect(first).not.toBe('one')
  expect(second).toBe(first!)
  expect(held()).toEqual({ '#php': first!, 'php-1': first!, 'php-2': first! })
})

test('a branch whose question was answered gets the next post in its channel', async () => {
  const { route, change } = await started({ branches: { one: WAITING }, held: { '#php': 'one' } })
  await change('one', WORKING)
  expect(await route(posted('php-1'))).toBe('one')
})

test('a branch whose status changes 20 times is read once', async () => {
  const { route, change, calls } = await started({ branches: { one: WORKING }, held: { '#php': 'one' } })
  for (let turn = 1; turn <= 20; turn += 1) await change('one', turn % 2 === 0 ? WAITING : WORKING)
  expect(calls.filter((call) => call === 'session one')).toHaveLength(1)
  expect(await route(posted('php-1'))).not.toBe('one')
})

test('a note goes to its channel’s branch only while that branch runs and stands at no question, and else stays in the main session', async () => {
  for (const [one, answer] of [[WORKING, 'one'], [WAITING, MAIN], [ENDED, MAIN]] as const) {
    const { route } = await started({ branches: { one }, held: { '#php': 'one' } })
    expect(await route({ ...posted('php-1'), ...NOTE })).toBe(answer)
  }
  const { route, held } = await started()
  expect(await route({ ...MAIL, ...NOTE, from: null })).toBe(MAIN)
  expect(held()).toEqual({})
})

test('a post reaches its channel’s branch while cmod answers no read, and the branch has the thread', async () => {
  const { route, silent, held } = await started({ branches: { one: WORKING }, held: { '#php': 'one' }, old: [] })
  await route(posted('php-2'))
  silent.sessions = true
  expect(await route(posted('php-1'))).toBe('one')
  expect(held()['php-1']).toBe('one')
})

test('a branch has its thread and channel before it starts, so a write of another branch there is refused', async () => {
  const { route, asked } = await started({ branches: { two: WORKING } })
  const branch = await route(posted('php-1'))
  expect(await asked('two', 'reply', 'php-1', { text: 'On it.' })).toEqual({ refuse: `another branch of you works on #php-1. Hand it your words: cmod sessions send ${branch} "<your words>"` })
})

test('a branch keeps its thread after its main session’s /clear, and so does the main session one it takes since', async () => {
  const { asked, branch } = await started({ main: WORKING, branches: { one: WORKING } })
  await asked('one', 'reply', 'php-1', { text: 'On it.' })
  branch('second', { ...WORKING, instance: undefined, roleSettings: { totalrecall: { recall: 'user', history: 'branched' } } } as never)
  expect(await asked('second', 'reply', 'php-1', { text: 'Me too.' })).toEqual({ refuse: 'another branch of you works on #php-1. Hand it your words: cmod sessions send one "<your words>"' })
  await asked('second', 'reply', 'php-2', { text: 'On it.' })
  expect(await asked('one', 'reply', 'php-2', { text: 'Me too.' })).toEqual({ refuse: 'your main session works on #php-2. Hand it your words: cmod sessions send second "<your words>"' })
})
