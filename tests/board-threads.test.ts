import { afterEach, expect, test } from 'bun:test'
import { Note, Prompt, SessionId, sessions, type Turn } from '../node_modules/@cmodjs/core/mod.js'
import type { FakeProvider, TestedMod } from '../node_modules/@cmodjs/core/testing.js'
import type { TotalrecallState } from '../src/state.js'
import { cleanUp, records, setup, posted, starts, branched, channelOf } from './kit.js'

afterEach(cleanUp)

const BOARD = {
  name: 'cmod/Board',
  mod: 'cmod',
  program: 'cmod',
  methods: { thread: async (_session: string, id: string) => ({ message: { id, channel: channelOf(id), labels: {} }, replies: [], cursor: '' }) },
}

const asked = async (tested: TestedMod<TotalrecallState, readonly FakeProvider[]>, session: string, method: string, ...args: unknown[]): Promise<unknown> =>
  (await (tested.providers as unknown as { ask(event: string, payload: object): Promise<unknown[]> }[])[1]!.ask('Call', { session, method, args }))[0]

const REFUSED = { refuse: expect.stringContaining('works on #') }

test('a Board post in a thread the branched session wrote in during its running turn joins that turn as a note', async () => {
  const { tested } = await branched({ providers: [BOARD] })
  await tested.add({ type: Prompt, text: 'Review php-1' })
  expect(await asked(tested, 'test-session', 'reply', 'php-1', { text: 'NOT ACCEPTED, one gap.' })).toBeUndefined()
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
  const { tested } = await branched({ state: { session: { conversations: { 'php-1': 'test-session' } } } })
  await tested.add({ type: Prompt, text: 'Review php-1' })
  await answering(() => new Promise(() => undefined), async () => {
    expect(await tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 closes the gap.'))).toEqual({ type: Note })
  })
})

test('a session that loads its plugins in the middle of a turn asks cmod for that turn once, and hears its end', async () => {
  const { tested } = await branched({ messages: [{ type: Prompt, text: 'Review php-1' }], state: { session: { conversations: { 'php-1': 'test-session' } } } })
  const before = turnQuestions(tested)
  expect(await tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 closes the gap.'))).toEqual({ type: Note })
  expect(await tested.raise.beforeMail(posted(9, 'php-1', 'Rev 3 as well.'))).toEqual({ type: Note })
  expect(turnQuestions(tested)).toBe(before + 1)
  await tested.endTurn()
  expect(await tested.raise.beforeMail(posted(10, 'php-1', 'Rev 4 is up.'))).toMatchObject({ session: expect.any(String) })
})

test('a post joins a turn that starts while cmod still answers that none is open', async () => {
  const { tested } = await branched({ state: { session: { conversations: { 'php-1': 'test-session' } } } })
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
  const { tested } = await branched({ providers: [BOARD] })
  const branch = (await tested.raise.beforeMail(posted(8, 'php-1', 'Is this past due?'))) as { session: SessionId }
  await tested.add({ type: Prompt, text: 'Review php-1' })
  expect(await asked(tested, 'test-session', 'reply', 'php-1', { text: 'Yes.' })).toEqual({ refuse: `another branch of you works on #php-1. Hand it your words: cmod sessions send ${branch.session} "<your words>"` })
  expect(await tested.raise.beforeMail(posted(9, 'php-1', 'Answer me.'))).toEqual(branch)
})

test('the branched session gives up its threads when its turn ends, so the next post there goes to a new branch', async () => {
  const { tested } = await branched({ providers: [BOARD] })
  await tested.add({ type: Prompt, text: 'Review php-1' })
  await asked(tested, 'test-session', 'reply', 'php-1', { text: 'NOT ACCEPTED, one gap.' })
  await tested.endTurn()
  await tested.settle()
  expect(tested.state.session.conversations).toEqual({})
  expect(await tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 closes the gap.'))).toEqual({ session: expect.any(String) })
})

test('a branched session that restarts while it holds a thread sends the next post there to a new branch, which takes the thread', async () => {
  const { tested } = await branched({ providers: [BOARD], state: { session: { conversations: { 'php-1': 'test-session', 'php-2': 'one' } } } })
  const { session: branch } = (await tested.raise.beforeMail(posted(8, 'php-1', 'Rev 2 closes the gap.'))) as { session: string }
  await tested.settle()
  expect(starts(tested)).toBe(1)
  expect(tested.state.session.conversations).toEqual({ '#php': branch, 'php-1': branch, 'php-2': 'one' })
  expect(branch).not.toBe('test-session')
})

test('one of two branches that write in a free thread at once gets it, and the other’s verdict there is refused', async () => {
  const { tested } = await branched({ providers: [BOARD] })
  const verdict = { set: { verdict: 'accepted' } }
  expect(await Promise.all([asked(tested, 'one', 'label', 'php-1', verdict), asked(tested, 'two', 'label', 'php-1', verdict)])).toEqual([undefined, REFUSED])
  expect(tested.state.session.conversations).toEqual({ 'php-1': 'one' })
})

const read = (tested: TestedMod<TotalrecallState, readonly FakeProvider[]>, session: string): Promise<unknown> => asked(tested, session, 'thread', 'php-1')

const labelThenReply = async (tested: TestedMod<TotalrecallState, readonly FakeProvider[]>, session: string): Promise<unknown[]> => [
  await asked(tested, session, 'label', 'php-1', { set: { verdict: 'rejected' } }),
  await asked(tested, session, 'reply', 'php-1', { text: 'NOT ACCEPTED any more.' }),
]

const heldBy = (one: object) =>
  branched({ providers: [BOARD], sessions: [{ id: 'one', ...one }, { id: 'two', isRunning: true }, { id: 'three', isRunning: true }], state: { session: { conversations: { 'php-1': 'one' } } } })

const ENDED = { isRunning: false }
const READ_FIRST = { refuse: 'Another branch of you worked on #php-1. Read it with cmod board read php-1, and it is yours. Then write what it still lacks.' }
const HAND_OVER = { refuse: 'another branch of you works on #php-1. Hand it your words: cmod sessions send one "<your words>"' }

test('a label and a reply in the thread of an ended branch are both refused until the branch that writes them reads the thread', async () => {
  const { tested } = await heldBy(ENDED)
  expect(await labelThenReply(tested, 'two')).toEqual([READ_FIRST, READ_FIRST])
  expect(await read(tested, 'two')).toBeUndefined()
  expect(await labelThenReply(tested, 'two')).toEqual([undefined, undefined])
})

const projects = (one: object) =>
  branched({ providers: [BOARD], sessions: [{ id: 'one', ...one }, { id: 'two', isRunning: true }], state: { session: { conversations: { '#shop': 'one', '#php': 'two' } } } })

test.each([['while it is in that turn', { isRunning: true, process: { status: 'running' } }], ['while it is in a later one', { isRunning: true, process: { status: 'ready' } }], ['after it ended', ENDED]])('a post in a thread of its own project reaches that project’s branch though another branch wrote there last, %s, and that one’s next write is refused', async (_, one) => {
  const { tested } = await projects(one)
  records({ one })
  expect(await asked(tested, 'one', 'reply', 'php-1', { text: 'Does this touch the shop?' })).toBeUndefined()
  expect(await tested.raise.beforeMail(posted(8, 'php-1', 'It does not.'))).toEqual({ session: SessionId.parse('two') })
  expect(await asked(tested, 'one', 'reply', 'php-1', { text: 'Then I go on.' })).toEqual({ refuse: HAND_OVER.refuse.replace('send one', 'send two') })
  expect(starts(tested)).toBe(0)
})

test('a project’s branch that writes in its own thread, held by a branch at work, is told to read it, and then has it', async () => {
  const { tested } = await projects({ isRunning: true })
  await asked(tested, 'one', 'reply', 'php-1', { text: 'Does this touch the shop?' })
  expect(await labelThenReply(tested, 'two')).toEqual([READ_FIRST, READ_FIRST])
  expect(await read(tested, 'two')).toBeUndefined()
  expect(await labelThenReply(tested, 'two')).toEqual([undefined, undefined])
  expect(tested.state.session.conversations['php-1']).toBe('two')
})

test('a branch that writes in another project’s thread, held by that project’s branch at work, is refused, also after a read', async () => {
  const { tested } = await projects({ isRunning: true })
  await asked(tested, 'two', 'reply', 'php-1', { text: 'On it.' })
  const handOver = { refuse: HAND_OVER.refuse.replace('send one', 'send two') }
  expect(await labelThenReply(tested, 'one')).toEqual([handOver, handOver])
  await read(tested, 'one')
  expect(await labelThenReply(tested, 'one')).toEqual([handOver, handOver])
})

test('the branched session takes the thread of an ended branch by reading it too, and gives it up when its turn ends', async () => {
  const { tested } = await heldBy(ENDED)
  await tested.add({ type: Prompt, text: 'Review php-1' })
  expect(await labelThenReply(tested, 'test-session')).toEqual([READ_FIRST, READ_FIRST])
  await read(tested, 'test-session')
  expect(await labelThenReply(tested, 'test-session')).toEqual([undefined, undefined])
  await tested.endTurn()
  await tested.settle()
  expect(tested.state.session.conversations).toEqual({})
})

test('a branch that reads the thread of an ended branch with no refused write there leaves the thread as it is', async () => {
  const { tested } = await heldBy(ENDED)
  await labelThenReply(tested, 'two')
  expect(await read(tested, 'three')).toBeUndefined()
  expect(tested.state.session.conversations).toEqual({ 'php-1': 'one' })
})

test.each([['runs', { isRunning: true }], ['is starting', { isRunning: false, process: { status: 'starting' } }]])('a write in the thread of a branch that %s is refused with the command that hands it the words, also after a read', async (_, one) => {
  const { tested } = await heldBy(ENDED)
  records({ one })
  expect(await labelThenReply(tested, 'two')).toEqual([HAND_OVER, HAND_OVER])
  await read(tested, 'two')
  expect(await labelThenReply(tested, 'two')).toEqual([HAND_OVER, HAND_OVER])
})

test('one of two refused branches that read the thread of an ended branch at once gets it, and the other’s next write is refused', async () => {
  const { tested } = await heldBy(ENDED)
  await Promise.all([labelThenReply(tested, 'two'), labelThenReply(tested, 'three')])
  await Promise.all([read(tested, 'two'), read(tested, 'three')])
  const handOver = { refuse: HAND_OVER.refuse.replace('send one', 'send two') }
  expect([await labelThenReply(tested, 'two'), await labelThenReply(tested, 'three')]).toEqual([[undefined, undefined], [handOver, handOver]])
})

test('a branch cmod gives no answer about keeps its thread, as one that runs does', async () => {
  const { tested } = await heldBy(ENDED)
  await labelThenReply(tested, 'two')
  sessions.get = (async () => Promise.reject(new Error('cmod does not answer'))) as typeof sessions.get
  await read(tested, 'two')
  expect(await labelThenReply(tested, 'two')).toEqual([HAND_OVER, HAND_OVER])
  expect(tested.state.session.conversations).toEqual({ 'php-1': 'one' })
})

test('a branch’s inbox lists the threads it works on, from every page, and the branched session’s the ones no branch works on', async () => {
  const pages: Record<string, object> = { first: { items: [{ id: 'php-1' }, { id: 'free' }], older: '2' }, '2': { items: [{ id: 'php-2' }, { id: 'php-3' }], older: null } }
  const inboxItems = async (_session: string, query?: { before?: string }) => pages[query?.before ?? 'first']
  const { tested } = await branched({ providers: [{ ...BOARD, methods: { ...BOARD.methods, inboxItems } }], state: { session: { conversations: { 'php-1': 'one', 'php-2': 'one', 'php-3': 'two' } } } })
  const listed = async (session: string) => ((await asked(tested, session, 'inbox.items', { unread: true })) as { result: { items: { id: string }[] } }).result.items.map(({ id }) => id)
  expect({ one: await listed('one'), two: await listed('two'), main: await listed('test-session') }).toEqual({ one: ['php-1', 'php-2'], two: ['php-3'], main: ['free'] })
})

const hearsBoard = (tested: TestedMod<TotalrecallState, readonly FakeProvider[]>): boolean =>
  tested.calls.some(({ call, args }) => call === 'cmod.call' && (args[0] as { method: string }).method === 'cmod:listenProvided' && JSON.stringify(args[0]).includes('"event":"Call"'))

test('a session with a linear history hears no Board call, so none waits for it, and hears them once its history is branched', async () => {
  const { tested } = setup({ status: 'running', providers: [BOARD] })
  await tested.type('/totalrecall user linear')
  await tested.settle()
  expect(hearsBoard(tested)).toBe(false)
  await tested.type('/totalrecall branched')
  await tested.settle()
  expect(hearsBoard(tested)).toBe(true)
})

test('a branch hears no Board call, as its main session decides them', async () => {
  const { tested } = setup({ branchOf: 'source', providers: [BOARD] })
  await tested.type('/totalrecall user branched')
  await tested.settle()
  expect(hearsBoard(tested)).toBe(false)
})

test('a branched session hears its agent’s Board calls before its first branch starts, as cmod copies them to the branch at that start', async () => {
  const { tested } = await branched({ providers: [BOARD] })
  expect([hearsBoard(tested), starts(tested)]).toEqual([true, 0])
})
