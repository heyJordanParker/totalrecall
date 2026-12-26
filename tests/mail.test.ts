import { afterEach, expect, setSystemTime, test } from 'bun:test'
import { agents, fs, Note, Prompt, Reply, SessionId, sessions } from '../node_modules/@cmodjs/core/mod.js'
import type { FakeProvider, TestedMod } from '../node_modules/@cmodjs/core/testing.js'
import type { TotalrecallState } from '../src/state.js'
import { claudeCodeOf } from '../node_modules/@cmodjs/core/testing/claude-code.js'
import { cleanUp, AGENT, records, setup, MAIL, boardMail, PERSON, posted, starts, branched, documents, type Documents } from './kit.js'

afterEach(cleanUp)

const unblocked = (id: number, thread: string) =>
  boardMail(id, { type: 'task.unblocked', payload: { id: thread, thread, by: PERSON }, message: { id: thread, channel: 'php', thread, re: null, text: 'Ship the release notes' } })

test('mail right after an agent file change routes on the agent’s recall it had, and the next mail on the changed one, so no mail waits for the agent files to be read', async () => {
  const ticks: (() => unknown)[] = []
  const set = setup({ status: 'ready', agents: [{ name: 'architect', settings: { recall: 'user', history: 'branched' } }] })
  set.tested.fakes.clock.every = ((_ms: number, tick: () => unknown) => {
    ticks.push(tick)
    return { cancel: () => undefined }
  }) as never
  await claudeCodeOf(set.tested).fire('SessionStart', { source: 'startup', agent_type: 'architect' })
  await set.tested.settle()
  const get = agents.get
  let read = (): void => undefined
  const reading = new Promise<void>((done) => (read = done))
  const answers: Promise<unknown>[] = []
  agents.get = (name, project) => {
    const answer = reading.then(() => get(name, project))
    answers.push(answer)
    return answer
  }
  try {
    await fs.write('/test/home/.agents/agents/architect.md', '---\nname: architect\ndescription: architect\nrecall: user\nhistory: linear\n---\nYou are the architect.\n')
    for (const tick of ticks) await tick()
    await set.tested.settle()
    expect(await set.tested.raise.beforeMail(MAIL as never)).toMatchObject({ session: expect.any(String) })
    read()
    await Promise.all(answers)
    await set.tested.settle()
  } finally {
    agents.get = get
  }
  expect(await set.tested.raise.beforeMail({ ...MAIL, id: 8, from: 'shop', fromTitle: 'shop' } as never)).toBeUndefined()
})

test('a mail another session already routed here runs here, even in a branch whose own entry has not loaded yet', async () => {
  const { tested } = await branched()
  expect(await tested.raise.beforeMail({ ...MAIL, via: ['source'] } as never)).toBeUndefined()
  expect(starts(tested)).toBe(0)
})

test('the person’s own message to a branched session runs in it', async () => {
  const { tested } = await branched()
  expect(await tested.raise.beforeMail({ ...MAIL, asUser: true } as never)).toBeUndefined()
})

test('a branched session hands an agent’s mail to a new branch of its own agent that forks it, on the same history, even while idle', async () => {
  const { tested } = await branched()
  const answer = (await tested.raise.beforeMail(MAIL as never)) as { session: string }
  await tested.settle()
  const asked = tested.calls.flatMap(({ call, args }) => (call === 'cmod.call' && (args[0] as { method: string }).method === 'cmod:start' ? [(args[0] as { input: { agentType?: string; asAgent?: boolean; parent?: string } }).input] : []))
  expect(asked.map(({ agentType, asAgent, parent }) => ({ agentType, asAgent, parent }))).toEqual([{ agentType: 'architect', asAgent: true, parent: 'test-session' }])
  const child = await sessions.get(SessionId.parse(answer.session))
  const parent = await sessions.get(SessionId.parse('test-session'))
  expect({ title: child.title, agent: child.agent, forkedFrom: child.forkedFrom, metadata: child.metadata }).toEqual({
    title: 'Ship the release notes',
    agent: parent.agent,
    forkedFrom: SessionId.parse('test-session'),
    metadata: { totalrecall: { memory: 'user', history: 'branched' } },
  })
  expect((await sessions.current.subagents()).map(({ id }) => id)).not.toContain(child.id)
})

