import { afterEach, expect, setSystemTime, test } from 'bun:test'
import { fs, Note, Prompt, SessionId, sessions, type Turn } from '../node_modules/@cmodjs/core/mod.js'
import { claudeCodeOf } from '../node_modules/@cmodjs/core/testing/claude-code.js'
import { AGENT, branched, branchOf, channelOf, cleanUp, documents, posted, records, setup, starts } from './kit.js'

afterEach(cleanUp)

const BOARD = {
  name: 'cmod/Board',
  mod: 'cmod',
  program: 'cmod',
  methods: { thread: async (_session: string, id: string) => ({ message: { id, channel: channelOf(id), labels: {} }, replies: [], cursor: '' }) },
}

type Tested = Awaited<ReturnType<typeof branchOf>>

const callIn = async (tested: Tested, session: string, method: string, ...args: unknown[]): Promise<unknown> =>
  (await (tested.providers as unknown as { ask(event: string, payload: object): Promise<unknown[]> }[])[1]!.ask('Call', { session, method, args }))[0]

const ANSWER = 'cmod:reply'
const methodsOf = (tested: Tested): string[] => tested.calls.flatMap(({ call, args }) => (call === 'cmod.call' ? [(args[0] as { method: string }).method] : []))
const isAsked = async (tested: Tested, session: string, method: string, ...args: unknown[]): Promise<boolean> => {
  const answers = (): number => methodsOf(tested).filter((each) => each === ANSWER).length
  const before = answers()
  await callIn(tested, session, method, ...args)
  return answers() > before
}

const agent = (given: Parameters<typeof branched>[0] = {}) => {
  const sessions = (given.sessions ?? []).map((each) => ({ forkedFrom: 'test-session', agent: AGENT, ...each }))
  const shared = { stored: documents(), providers: [BOARD], ...given, sessions }
  const running = new Map<string, Promise<Tested>>()
  const sessionOf = (id: string): Promise<Tested> => {
    const others = sessions.filter((each) => (each as { id?: string }).id !== id)
    const found = running.get(id) ?? (id === 'test-session' ? branched(shared).then(({ tested }) => tested) : branchOf('test-session', id, { ...shared, sessions: others }))
    running.set(id, found)
    return found
  }
  const asked = async (session: string, method: string, ...args: unknown[]): Promise<unknown> => callIn(await sessionOf(session), session, method, ...args)
  return { stored: shared.stored, sessionOf, main: () => sessionOf('test-session'), asked, holders: shared.stored.holders }
}

const REFUSED = { refuse: expect.stringContaining('works on #') }

test('a Board post in a thread the branched session wrote in during its running turn joins that turn as a note', async () => {
  const { main, asked } = agent()
  const tested = await main()
  await tested.add({ type: Prompt, text: 'Review php-1' })
  expect(await asked('test-session', 'reply', 'php-1', { text: 'NOT ACCEPTED, one gap.' })).toBeUndefined()
  expect(await tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 closes the gap.', { profile: 'php' }))).toEqual({ type: Note })
})

const turnQuestions = (tested: Awaited<ReturnType<typeof branched>>['tested']): number =>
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
  const { tested } = await branched({ stored: documents({ 'php-1': 'test-session' }) })
  await tested.add({ type: Prompt, text: 'Review php-1' })
  await answering(() => new Promise(() => undefined), async () => {
    expect(await tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 closes the gap.'))).toEqual({ type: Note })
  })
})

