import { expect, test } from 'bun:test'
import type { BoardCall } from '../node_modules/@cmodjs/core/mod.js'
import { decide, HEARD } from '../src/threads.js'

const MAIN = 'main'
const THREAD = 'th_abcdefghijkl'
const call = (session: string, method: BoardCall['method'], ...args: BoardCall['args']): BoardCall => ({ session, method, args })
const listed = (session: string, holders: Record<string, string>): string[] => {
  const decision = decide(call(session, 'inbox.items'), holders, MAIN)
  if (decision === undefined || !('lists' in decision)) throw new Error('The inbox was not decided.')
  return ['free', 'of-main', 'of-one', 'of-two'].filter(decision.lists)
}

test('an inbox lists the threads its session holds, and the free ones in the main session only', () => {
  const holders = { 'of-main': MAIN, 'of-one': 'one', 'of-two': 'two' }
  expect({ main: listed(MAIN, holders), one: listed('one', holders), idle: listed('three', holders) }).toEqual({ main: ['free', 'of-main'], one: ['of-one'], idle: [] })
})

test('a write in a free thread takes it, for the main session and for a branch', () => {
  expect([decide(call(MAIN, 'reply', `${THREAD}-3a2pj`, { text: 'Yes.' }), {}, MAIN), decide(call('one', 'label', THREAD, { set: { verdict: 'accepted' } }), {}, MAIN)]).toEqual([{ takes: THREAD }, { takes: THREAD }])
})

test('a write in a thread goes through for the session that holds it', () => {
  expect([decide(call('one', 'tasks.claim', THREAD), { [THREAD]: 'one' }, MAIN), decide(call(MAIN, 'reply', THREAD, { text: 'Yes.' }), { [THREAD]: MAIN }, MAIN)]).toEqual([undefined, undefined])
})

test('each write in a thread another session of the agent holds is refused, with the command that hands that session the words', () => {
  const writes: BoardCall['method'][] = ['reply', 'edit', 'delete', 'move', 'label', 'react', 'tasks.claim', 'tasks.release', 'tasks.complete', 'tasks.fail', 'tasks.block', 'tasks.unblock', 'tasks.cancel', 'tasks.reopen', 'tasks.assign']
  const refusal = { refuse: `another branch of you works on #${THREAD}. Hand it your words: cmod sessions send one "<your words>"` }
  expect(writes.filter((method) => HEARD.test(method)).map((method) => decide(call('two', method, `${THREAD}-3a2pj`), { [THREAD]: 'one' }, MAIN))).toEqual(writes.map(() => refusal))
  expect(decide(call('two', 'tasks.create', { re: THREAD }), { [THREAD]: 'one' }, MAIN)).toEqual(refusal)
  expect(decide(call(MAIN, 'reply', THREAD, { text: 'Yes.' }), { [THREAD]: 'one' }, MAIN)).toEqual(refusal)
  expect(decide(call('two', 'reply', THREAD, { text: 'Yes.' }), { [THREAD]: MAIN }, MAIN)).toEqual({ refuse: `your main session works on #${THREAD}. Hand it your words: cmod sessions send main "<your words>"` })
})

test('inbox catch-up, which shows every thread of the agent, is refused in a branch and goes through in the main session', () => {
  expect([decide(call('one', 'inbox.catchUp'), {}, MAIN), decide(call(MAIN, 'inbox.catchUp'), {}, MAIN)]).toEqual([{ refuse: expect.stringContaining('Run cmod board inbox --unread') }, undefined])
})

test('a new task in a channel, and a claim of the next ready task, name no thread, so they go through', () => {
  expect([decide(call('one', 'tasks.create', 'deploys', { text: 'Ship it.' }), {}, MAIN), decide(call('one', 'tasks.claim', { channel: 'deploys' }), {}, MAIN)]).toEqual([undefined, undefined])
})