test('a branch for a Board event takes the post’s first line as its title', async () => {
  const { tested } = await branched()
  const event = { type: 'message.posted', message: { id: 'tr-1', channel: 'totalrecall', text: 'Release 0.7.33\nIt starts branches asAgent.' } }
  const { session } = (await tested.raise.beforeMail({ ...MAIL, text: `<board-event>${JSON.stringify(event)}</board-event>` } as never)) as { session: string }
  await tested.settle()
  expect((await sessions.get(SessionId.parse(session))).title).toBe('Release 0.7.33')
})

test('a branch forks only the current context’s first turn, so a long session branches as fast as a new one', async () => {
  const { tested } = await branched({ messages: [{ type: Prompt, text: 'first' }, { type: Reply, text: 'first done' }, { type: Prompt, text: 'second' }, { type: Reply, text: 'second done' }] })
  await tested.raise.beforeMail(MAIL as never)
  await tested.settle()
  const [first] = await (await sessions.current.context()).turns()
  const end = (await first!.messages()).at(-1) as { id: string; text: string }
  expect(end.text).toBe('first done')
  const forks = tested.calls.flatMap(({ call, args }) => (call === 'cmod.call' && (args[0] as { method: string }).method === 'cmod:start' ? [(args[0] as { input: { fork?: { source: string; at?: string } } }).input.fork] : []))
  expect(forks).toEqual([{ source: 'test-session', at: end.id }])
})

test('more mail from the same agent reaches the running child working on its first mail', async () => {
  const { tested } = await branched()
  const first = (await tested.raise.beforeMail(MAIL as never)) as { session: SessionId }
  expect(await tested.raise.beforeMail({ ...MAIL, id: 8, text: 'Also bump the version.' } as never)).toEqual(first)
  expect((await (await sessions.get(first.session)).mail()).map((mail) => [mail.text, mail.via])).toEqual([
    [MAIL.text, [SessionId.parse('test-session')]],
    ['Also bump the version.', [SessionId.parse('test-session')]],
  ])
})

test('a reply to the mail a running branch sent as its branched session reaches that branch, even one started before a restart', async () => {
  records({ 'test-session': { agent: AGENT }, child: { forkedFrom: SessionId.parse('test-session'), agent: AGENT } })
  const { tested } = await branched({
    sessions: [{ id: 'child', isRunning: true, metadata: { totalrecall: { memory: 'user', history: 'branched' } } }],
    mail: [{ id: 3, session: SessionId.parse('reviewer'), from: SessionId.parse('test-session'), sender: SessionId.parse('child'), text: 'Which notes?' }],
  })
  expect(await tested.raise.beforeMail({ ...MAIL, from: 'reviewer', fromTitle: 'reviewer', replyTo: 3, text: 'The 0.7 notes.' } as never)).toEqual({ session: SessionId.parse('child') })
})

test('a reply to a mail the branched session sent itself runs in that session', async () => {
  const { tested } = await branched({ mail: [{ id: 3, session: SessionId.parse('reviewer'), from: SessionId.parse('test-session'), text: 'Which notes?' }] })
  expect(await tested.raise.beforeMail({ ...MAIL, replyTo: 3, text: 'The 0.7 notes.' } as never)).toBeUndefined()
})

test('a reply to a mail the branched session sent itself joins its running turn as a note', async () => {
  const { tested } = await branched({ mail: [{ id: 3, session: SessionId.parse('reviewer'), from: SessionId.parse('test-session'), text: 'Which notes?' }] })
  await tested.add({ type: Prompt, text: 'Ask reviewer which notes ship' })
  expect(await tested.raise.beforeMail({ ...MAIL, replyTo: 3, text: 'The 0.7 notes.' } as never)).toEqual({ type: Note })
})