test('a session that loads its plugins in the middle of a turn asks cmod for that turn once, and hears its end', async () => {
  const { tested } = await branched({ messages: [{ type: Prompt, text: 'Review php-1' }], stored: documents({ 'php-1': 'test-session' }) })
  const before = turnQuestions(tested)
  expect(await tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 closes the gap.'))).toEqual({ type: Note })
  expect(await tested.raise.beforeMail(posted(9, 'php-1', 'Rev 3 as well.'))).toEqual({ type: Note })
  expect(turnQuestions(tested)).toBe(before + 1)
  await tested.endTurn()
  expect(await tested.raise.beforeMail(posted(10, 'php-1', 'Rev 4 is up.'))).toMatchObject({ session: expect.any(String) })
})

test('a post joins a turn that starts while cmod still answers that none is open', async () => {
  const { tested } = await branched({ stored: documents({ 'php-1': 'test-session' }) })
  const [isAsked, answer] = [Promise.withResolvers<void>(), Promise.withResolvers<undefined>()]
  await answering(() => (isAsked.resolve(), answer.promise), async () => {
    const waiting = tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 closes the gap.'))
    await isAsked.promise
    await tested.add({ type: Prompt, text: 'Review php-1' })
    answer.resolve(undefined)
    expect(await waiting).toEqual({ type: Note })
  })
})

test('a thread a branch works on stays with it: the branched session’s write there is refused, and the next post reaches the branch', async () => {
  const { main, asked } = agent()
  const tested = await main()
  const branch = (await tested.raise.beforeMail(posted(8, 'php-1', 'Is this past due?'))) as { session: SessionId }
  await tested.add({ type: Prompt, text: 'Review php-1' })
  expect(await asked('test-session', 'reply', 'php-1', { text: 'Yes.' })).toEqual({ refuse: `another branch of you works on #php-1. Hand it your words: cmod sessions send ${branch.session} "<your words>"` })
  expect(await tested.raise.beforeMail(posted(9, 'php-1', 'Answer me.'))).toEqual(branch)
})

test('the branched session gives up its threads when its turn ends, so the next post there goes to a new branch', async () => {
  const { main, asked, holders } = agent()
  const tested = await main()
  await tested.add({ type: Prompt, text: 'Review php-1' })
  await asked('test-session', 'reply', 'php-1', { text: 'NOT ACCEPTED, one gap.' })
  await tested.endTurn()
  await tested.settle()
  expect(holders()).toEqual({})
  expect(await tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 closes the gap.'))).toEqual({ session: expect.any(String) })
})

test('a branched session that restarts while it holds a thread sends the next post there to a new branch, which takes the thread', async () => {
  const { main, holders } = agent({ stored: documents({ 'php-1': 'test-session', 'php-2': 'one' }) })
  const tested = await main()
  const { session: branch } = (await tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 closes the gap.'))) as { session: string }
  await tested.settle()
  expect(starts(tested)).toBe(1)
  expect(holders()).toEqual({ '#php': branch, 'php-1': branch, 'php-2': 'one' })
  expect(branch).not.toBe('test-session')
})

test('one of two branches that write in a free thread at once gets it, and the other’s verdict there is refused', async () => {
  const { asked, holders } = agent({ sessions: ['one', 'two'].map((id) => ({ id, isRunning: true })) })
  const verdict = { set: { verdict: 'accepted' } }
  const answers = await Promise.all([asked('one', 'label', 'php-1', verdict), asked('two', 'label', 'php-1', verdict)])
  const holder = holders()['php-1']
  expect(answers).toEqual(holder === 'one' ? [undefined, REFUSED] : [REFUSED, undefined])
})

type Asked = Awaited<ReturnType<typeof agent>>['asked']

const read = (asked: Asked, session: string): Promise<unknown> => asked(session, 'thread', 'php-1')

const labelThenReply = async (asked: Asked, session: string): Promise<unknown[]> => [
  await asked(session, 'label', 'php-1', { set: { verdict: 'rejected' } }),
  await asked(session, 'reply', 'php-1', { text: 'NOT ACCEPTED any more.' }),
]

const heldBy = (one: object) =>
  agent({ sessions: [{ id: 'one', ...one }, { id: 'two', isRunning: true }, { id: 'three', isRunning: true }], stored: documents({ 'php-1': 'one' }) })

const ENDED = { isRunning: false }
const READ_FIRST = { refuse: 'Another branch of you worked on #php-1. Read it with cmod board read php-1, and it is yours. Then write what it still lacks.' }
const HAND_OVER = { refuse: 'another branch of you works on #php-1. Hand it your words: cmod sessions send one "<your words>"' }

const IDLE = { isRunning: true, process: { pid: 4343, startedAt: '2025-12-31T00:00:00.000Z', status: 'ready', hasBackgroundWork: false } }

test.each([['an ended branch', ENDED], ['a branch that stays open after its turn', IDLE]])('a label and a reply in the thread of %s are both refused until the branch that writes them reads the thread', async (_, one) => {
  const { asked } = heldBy(one)
  expect(await labelThenReply(asked, 'two')).toEqual([READ_FIRST, READ_FIRST])
  expect(await read(asked, 'two')).toBeUndefined()
  expect(await labelThenReply(asked, 'two')).toEqual([undefined, undefined])
})

test('the thread of a branch that stays open for its background work stays with it, also after a read', async () => {
  const { asked } = heldBy({ ...IDLE, process: { ...IDLE.process, hasBackgroundWork: true } })
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
  await read(asked, 'two')
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
})

const [BEFORE, SINCE] = ['2025-12-31T23:00:00.000Z', '2026-01-01T00:01:00.000Z']
const mailOf = (thread: string, fields: object = { deliveredAt: SINCE }) => ({ ...(posted(8, thread, 'Is this past due?') as object), session: 'one', context: { tasks: [thread] }, ...fields })
const atWork = ({ prompt = 'Look at shop-1', mail = [], hasBackgroundWork = false }: { prompt?: string; mail?: object[]; hasBackgroundWork?: boolean } = {}) =>
  agent({
    sessions: [{ id: 'one', isRunning: true, process: { ...IDLE.process, status: 'running', hasBackgroundWork }, messages: [{ type: Prompt, text: prompt }] }, { id: 'two', isRunning: true }],
    stored: documents({ 'php-1': 'one' }, BEFORE),
    mail,
  })

test.each([
  ['two', 'nothing in it', []],
  ['test-session', 'nothing in it', []],
  ['two', 'only a mail from before it', [mailOf('php-1', { deliveredAt: BEFORE }), mailOf('shop-1')]],
  ['two', 'only a mail that never reached it', [mailOf('php-1', { failure: 'refused' }), mailOf('php-1', { discarded: 'twice' })]],
  ['two', 'only a mail it sent', [mailOf('php-1', { session: 'three', from: 'one' })]],
])('a thread whose branch is in a turn about something else goes to %s once it reads the thread, with %s about the thread, and the branch’s next write there is refused', async (writer, _, mail) => {
  const { asked, holders } = atWork({ mail })
  expect(await labelThenReply(asked, writer)).toEqual([READ_FIRST, READ_FIRST])
  expect(await read(asked, writer)).toBeUndefined()
  expect(await labelThenReply(asked, writer)).toEqual([undefined, undefined])
  expect(holders()['php-1']).toBe(writer)
  expect(await asked('one', 'reply', 'php-1', { text: 'I go on.' })).toEqual(REFUSED)
})

test.each([
  ['whose prompt names the thread', { prompt: 'Look at php-1' }],
  ['that got a mail of the thread since it opened', { mail: [mailOf('php-1')] }],
  ['with a mail of the thread on its way', { mail: [mailOf('php-1', {})] }],
  ['with background work', { hasBackgroundWork: true }],
])('a thread stays with its branch in a turn %s, also after a read', async (_, one) => {
  const { asked } = atWork(one)
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
  await read(asked, 'two')
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
})

test.each(['turn', 'mail'])('a branch whose %s cmod does not answer for keeps its thread, also after a read', async (question) => {
  const { asked, sessionOf } = atWork()
  await sessionOf('two')
  records({ one: { [question]: async () => Promise.reject(new Error('cmod does not answer')) } })
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
  await read(asked, 'two')
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
})

test('a branch that took a thread in an earlier turn and writes there again in this one keeps it, also after a read', async () => {
  const { asked, sessionOf } = atWork()
  await (await sessionOf('one')).add({ type: Prompt, text: 'Look at shop-1' })
  setSystemTime(new Date(SINCE))
  expect(await asked('one', 'reply', 'php-1', { text: 'This one waits on the shop.' })).toBeUndefined()
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
  await read(asked, 'two')
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
})

test('a branch stores its write in its own thread once a turn, and a read of it never', async () => {
  const { stored, asked, sessionOf } = atWork()
  await (await sessionOf('one')).add({ type: Prompt, text: 'Look at shop-1' })
  setSystemTime(new Date(SINCE))
  let writes = 0
  const { put } = stored.methods
  stored.methods.put = async (...given) => ((writes += 1), put(...given))
  await read(asked, 'one')
  expect(writes).toBe(0)
  await labelThenReply(asked, 'one')
  expect(writes).toBe(1)
})

const WAITING = { isRunning: true, process: { pid: 4343, startedAt: '2025-12-31T00:00:00.000Z', status: 'waiting', hasBackgroundWork: false } }

test.each(['two', 'test-session'])('a thread whose branch stands at a question goes to %s once it reads the thread, and the branch’s next write there is refused after the answer', async (writer) => {
  const { asked, holders } = heldBy(WAITING)
  expect(await labelThenReply(asked, writer)).toEqual([READ_FIRST, READ_FIRST])
  expect(await read(asked, writer)).toBeUndefined()
  expect(await labelThenReply(asked, writer)).toEqual([undefined, undefined])
  expect(holders()['php-1']).toBe(writer)
  expect(await asked('one', 'reply', 'php-1', { text: 'I go on.' })).toEqual(REFUSED)
})

test('a branch takes the thread of a main session that stands at a question by reading it', async () => {
  const { asked, holders } = agent({ sessions: [{ id: 'one', isRunning: true }], stored: documents({ 'php-1': 'test-session' }) })
  records({ 'test-session': { ...WAITING, agent: AGENT } })
  expect(await labelThenReply(asked, 'one')).toEqual([READ_FIRST, READ_FIRST])
  await read(asked, 'one')
  expect(await labelThenReply(asked, 'one')).toEqual([undefined, undefined])
  expect(holders()['php-1']).toBe('one')
})

const projects = (one: object) =>
  agent({ sessions: [{ id: 'one', ...one }, { id: 'two', isRunning: true }], stored: documents({ '#shop': 'one', '#php': 'two' }) })

test.each([['while it is in that turn', { isRunning: true, process: { status: 'running' } }], ['while it is in a later one', { isRunning: true, process: { status: 'ready' } }], ['after it ended', ENDED]])('a post in a thread of its own project reaches that project’s branch though another branch wrote there last, %s, and that one’s next write is refused', async (_, one) => {
  const { main, asked } = projects(one)
  const tested = await main()
  records({ one })
  expect(await asked('one', 'reply', 'php-1', { text: 'Does this touch the shop?' })).toBeUndefined()
  expect(await tested.raise.beforeMail(posted(8, 'php-1', 'It does not.'))).toEqual({ session: SessionId.parse('two') })
  expect(await asked('one', 'reply', 'php-1', { text: 'Then I go on.' })).toEqual({ refuse: HAND_OVER.refuse.replace('send one', 'send two') })
  expect(starts(tested)).toBe(0)
})

test('a project’s branch that writes in its own thread, held by a branch at work, is told to read it, and then has it', async () => {
  const { asked, holders } = projects({ isRunning: true })
  await asked('one', 'reply', 'php-1', { text: 'Does this touch the shop?' })
  expect(await labelThenReply(asked, 'two')).toEqual([READ_FIRST, READ_FIRST])
  expect(await read(asked, 'two')).toBeUndefined()
  expect(await labelThenReply(asked, 'two')).toEqual([undefined, undefined])
  expect(holders()['php-1']).toBe('two')
})

test('a branch that writes in another project’s thread, held by that project’s branch at work, is refused, also after a read', async () => {
  const { asked } = projects({ isRunning: true })
  await asked('two', 'reply', 'php-1', { text: 'On it.' })
  const handOver = { refuse: HAND_OVER.refuse.replace('send one', 'send two') }
  expect(await labelThenReply(asked, 'one')).toEqual([handOver, handOver])
  await read(asked, 'one')
  expect(await labelThenReply(asked, 'one')).toEqual([handOver, handOver])
})

test('the branched session takes the thread of an ended branch by reading it too, and gives it up when its turn ends', async () => {
  const { main, asked, holders } = heldBy(ENDED)
  const tested = await main()
  await tested.add({ type: Prompt, text: 'Review php-1' })
  expect(await labelThenReply(asked, 'test-session')).toEqual([READ_FIRST, READ_FIRST])
  await read(asked, 'test-session')
  expect(await labelThenReply(asked, 'test-session')).toEqual([undefined, undefined])
  await tested.endTurn()
  await tested.settle()
  expect(holders()).toEqual({})
})

test('a branch that reads the thread of an ended branch with no refused write there leaves the thread as it is', async () => {
  const { asked, holders } = heldBy(ENDED)
  await labelThenReply(asked, 'two')
  expect(await read(asked, 'three')).toBeUndefined()
  expect(holders()).toEqual({ 'php-1': 'one' })
})

test('a read of a thread asks the session that reads nothing, unless its write there was refused and it does not have the thread yet', async () => {
  const { asked, sessionOf } = heldBy(ENDED)
  const two = await sessionOf('two')
  const reads = (id: string): Promise<boolean> => isAsked(two, 'two', 'thread', id, { limit: 5 })
  expect(await reads('php-1')).toBe(false)
  await labelThenReply(asked, 'two')
  expect([await reads('php-2'), await reads('php-1'), await reads('php-1')]).toEqual([false, true, false])
  expect(await labelThenReply(asked, 'two')).toEqual([undefined, undefined])
})

test('a branch that reads one reply of a thread that refused its write has the thread', async () => {
  const thread = 'th_abcdefghijkl'
  const { asked, holders } = agent({ sessions: [{ id: 'one', ...ENDED }, { id: 'two', isRunning: true }], stored: documents({ [thread]: 'one' }) })
  expect(await asked('two', 'reply', `${thread}-3a2pj`, { text: 'On it.' })).toEqual({ refuse: READ_FIRST.refuse.replaceAll('php-1', thread) })
  await asked('two', 'thread', `${thread}-4b3qk`)
  expect(holders()).toEqual({ [thread]: 'two' })
})

test('a session that got the thread by a post after its write was refused no longer hears reads of it', async () => {
  const { stored, asked, sessionOf } = heldBy(ENDED)
  await labelThenReply(asked, 'two')
  stored.methods.get = documents({ 'php-1': 'two' }).methods.get
  expect(await asked('two', 'reply', 'php-1', { text: 'On it.' })).toBeUndefined()
  expect(await isAsked(await sessionOf('two'), 'two', 'thread', 'php-1')).toBe(false)
})

test.each([['runs', { isRunning: true }], ['is in a turn', { isRunning: true, process: { status: 'running' } }], ['is starting', { isRunning: false, process: { status: 'starting' } }]])('a write in the thread of a branch that %s is refused with the command that hands it the words, also after a read', async (_, one) => {
  const { asked } = heldBy(ENDED)
  records({ one })
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
  await read(asked, 'two')
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
})

test('one of two refused branches that read the thread of an ended branch at once gets it, and the other’s next write is refused', async () => {
  const { asked, holders } = heldBy(ENDED)
  await Promise.all([labelThenReply(asked, 'two'), labelThenReply(asked, 'three')])
  await Promise.all([read(asked, 'two'), read(asked, 'three')])
  const [holder, other] = holders()['php-1'] === 'two' ? ['two', 'three'] : ['three', 'two']
  const handOver = { refuse: HAND_OVER.refuse.replace('send one', `send ${holder}`) }
  expect([await labelThenReply(asked, holder!), await labelThenReply(asked, other!)]).toEqual([[undefined, undefined], [handOver, handOver]])
})

test('a branch cmod gives no answer about keeps its thread, as one that runs does', async () => {
  const { asked, holders } = heldBy(ENDED)
  await labelThenReply(asked, 'two')
  sessions.get = (async () => Promise.reject(new Error('cmod does not answer'))) as typeof sessions.get
  await read(asked, 'two')
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
  expect(holders()).toEqual({ 'php-1': 'one' })
})

test('a branch’s inbox lists the threads it works on, from every page, and the branched session’s the ones no branch works on', async () => {
  const pages: Record<string, object> = { first: { items: [{ id: 'php-1' }, { id: 'free' }], older: '2' }, '2': { items: [{ id: 'php-2' }, { id: 'php-3' }], older: null } }
  const inboxItems = async (_session: string, query?: { before?: string }) => pages[query?.before ?? 'first']
  const { asked } = agent({ providers: [{ ...BOARD, methods: { ...BOARD.methods, inboxItems } }], stored: documents({ 'php-1': 'one', 'php-2': 'one', 'php-3': 'two' }) })
  const listed = async (session: string) => ((await asked(session, 'inbox.items', { unread: true })) as { result: { items: { id: string }[] } }).result.items.map(({ id }) => id)
  expect({ one: await listed('one'), two: await listed('two'), main: await listed('test-session') }).toEqual({ one: ['php-1', 'php-2'], two: ['php-3'], main: ['free'] })
})

test('each branch reads its inbox and posts at its first try while its main session answers nothing', async () => {
  const inboxItems = async () => ({ items: [{ id: 'php-1' }, { id: 'php-2' }, { id: 'php-3' }], older: null })
  const given = { stored: documents({ 'php-1': 'one', 'php-2': 'two' }), providers: [{ ...BOARD, methods: { ...BOARD.methods, inboxItems } }], sessions: [{ id: 'one', isRunning: true }] }
  const [one, two] = [await branchOf('test-session', 'one', given), await branchOf('test-session', 'two', { ...given, sessions: [{ id: 'one', isRunning: true }] })]
  expect(await callIn(one, 'one', 'inbox.items')).toMatchObject({ result: { items: [{ id: 'php-1' }] } })
  expect(await callIn(two, 'two', 'inbox.items')).toMatchObject({ result: { items: [{ id: 'php-2' }] } })
  expect(await callIn(one, 'one', 'reply', 'php-3', { text: 'On it.' })).toBeUndefined()
  expect(await callIn(two, 'two', 'reply', 'php-3', { text: 'On it too.' })).toEqual({ refuse: HAND_OVER.refuse.replace('#php-1', '#php-3') })
  expect(given.stored.holders()).toEqual({ 'php-1': 'one', 'php-2': 'two', 'php-3': 'one' })
})

test('a branch that never started keeps its thread for 10 minutes and no longer', async () => {
  const { asked } = agent({ stored: documents({ 'php-1': 'one' }) })
  await asked('two', 'thread', 'php-1')
  const { get } = sessions
  sessions.get = (async (id: SessionId) => (String(id) === 'one' ? Promise.reject(new Error('no session one on any of your devices.')) : get.call(sessions, id))) as typeof sessions.get
  setSystemTime(new Date('2025-12-31T00:09:59.000Z'))
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
  setSystemTime(new Date('2025-12-31T00:10:00.000Z'))
  expect(await labelThenReply(asked, 'two')).toEqual([READ_FIRST, READ_FIRST])
  await read(asked, 'two')
  expect(await labelThenReply(asked, 'two')).toEqual([undefined, undefined])
})

test('a branched session that kept its threads and channels in its own state stores them once, and a thread a branch took meanwhile stays with that branch', async () => {
  const { main, holders } = agent({ stored: documents({ 'php-1': 'two' }), state: { session: { conversations: { '#php': 'one', 'php-1': 'one', 'php-2': 'one', ag_shop: 'three' } } } })
  const tested = await main()
  expect(holders()).toEqual({ '#php': 'one', 'php-1': 'two', 'php-2': 'one', ag_shop: 'three' })
  expect(tested.state.session.conversations).toEqual({})
  expect(await tested.raise.beforeMail(posted(8, 'php-3', 'Is this past due?'))).toEqual({ session: SessionId.parse('one') })
})

const LISTENER = 'cmod:listenProvided'
const asksOf = (tested: Tested): string[] => methodsOf(tested).filter((method) => method !== ANSWER)
const hearsBoardAs = (tested: Tested, session: string): boolean =>
  tested.calls.some(({ call, args }) => call === 'cmod.call' && (args[0] as { method: string }).method === LISTENER && JSON.stringify(args[0]).includes('"event":"Call"') && JSON.stringify(args[0]).includes(`"session":"${session}"`))

test('a Board call of a session whose agent has no branches goes through, and asks cmod nothing', async () => {
  const { tested } = setup({ status: 'ready', providers: [BOARD] })
  await tested.type('/totalrecall user linear')
  await tested.settle()
  expect(hearsBoardAs(tested, 'test-session')).toBe(true)
  const before = asksOf(tested).length
  for (const method of ['inbox.items', 'thread', 'reply']) expect(await callIn(tested, 'test-session', method, 'php-1')).toBeUndefined()
  expect(asksOf(tested).slice(before)).toEqual([])
})

test('a session hears its own Board calls from its setup on, while cmod gives no record of any session', async () => {
  sessions.get = (() => new Promise(() => undefined)) as never
  const { tested } = setup({ status: 'ready', providers: [BOARD] })
  await tested.start()
  expect(hearsBoardAs(tested, 'test-session')).toBe(true)
})

test('after /clear a session’s Board calls are decided for its new id, and none for its old one', async () => {
  const { main, holders } = agent()
  const tested = await main()
  records({ second: { agent: AGENT } })
  await tested.startSession({ source: 'clear', id: 'second' })
  await tested.settle()
  expect(await callIn(tested, 'second', 'inbox.items')).toBeDefined()
  expect(await callIn(tested, 'test-session', 'inbox.items')).toBeUndefined()
  expect(holders()).toEqual({})
})

test('after /clear a session still takes a thread that refused its write before, by reading it', async () => {
  const { main, holders } = heldBy(ENDED)
  const tested = await main()
  await callIn(tested, 'test-session', 'reply', 'php-1', { text: 'Yes.' })
  records({ second: { agent: AGENT }, one: ENDED })
  await tested.startSession({ source: 'clear', id: 'second' })
  await tested.settle()
  expect(await isAsked(tested, 'test-session', 'thread', 'php-1')).toBe(false)
  await callIn(tested, 'second', 'thread', 'php-1')
  expect(holders()).toEqual({ 'php-1': 'second' })
})

test('a write whose holder cmod can not read is refused with the reason', async () => {
  const { stored, asked } = agent()
  await asked('one', 'thread', 'php-1')
  stored.methods.get = async () => Promise.reject(new Error('the disk is full'))
  expect(await asked('one', 'reply', 'php-1', { text: 'On it.' })).toEqual({ refuse: expect.stringContaining('the disk is full') })
})

test('a write cmod does not store is refused with the reason, and leaves the thread free', async () => {
  const { stored, asked, holders } = agent()
  await asked('one', 'thread', 'php-1')
  stored.methods.put = async () => Promise.reject(new Error('the disk is full'))
  expect(await asked('one', 'reply', 'php-1', { text: 'On it.' })).toEqual({ refuse: expect.stringContaining('the disk is full') })
  expect(holders()).toEqual({})
})

test('a branch keeps its thread after its main session’s /clear: the main session’s next post there is refused, and so is the branch’s in a thread the main session took since', async () => {
  const { main, asked } = agent({ sessions: [{ id: 'one', isRunning: true }] })
  const tested = await main()
  await asked('one', 'reply', 'php-1', { text: 'On it.' })
  records({ second: { agent: AGENT, isRunning: true } })
  await tested.startSession({ source: 'clear', id: 'second' })
  await tested.settle()
  expect(await callIn(tested, 'second', 'reply', 'php-1', { text: 'Me too.' })).toEqual(HAND_OVER)
  await callIn(tested, 'second', 'reply', 'php-2', { text: 'On it.' })
  expect(await asked('one', 'reply', 'php-2', { text: 'Me too.' })).toEqual({ refuse: 'your main session works on #php-2. Hand it your words: cmod sessions send second "<your words>"' })
})

const LATE = { refuse: expect.stringContaining('beforeCall passed its 10 s timeout') }
const late = async (tested: Tested, method: string, session = 'test-session'): Promise<unknown> => {
  const { after } = tested.fakes.clock
  tested.fakes.clock.after = ((ms: number, fire: () => unknown) => {
    const timer = ms === 10_000 ? setImmediate(fire) : ms < 1000 ? setTimeout(fire, ms) : undefined
    return { cancel: () => (clearImmediate(timer as never), clearTimeout(timer as never)) }
  }) as never
  const { call } = tested.fakes.cmod
  tested.fakes.cmod.call = (async (asked: { method: string }) => (asked.method === ANSWER ? new Promise(() => undefined) : call?.(asked as never))) as never
  try {
    return await callIn(tested, session, method, 'php-1', { text: 'Yes.' })
  } finally {
    Object.assign(tested.fakes.clock, { after })
    Object.assign(tested.fakes.cmod, { call })
  }
}
const mainWithBranch = async (): Promise<Tested> => {
  const { tested } = await branched({ sessions: [{ id: 'one', forkedFrom: 'test-session', agent: AGENT, isRunning: true }], providers: [BOARD], stored: documents({ 'php-1': 'one' }) })
  return tested
}

test('each write of a main session with branches is refused while its mod does not answer, and its inbox still opens', async () => {
  const tested = await mainWithBranch()
  expect([await late(tested, 'reply'), await late(tested, 'label'), await late(tested, 'inbox.items')]).toEqual([LATE, LATE, undefined])
})

test('a branch has cmod refuse its writes while its mod does not answer, and let its inbox open', async () => {
  const tested = await agent({ sessions: [{ id: 'one', isRunning: true }] }).sessionOf('one')
  const heard = tested.calls.flatMap(({ call, args }) => {
    const { method, input } = (args[0] ?? {}) as { method?: string; input?: { event: string; matcher: { method: unknown }; onFailure?: string } }
    return call === 'cmod.call' && method === LISTENER && input!.event === 'Call' ? [[JSON.stringify(input!.matcher.method).includes('inbox') ? 'inbox' : 'writes', input!.onFailure]] : []
  })
  expect(heard).toEqual([['writes', 'refuse'], ['inbox', undefined]])
})

test('a late write is refused until cmod answers which settings the session has', async () => {
  sessions.get = (() => new Promise(() => undefined)) as never
  const { tested } = setup({ status: 'ready', providers: [BOARD] })
  await tested.start()
  expect(await late(tested, 'reply')).toEqual(LATE)
})

test('a write of a session with no branches goes through while its mod does not answer, and so does its inbox', async () => {
  const { tested } = setup({ status: 'ready', providers: [BOARD] })
  await tested.type('/totalrecall user linear')
  await tested.settle()
  expect([await late(tested, 'reply'), await late(tested, 'inbox.items')]).toEqual([undefined, undefined])
})

test('a late write goes through once the person turns branches off in a running session, and is refused once they turn them on again', async () => {
  const tested = await mainWithBranch()
  await tested.type('/totalrecall linear')
  await tested.settle()
  expect(await late(tested, 'reply')).toBeUndefined()
  await tested.type('/totalrecall branched')
  await tested.settle()
  expect(await late(tested, 'reply')).toEqual(LATE)
})

test('a late write is refused once the agent’s file turns branches on', async () => {
  const ticks: (() => unknown)[] = []
  const { tested } = setup({ status: 'ready', providers: [BOARD], agents: [{ name: 'architect', settings: { recall: 'user', history: 'linear' } }] })
  tested.fakes.clock.every = ((_ms: number, tick: () => unknown) => (ticks.push(tick), { cancel: () => undefined })) as never
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', agent_type: 'architect' })
  await tested.settle()
  expect(await late(tested, 'reply')).toBeUndefined()
  await fs.write('/test/home/.agents/agents/architect.md', '---\nname: architect\ndescription: architect\nrecall: user\nhistory: branched\n---\nYou are the architect.\n')
  for (const tick of ticks) await tick()
  await tested.settle()
  expect(await late(tested, 'reply')).toEqual(LATE)
})

test('a late write of a session with branches is refused after /clear too', async () => {
  const tested = await mainWithBranch()
  records({ second: { agent: AGENT } })
  await tested.startSession({ source: 'clear', id: 'second' })
  await tested.settle()
  expect(await late(tested, 'reply', 'second')).toEqual(LATE)
})

test('a write cmod asks the mod about just as the person turns branches on is still refused in a thread a branch holds', async () => {
  const tested = await mainWithBranch()
  await tested.type('/totalrecall linear')
  await tested.settle()
  const { call } = tested.fakes.cmod
  const asked = Promise.withResolvers<void>()
  tested.fakes.cmod.call = (async (given: { method: string }) => {
    if (given.method === LISTENER) await asked.promise
    return call?.(given as never)
  }) as never
  await tested.type('/totalrecall branched')
  await tested.settle()
  tested.fakes.clock.after = ((ms: number, fire: () => unknown) => {
    if (ms === 10_000) asked.resolve()
    const timer = ms < 1000 ? setTimeout(fire, ms + 5) : undefined
    return { cancel: () => clearTimeout(timer) }
  }) as never
  expect(await callIn(tested, 'test-session', 'reply', 'php-1', { text: 'Yes.' })).toEqual(HAND_OVER)
})
