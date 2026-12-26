import { afterEach, expect, test } from 'bun:test'
import { fs, Note, Prompt, sessions, type Turn } from '../node_modules/@cmodjs/core/mod.js'
import { claudeCodeOf } from '../node_modules/@cmodjs/core/testing/claude-code.js'
import { AGENT, branched, cleanUp, posted, records, setup } from './kit.js'

afterEach(cleanUp)

type Tested = ReturnType<typeof setup>['tested']

const AT_WORK = { held: { '#php': 'test-session' } }

const turnQuestions = (tested: Tested): number =>
  tested.calls.filter(({ call, args }) => call === 'cmod.call' && (args[0] as { method: string }).method === 'cmod:turns').length

const answering = async (turnNow: () => Promise<Turn | undefined>, body: () => Promise<void>): Promise<void> => {
  const { turn, turns } = sessions.current
  Object.assign(sessions.current, { turn: turnNow, turns: async () => [await turnNow()] })
  try {
    await body()
  } finally {
    Object.assign(sessions.current, { turn, turns })
  }
}

test('a Board post in a thread the main session works on joins its running turn while cmod answers no question about the turn', async () => {
  const { tested } = await branched(AT_WORK)
  await tested.add({ type: Prompt, text: 'Review php-1' })
  await answering(() => new Promise(() => undefined), async () => {
    expect(await tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 closes the gap.'))).toEqual({ type: Note })
  })
})

test('a session that loads its plugins in the middle of a turn asks cmod for that turn once, and hears its end', async () => {
  const { tested } = await branched({ ...AT_WORK, messages: [{ type: Prompt, text: 'Review php-1' }] })
  const before = turnQuestions(tested)
  expect(await tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 closes the gap.'))).toEqual({ type: Note })
  expect(await tested.raise.beforeMail(posted(9, 'php-1', 'Rev 3 as well.'))).toEqual({ type: Note })
  expect(turnQuestions(tested)).toBe(before + 1)
  await tested.endTurn()
  expect(await tested.raise.beforeMail(posted(10, 'php-1', 'Rev 4 is up.'))).toBeUndefined()
})

test('a post joins a turn that starts while cmod still answers that none is open', async () => {
  const { tested } = await branched(AT_WORK)
  const [isAsked, answer] = [Promise.withResolvers<void>(), Promise.withResolvers<undefined>()]
  await answering(() => (isAsked.resolve(), answer.promise), async () => {
    const waiting = tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 closes the gap.'))
    await isAsked.promise
    await tested.add({ type: Prompt, text: 'Review php-1' })
    answer.resolve(undefined)
    expect(await waiting).toEqual({ type: Note })
  })
})

type Registered = { id: string; event: string; decider?: string; onFailure?: string; matcher: { session: string; method: unknown } }

const registered = (tested: Tested): object[] => {
  const held = new Map<string, Registered>()
  for (const { call, args } of tested.calls) {
    const { method, input } = (call === 'cmod.call' ? args[0] : {}) as { method?: string; input?: Registered }
    if (method === 'cmod:listenProvided' && input!.event === 'Call') held.set(input!.id, input!)
    if (method === 'cmod:unlistenProvided') held.delete(input!.id)
  }
  return [...held.values()].map(({ decider, onFailure = 'pass', matcher: { session, method } }) => ({ session, decider, calls: ['reply', 'tasks.claim', 'inbox.items', 'thread', 'post'].filter((name) => new RegExp((method as { regexp: string }).regexp).test(name)), onFailure }))
}
const decidedBy = (writes: 'pass' | 'refuse', session = 'test-session') => [
  { session, decider: 'totalrecall/Threads', calls: ['reply', 'tasks.claim'], onFailure: writes },
  { session, decider: 'totalrecall/Threads', calls: ['inbox.items', 'thread'], onFailure: 'pass' },
]
const inOrder = (all: object[]): object[] => all.toSorted((one, other) => JSON.stringify(other).localeCompare(JSON.stringify(one)))

test('a session has the program decide its Board calls from its setup on, while cmod gives no record of any session, and a write without a decision is refused', async () => {
  sessions.get = (() => new Promise(() => undefined)) as never
  const { tested } = setup({ status: 'ready' })
  await tested.start()
  expect(inOrder(registered(tested))).toEqual(inOrder(decidedBy('refuse')))
})

test('a write of a session with no branches goes through without a decision', async () => {
  const { tested } = setup({ status: 'ready' })
  await tested.type('/totalrecall user linear')
  await tested.settle()
  expect(inOrder(registered(tested))).toEqual(inOrder(decidedBy('pass')))
})

test('a write without a decision goes through once the person turns branches off in a running session, and is refused once they turn them on again', async () => {
  const { tested } = await branched()
  expect(inOrder(registered(tested))).toEqual(inOrder(decidedBy('refuse')))
  await tested.type('/totalrecall linear')
  await tested.settle()
  expect(inOrder(registered(tested))).toEqual(inOrder(decidedBy('pass')))
  await tested.type('/totalrecall branched')
  await tested.settle()
  expect(inOrder(registered(tested))).toEqual(inOrder(decidedBy('refuse')))
})

test('a write without a decision is refused once the agent’s file turns branches on', async () => {
  const ticks: (() => unknown)[] = []
  const { tested } = setup({ status: 'ready', agents: [{ name: 'architect', settings: { recall: 'user', history: 'linear' } }] })
  tested.fakes.clock.every = ((_ms: number, tick: () => unknown) => (ticks.push(tick), { cancel: () => undefined })) as never
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', agent_type: 'architect' })
  await tested.settle()
  expect(inOrder(registered(tested))).toEqual(inOrder(decidedBy('pass')))
  await fs.write('/test/home/.agents/agents/architect.md', '---\nname: architect\ndescription: architect\nrecall: user\nhistory: branched\n---\nYou are the architect.\n')
  for (const tick of ticks) await tick()
  await tested.settle()
  expect(inOrder(registered(tested))).toEqual(inOrder(decidedBy('refuse')))
})

test('after /clear the program decides the Board calls of the session’s new id, and none of its old one', async () => {
  const { tested } = await branched()
  records({ second: { agent: AGENT } })
  await tested.startSession({ source: 'clear', id: 'second' })
  await tested.settle()
  expect(inOrder(registered(tested))).toEqual(inOrder(decidedBy('refuse', 'second')))
})