test('mail with no reply link from an agent the branched session wrote to in its running turn joins that turn as a note, so a long turn never leaves it waiting', async () => {
  const { tested } = await branched()
  await tested.add({ type: Prompt, text: 'Ask reviewer which notes ship' })
  setSystemTime(new Date('2026-01-01T00:00:10.000Z'))
  await tested.raise.beforeSend({ session: SessionId.parse('reviewer'), to: SessionId.parse('reviewer'), from: SessionId.parse('test-session'), text: 'Which notes?' } as never)
  expect(await tested.raise.beforeMail({ ...MAIL, text: 'The 0.7 notes.' } as never)).toEqual({ type: Note })
})

test('mail with no reply link from an agent the branched session wrote to in an earlier turn goes to a branch', async () => {
  const { tested } = await branched()
  await tested.add({ type: Prompt, text: 'Ask reviewer which notes ship' })
  await tested.raise.beforeSend({ session: SessionId.parse('reviewer'), to: SessionId.parse('reviewer'), from: SessionId.parse('test-session'), text: 'Which notes?' } as never)
  await tested.endTurn()
  await tested.add({ type: Prompt, text: 'Now the changelog' })
  expect(await tested.raise.beforeMail({ ...MAIL, text: 'The 0.7 notes.' } as never)).toMatchObject({ session: expect.any(String) })
})

test('a reply to a branch that went to sleep before a reload resumes that branch instead of forking a new one', async () => {
  const { tested } = await branched({
    stored: documents({ reviewer: 'child' }),
    sessions: [{ id: 'child', isRunning: false, metadata: { totalrecall: { memory: 'user', history: 'branched' } } }],
    mail: [{ id: 3, session: SessionId.parse('reviewer'), from: SessionId.parse('test-session'), sender: SessionId.parse('child'), text: 'Shipped.' }],
  })
  expect(await tested.raise.beforeMail({ ...MAIL, replyTo: 3, text: 'Now the changelog.' } as never)).toEqual({ session: SessionId.parse('child') })
  expect(starts(tested)).toBe(0)
})

test('a prompt reaches its conversation’s branch with no call to cmod, which wakes the branch as it delivers, so a slow cmod never forks a second branch', async () => {
  const { tested } = await branched({ sessions: [{ id: 'reviewer', isRunning: true }] })
  const first = (await tested.raise.beforeMail(MAIL as never)) as { session: SessionId }
  await tested.settle()
  const calls = tested.calls.length
  expect(await tested.raise.beforeMail({ ...MAIL, id: 8, text: 'Also bump the version.' } as never)).toEqual(first)
  expect(tested.calls.slice(calls).filter(({ call, args }) => call === 'cmod.call' && ['cmod:act', 'cmod:start', 'cmod:session'].includes((args[0] as { method: string }).method))).toEqual([])
})

test('the next mail from an agent whose branch ended reaches that same branch, woken', async () => {
  const { tested } = await branched()
  const first = (await tested.raise.beforeMail(MAIL as never)) as { session: SessionId }
  await tested.settle()
  await (await sessions.get(first.session)).end()
  expect(await tested.raise.beforeMail({ ...MAIL, id: 8, text: 'Also bump the version.' } as never)).toEqual(first)
  expect(starts(tested)).toBe(1)
})

const startingWith = (start: (id: string) => Promise<unknown>): { asked: string[]; restore: () => void } => {
  const real = sessions.start
  const asked: string[] = []
  sessions.start = (async ({ id }: { id: string }) => {
    asked.push(id)
    return start(id)
  }) as never
  return { asked, restore: () => (sessions.start = real) }
}

test('mail goes on to its new branch while the branch still starts, so no later mail waits, and more mail from that agent gets the same branch', async () => {
  const { tested } = await branched()
  const { asked, restore } = startingWith(() => new Promise(() => undefined))
  try {
    const first = await tested.raise.beforeMail(MAIL as never)
    expect(await tested.raise.beforeMail({ ...MAIL, id: 8, text: 'Also bump the version.' } as never)).toEqual(first)
    const shop = await tested.raise.beforeMail({ ...MAIL, id: 9, from: 'shop', fromTitle: 'shop' } as never)
    await tested.settle()
    expect([first, shop]).toEqual(asked.map((id) => ({ session: SessionId.parse(id) })))
    expect(asked).toHaveLength(2)
  } finally {
    restore()
  }
})

test('a branch that fails to start is logged, and the next mail from that agent starts another', async () => {
  const { tested } = await branched()
  const { asked, restore } = startingWith(async () => Promise.reject(new Error('the computer has no room')))
  try {
    const first = await tested.raise.beforeMail(MAIL as never)
    await tested.settle()
    expect(tested.shown.debug.join('\n')).toContain('the computer has no room')
    expect(await tested.raise.beforeMail({ ...MAIL, id: 8 } as never)).not.toEqual(first)
    await tested.settle()
    expect(asked).toHaveLength(2)
  } finally {
    restore()
  }
})

test('mail from another agent gets a branch of its own', async () => {
  const { tested, stored } = await branched({ sessions: [{ id: 'php', agent: 'ag_php', isRunning: true }, { id: 'shop', agent: 'ag_shop', isRunning: true }] })
  const php = (await tested.raise.beforeMail({ ...MAIL, from: 'php', fromTitle: 'php' } as never)) as { session: SessionId }
  const shop = (await tested.raise.beforeMail({ ...MAIL, id: 8, from: 'shop', fromTitle: 'shop' } as never)) as { session: SessionId }
  await tested.settle()
  expect(shop.session).not.toBe(php.session)
  expect(stored.holders()).toEqual({ ag_php: String(php.session), ag_shop: String(shop.session) })
})

test('mail from a worker an agent started reaches the branch working for that agent', async () => {
  const { tested } = await branched({ sessions: [{ id: 'php', agent: 'ag_php', isRunning: true }, { id: 'php-worker', agent: 'ag_worker', parent: 'php', isRunning: true }] })
  const php = await tested.raise.beforeMail({ ...MAIL, from: 'php', fromTitle: 'php' } as never)
  expect(await tested.raise.beforeMail({ ...MAIL, id: 8, from: 'php-worker', fromTitle: 'php worker' } as never)).toEqual(php)
})

const lookups = (tested: TestedMod<TotalrecallState, readonly FakeProvider[]>, session: string): number =>
  tested.calls.filter(({ call, args }) => call === 'cmod.call' && (args[0] as { method: string }).method === 'cmod:session' && (args[0] as { input?: { session?: string } }).input?.session === session).length

test('a branched session asks cmod about each sender once, so its later mail routes without waiting on cmod', async () => {
  const { tested } = await branched({ sessions: [{ id: 'php', agent: 'ag_php', isRunning: true }, { id: 'php-worker', agent: 'ag_worker', parent: 'php', isRunning: true }] })
  const first = await tested.raise.beforeMail({ ...MAIL, from: 'php-worker', fromTitle: 'php worker' } as never)
  expect(await tested.raise.beforeMail({ ...MAIL, id: 8, from: 'php-worker', fromTitle: 'php worker' } as never)).toEqual(first)
  expect([lookups(tested, 'php-worker'), lookups(tested, 'php')]).toEqual([1, 1])
})

test('two posts by a person and one by an agent in one Board thread, sent together, start one branch, and an unblock in that thread reaches it', async () => {
  const { tested } = await branched()
  const answers = await Promise.all([posted(8, 'php-1', 'Is this past due?'), posted(9, 'php-1', 'Answer me.'), posted(10, 'php-1', 'Rev 2 is up.', { profile: 'php' })].map((mail) => tested.raise.beforeMail(mail)))
  await tested.settle()
  expect(answers[0]).toEqual({ session: expect.any(String) })
  expect([...answers, await tested.raise.beforeMail(unblocked(11, 'php-1'))]).toEqual(Array(4).fill(answers[0]))
  expect(starts(tested)).toBe(1)
})

const sessionOf = (answer: unknown): string => (answer as { session: string }).session

test('posts in two threads of one channel, sent together, start one branch, which is never the branch that answers their author’s mail', async () => {
  const { tested, stored } = await branched({ sessions: [{ id: 'php', agent: 'ag_php', isRunning: true }] })
  const mailed = await tested.raise.beforeMail({ ...MAIL, from: 'php', fromTitle: 'php' } as never)
  const [first, second] = await Promise.all([posted(8, 'php-1', 'Rev 2 is up.', { profile: 'php' }), posted(9, 'php-2', 'Rev 5 is up.', { profile: 'php' })].map((mail) => tested.raise.beforeMail(mail)))
  await tested.settle()
  expect(second).toEqual(first)
  expect(sessionOf(first)).not.toBe(sessionOf(mailed))
  expect(starts(tested)).toBe(2)
  expect(stored.holders()).toEqual({ ag_php: sessionOf(mailed), '#php': sessionOf(first), 'php-1': sessionOf(first), 'php-2': sessionOf(first) })
})

test('posts in two channels start two branches', async () => {
  const { tested } = await branched()
  const php = await tested.raise.beforeMail(posted(8, 'php-1', 'Is this past due?'))
  const shop = await tested.raise.beforeMail(posted(9, 'shop-1', 'Is this past due?'))
  await tested.settle()
  expect(sessionOf(shop)).not.toBe(sessionOf(php))
  expect(starts(tested)).toBe(2)
})

test('a post in a free thread of a channel whose branch ended reaches that same branch, woken', async () => {
  const { tested } = await branched()
  const first = (await tested.raise.beforeMail(posted(8, 'php-1', 'Is this past due?'))) as { session: SessionId }
  await tested.settle()
  await (await sessions.get(first.session)).end()
  expect(await tested.raise.beforeMail(posted(9, 'php-2', 'And this one?'))).toEqual(first)
  expect(starts(tested)).toBe(1)
})

test('a second post in a channel goes to its branch while that branch still starts', async () => {
  const { tested } = await branched()
  const { asked, restore } = startingWith(() => new Promise(() => undefined))
  try {
    const first = await tested.raise.beforeMail(posted(8, 'php-1', 'Is this past due?'))
    await tested.settle()
    expect(await tested.raise.beforeMail(posted(9, 'php-2', 'And this one?'))).toEqual(first)
    expect(asked).toEqual([sessionOf(first)])
  } finally {
    restore()
  }
})

test('a branch that fails to start gives up its channel, and the next post there starts another', async () => {
  const { tested, stored } = await branched()
  const { asked, restore } = startingWith(async () => Promise.reject(new Error('the computer has no room')))
  try {
    await tested.raise.beforeMail(posted(8, 'php-1', 'Is this past due?'))
    await tested.settle()
    expect(stored.holders()).toEqual({})
    await tested.raise.beforeMail(posted(9, 'php-2', 'And this one?'))
    await tested.settle()
    expect(asked).toHaveLength(2)
  } finally {
    restore()
  }
})

test('three threads of one channel that three branches held before are answered by one new branch', async () => {
  const { tested } = await branched({ stored: documents({ 'php-1': 'one', 'php-2': 'two', 'php-3': 'three' }) })
  const answers = await Promise.all(['php-1', 'php-2', 'php-3'].map((thread, k) => tested.raise.beforeMail(posted(8 + k, thread, 'Is this past due?'))))
  await tested.settle()
  expect(new Set(answers.map(sessionOf)).size).toBe(1)
  expect(['one', 'two', 'three']).not.toContain(sessionOf(answers[0]))
  expect(starts(tested)).toBe(1)
})

test('a task’s report stays the prompt cmod sends, so it starts a turn in the branched session that started the task, idle or at work', async () => {
  const { tested } = await branched()
  const report = { ...MAIL, from: 'child', task: 'child', text: 'Task child (Ship the release notes) [answered]:\nShipped.' } as never
  expect(await tested.raise.beforeMail(report)).toBeUndefined()
  await tested.add({ type: Prompt, text: 'What ships next?' })
  expect(await tested.raise.beforeMail(report)).toBeUndefined()
})

test('a note no agent sent, such as cmod’s bounce, stays in the branched session and starts no branch', async () => {
  const { tested } = await branched()
  expect(await tested.raise.beforeMail({ ...MAIL, from: null, fromTitle: null, type: Note, text: 'Mail 27563 to session reviewer bounced: its connection closed.' } as never)).toBeUndefined()
  expect(tested.calls.filter(({ call, args }) => call === 'cmod.call' && (args[0] as { method: string }).method === 'cmod:start')).toEqual([])
})

test('a branched session keeps the mail its own branch sends it, which comes from the session itself', async () => {
  const { tested } = await branched()
  const { session: child } = (await tested.raise.beforeMail(MAIL as never)) as { session: string }
  expect(await tested.raise.beforeMail({ ...MAIL, id: 8, from: 'test-session', sender: child, text: 'Which notes?' } as never)).toBeUndefined()
})

test('a branched session keeps the mail its own running worker sends it', async () => {
  const { tested } = await branched({ sessions: [{ id: 'worker', parent: 'test-session', isRunning: true }] })
  expect(await tested.raise.beforeMail({ ...MAIL, id: 8, from: 'worker', text: 'Which notes?' } as never)).toBeUndefined()
})

test('a linear session takes its mail itself', async () => {
  const { tested } = setup({ status: 'running' })
  await tested.type('/totalrecall linear')
  expect(await tested.raise.beforeMail(MAIL as never)).toBeUndefined()
})

test('a branch leaves its mail as written, as cmod sends it from its agent', async () => {
  const { tested } = setup({ branchOf: 'source' })
  await tested.type('/totalrecall branched')
  expect(await tested.raise.beforeSend({ session: SessionId.parse('reviewer'), text: 'Shipped.' })).toBeUndefined()
})

test('a reply asks cmod once for the mail it answers, so routing it waits on one lookup', async () => {
  const { tested } = await branched({ sessions: [{ id: 'reviewer', isRunning: true }], mail: [{ id: 3, session: SessionId.parse('reviewer'), from: SessionId.parse('test-session'), text: 'Which notes?' }] })
  const calls = tested.calls.length
  await tested.raise.beforeMail({ ...MAIL, replyTo: 3, text: 'The 0.7 notes.' } as never)
  const methods = tested.calls.slice(calls).flatMap(({ call, args }) => (call === 'cmod.call' ? [(args[0] as { method: string; input?: { id?: number } }).method + (JSON.stringify((args[0] as { input?: unknown }).input ?? '').includes('"id":3') ? ':3' : '')] : []))
  expect(methods.filter((method) => method.endsWith(':3'))).toHaveLength(1)
})

test('a post reaches its channel’s branch while cmod answers nothing about who works where, and the thread is given to that branch once it does', async () => {
  const { tested, stored } = await branched({ stored: documents({ '#php': 'one' }) })
  const { get } = stored.methods
  const answers = Promise.withResolvers<void>()
  stored.methods.get = async (...asked) => answers.promise.then(() => get(...asked))
  expect(await tested.raise.beforeMail(posted(8, 'php-1', 'Is this past due?'))).toEqual({ session: SessionId.parse('one') })
  expect(stored.holders()).toEqual({ '#php': 'one' })
  answers.resolve()
  await tested.settle()
  expect(stored.holders()).toEqual({ '#php': 'one', 'php-1': 'one' })
})

test('a branch’s channel is stored before the branch starts', async () => {
  const { tested, stored } = await branched()
  const { put } = stored.methods
  const answers = Promise.withResolvers<void>()
  stored.methods.put = async (...asked) => answers.promise.then(() => put(...asked))
  const branch = await tested.raise.beforeMail(posted(8, 'php-1', 'Is this past due?'))
  await tested.settle()
  expect(starts(tested)).toBe(0)
  answers.resolve()
  await tested.settle()
  expect(starts(tested)).toBe(1)
  expect(stored.holders()).toEqual({ '#php': sessionOf(branch), 'php-1': sessionOf(branch) })
})

test('a holder cmod does not store is logged, and the message still reaches its branch', async () => {
  const { tested, stored } = await branched({ stored: documents({ '#php': 'one' }) })
  stored.methods.put = async () => Promise.reject(new Error('the disk is full'))
  expect(await tested.raise.beforeMail(posted(8, 'php-1', 'Is this past due?'))).toEqual({ session: SessionId.parse('one') })
  await tested.settle()
  expect(tested.shown.debug.join('\n')).toContain('did not store which session works on php-1: the disk is full')
})

const WAITING = { pid: 4343, startedAt: '2025-12-31T00:00:00.000Z', status: 'waiting', hasBackgroundWork: false }
const RUNNING = { ...WAITING, status: 'running' }

const LOST = 'lost'
const CAUGHT_UP = 'caught up'
const following = (id: string, first: object | undefined) => {
  let now = first
  const changes = new Set<ReturnType<typeof Promise.withResolvers<string>>>()
  const followed = Promise.withResolvers<void>()
  async function* subscribe() {
    followed.resolve()
    let next = Promise.withResolvers<string>()
    changes.add(next)
    yield { kind: 'snapshot', session: { process: now } }
    for (;;) {
      const part = await next.promise
      changes.delete(next)
      next = Promise.withResolvers<string>()
      changes.add(next)
      if (part === LOST) throw new Error('cmod answered 502.')
      yield part === CAUGHT_UP ? { kind: 'change', part: 'status' } : { kind: 'change', part, ...(part === 'status' ? { status: { process: now } } : {}) }
    }
  }
  records({ [id]: { get process() { return now }, subscribe } })
  const change = (process: object, part = 'status'): void => {
    now = process
    for (const each of changes) each.resolve(part)
  }
  return { change, followed: followed.promise }
}

const withBranch = async (process: object, given: { stored?: Documents; mail?: object[] } = {}) => {
  const { change, followed } = following('one', process)
  const { tested } = await branched({ stored: documents({ '#php': 'one' }), sessions: [{ id: 'one', forkedFrom: 'test-session', isRunning: true }], ...given })
  await followed
  await tested.settle()
  return { tested, tell: async (now: object, part?: string) => (change(now, part), tested.settle()) }
}

test.each([
  ['stood at a question before the mod started', WAITING, undefined],
  ['comes to a question later', RUNNING, WAITING],
])('two posts sent together in a channel whose branch %s start one new branch, which has the channel', async (_, before, after) => {
  const stored = documents({ '#php': 'one', 'php-1': 'one' })
  const { tested, tell } = await withBranch(before, { stored })
  if (after !== undefined) await tell(after)
  const [first, second] = await Promise.all([posted(8, 'php-1', 'Is this past due?'), posted(9, 'php-2', 'Answer me.')].map((mail) => tested.raise.beforeMail(mail)))
  await tested.settle()
  expect(sessionOf(first)).not.toBe('one')
  expect(second).toEqual(first)
  expect(starts(tested)).toBe(1)
  expect(stored.holders()).toEqual({ '#php': sessionOf(first), 'php-1': sessionOf(first), 'php-2': sessionOf(first) })
})

test('a branch whose status changes 20 times is not read again, and gives way at its question', async () => {
  const { tested, tell } = await withBranch(RUNNING)
  const { get } = sessions
  const read: string[] = []
  sessions.get = ((id: SessionId) => (read.push(String(id)), get.call(sessions, id))) as typeof sessions.get
  for (let change = 1; change <= 20; change += 1) await tell(change % 2 === 0 ? WAITING : RUNNING)
  expect(read).toEqual([])
  expect(sessionOf(await tested.raise.beforeMail(posted(8, 'php-1', 'Is this past due?')))).not.toBe('one')
})

test.each(['status', 'running', CAUGHT_UP])('a branch whose question was answered gets the next post in its channel, heard as its change: %s', async (part) => {
  const { tested, tell } = await withBranch(WAITING)
  await tell(RUNNING, part)
  expect(await tested.raise.beforeMail(posted(8, 'php-1', 'Is this past due?'))).toEqual({ session: SessionId.parse('one') })
  expect(starts(tested)).toBe(0)
})

test('a branch that comes to a question while cmod answers nothing gives way once cmod answers again', async () => {
  const { tested, tell } = await withBranch(RUNNING)
  const rests: (() => unknown)[] = []
  tested.fakes.clock.after = ((ms: number, fire: () => unknown) => {
    const timer = ms < 1000 ? setTimeout(fire, ms) : undefined
    if (ms === 1000) rests.push(fire)
    return { cancel: () => clearTimeout(timer) }
  }) as never
  await tell(WAITING, LOST)
  expect(rests).toHaveLength(1)
  rests[0]!()
  await tested.settle()
  expect(sessionOf(await tested.raise.beforeMail(posted(8, 'php-1', 'Is this past due?')))).not.toBe('one')
})

test('a reply to a mail a branch sent goes to a new branch while that branch stands at a question', async () => {
  const { tested } = await withBranch(WAITING, { mail: [{ id: 3, session: SessionId.parse('reviewer'), from: SessionId.parse('test-session'), sender: SessionId.parse('one'), text: 'Which notes?' }] })
  const answer = await tested.raise.beforeMail({ ...MAIL, from: 'reviewer', fromTitle: 'reviewer', replyTo: 3, text: 'The 0.7 notes.' } as never)
  expect(answer).toEqual({ session: expect.any(String) })
  expect(sessionOf(answer)).not.toBe('one')
})

test('a note for a branch that stands at a question stays in the branched session', async () => {
  const { tested } = await withBranch(WAITING)
  expect(await tested.raise.beforeMail({ ...(posted(8, 'php-1', 'Rev 2 is up.') as object), type: 'note' } as never)).toBeUndefined()
  expect(starts(tested)).toBe(0)
})

test('the branched session keeps the mail of its own branch that stands at a question', async () => {
  const { tested } = await withBranch(WAITING)
  expect(await tested.raise.beforeMail({ ...MAIL, from: 'one', fromTitle: 'one' } as never)).toBeUndefined()
})

const mainAtWork = async (process: object = RUNNING) => {
  const { change, followed } = following('test-session', process)
  const stored = documents({ '#php': 'one', 'php-1': 'test-session', 'php-2': 'test-session' })
  const { tested } = await branched({ stored, sessions: [{ id: 'one', forkedFrom: 'test-session', isRunning: true }], messages: [{ type: Prompt, text: 'Review php-1' }] })
  await followed
  await tested.settle()
  return { tested, stored, tell: async (now: object) => (change(now), tested.settle()) }
}
const TO_ONE = { session: SessionId.parse('one') }

test.each([['came to a question', RUNNING, WAITING], ['stood at a question before the mod started', WAITING, undefined]])('a post in a thread the main session wrote in during its open turn goes to its channel’s branch once the main session %s', async (_, main, after) => {
  const { tested, stored, tell } = await mainAtWork(main)
  if (after !== undefined) await tell(after)
  expect(await tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 is up.'))).toEqual(TO_ONE)
  await tested.settle()
  expect(stored.holders()['php-1']).toBe('one')
})

test('a post in a thread the main session wrote in during its open turn joins that turn as a note while the main session works', async () => {
  const { tested } = await mainAtWork()
  expect(await tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 is up.'))).toEqual({ type: Note })
})

test('after the answer to its question the main session gets the posts of the threads it still holds, and not of the one a branch took', async () => {
  const { tested, stored, tell } = await mainAtWork()
  await tell(WAITING)
  const [found] = (await stored.methods.all('', { prefix: `${AGENT}/php-1` }))
  await stored.methods.put('', { id: found!.id, base: found!.revision, body: { holder: 'one' } })
  await tell(RUNNING)
  expect(await tested.raise.beforeMail(posted(8, 'php-2', 'Rev 2 is up.'))).toEqual({ type: Note })
  expect(await tested.raise.beforeMail(posted(9, 'php-1', 'Rev 2 is up.'))).toEqual(TO_ONE)
})
