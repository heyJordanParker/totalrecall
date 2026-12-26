import { Database } from 'bun:sqlite'
import { afterEach, expect, setSystemTime, test } from 'bun:test'
import { AGENT, BRANCHED, ENDED, IDLE, MAIN, process, program, settle, WAITING, WORKING, type Given, type Mail, type Program } from './cmod.ts'

afterEach(() => void setSystemTime())

const HAND_OVER = { refuse: 'another branch of you works on #php-1. Hand it your words: cmod sessions send one "<your words>"' }
const READ_FIRST = { refuse: 'Another branch of you worked on #php-1. Read it with cmod board read php-1, and it is yours. Then write what it still lacks.' }
const REFUSED = { refuse: expect.stringContaining('works on #') }

type Asked = Program['asked']
const read = (asked: Asked, session: string): Promise<unknown> => asked(session, 'thread', 'php-1')
const labelThenReply = async (asked: Asked, session: string): Promise<unknown[]> => [
  await asked(session, 'label', 'php-1', { set: { verdict: 'rejected' } }),
  await asked(session, 'reply', 'php-1', { text: 'NOT ACCEPTED any more.' }),
]
const heldBy = (one: object, more: Given = {}) => program({ branches: { one, two: WORKING, three: WORKING }, held: { 'php-1': 'one' }, ...more })

test('a write in a free thread takes it, for the main session and for a branch, and the next write there goes through', async () => {
  const { asked, held } = await heldBy(WORKING, { held: {} })
  expect([await asked(MAIN, 'reply', 'php-1', { text: 'Yes.' }), await asked('one', 'label', 'shop-1', {}), await asked('one', 'tasks.claim', 'shop-1')]).toEqual([undefined, undefined, undefined])
  expect(held()).toEqual({ 'php-1': MAIN, 'shop-1': 'one' })
})

test('each write in a thread another session of the agent holds is refused, with the command that hands that session the words', async () => {
  const { asked } = await program({ main: WORKING, branches: { one: WORKING, two: WORKING }, held: { 'php-1': 'one', 'shop-1': MAIN } })
  for (const method of ['reply', 'edit', 'delete', 'move', 'label', 'react', 'tasks.claim', 'tasks.release', 'tasks.complete', 'tasks.fail', 'tasks.block', 'tasks.unblock', 'tasks.cancel', 'tasks.reopen', 'tasks.assign']) expect(await asked('two', method, 'php-1')).toEqual(HAND_OVER)
  expect(await asked('two', 'tasks.create', { re: 'php-1' })).toEqual(HAND_OVER)
  expect(await asked(MAIN, 'reply', 'php-1')).toEqual(HAND_OVER)
  expect(await asked('two', 'reply', 'shop-1')).toEqual({ refuse: `your main session works on #shop-1. Hand it your words: cmod sessions send ${MAIN} "<your words>"` })
})

test('a new task in a channel, and a claim of the next ready task, name no thread, so they go through', async () => {
  const { asked, held } = await program({ branches: { one: WORKING } })
  expect([await asked('one', 'tasks.create', 'deploys', { text: 'Ship it.' }), await asked('one', 'tasks.claim', { channel: 'deploys' })]).toEqual([undefined, undefined])
  expect(held()).toEqual({})
})

test('one of two branches that write in a free thread at once gets it, and the other’s verdict there is refused', async () => {
  const { asked, held } = await heldBy(WORKING, { held: {} })
  const answers = await Promise.all([asked('one', 'label', 'php-1', {}), asked('two', 'label', 'php-1', {})])
  expect(answers).toEqual(held()['php-1'] === 'one' ? [undefined, REFUSED] : [REFUSED, undefined])
})

test.each([['an ended branch', ENDED], ['a branch that stays open after its turn', IDLE]])('a label and a reply in the thread of %s are both refused until the branch that writes them reads the thread', async (_, one) => {
  const { asked } = await heldBy(one)
  expect(await labelThenReply(asked, 'two')).toEqual([READ_FIRST, READ_FIRST])
  expect(await read(asked, 'two')).toBeUndefined()
  expect(await labelThenReply(asked, 'two')).toEqual([undefined, undefined])
})

test('the thread of a branch that stays open for its background work stays with it, also after a read', async () => {
  const { asked } = await heldBy({ isRunning: true, process: process('ready', true) })
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
  await read(asked, 'two')
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
})

const [BEFORE, OPENED, SINCE] = ['2025-12-31T23:00:00.000Z', '2026-01-01T00:00:00.000Z', '2026-01-01T00:01:00.000Z']
const mailOf = (thread: string, fields: Partial<Mail> = { deliveredAt: SINCE }): Mail => ({ session: 'one', sentAt: BEFORE, context: { tasks: [thread] }, ...fields })
const turnOn = (text: string) => ({ one: [{ prompt: { text }, openedAt: OPENED }] })
const atWork = ({ prompt = 'Look at shop-1', mail = [], hasBackgroundWork = false }: { prompt?: string; mail?: Mail[]; hasBackgroundWork?: boolean } = {}) =>
  heldBy({ isRunning: true, process: process('running', hasBackgroundWork) }, { at: BEFORE, turns: turnOn(prompt), mail })

test.each([
  ['two', 'nothing in it', []],
  [MAIN, 'nothing in it', []],
  ['two', 'only a mail from before it', [mailOf('php-1', { deliveredAt: BEFORE }), mailOf('shop-1')]],
  ['two', 'only a mail that never reached it', [mailOf('php-1', { failure: 'refused' }), mailOf('php-1', { discarded: 'twice' })]],
  ['two', 'only a mail it sent', [mailOf('php-1', { session: 'three' })]],
])('a thread whose branch is in a turn about something else goes to %s once it reads the thread, with %s about the thread, and the branch’s next write there is refused', async (writer, _, mail) => {
  const { asked, held } = await atWork({ mail })
  expect(await labelThenReply(asked, writer)).toEqual([READ_FIRST, READ_FIRST])
  expect(await read(asked, writer)).toBeUndefined()
  expect(await labelThenReply(asked, writer)).toEqual([undefined, undefined])
  expect(held()['php-1']).toBe(writer)
  expect(await asked('one', 'reply', 'php-1', { text: 'I go on.' })).toEqual(REFUSED)
})

test.each([
  ['whose prompt names the thread', { prompt: 'Look at php-1' }],
  ['that got a mail of the thread since it opened', { mail: [mailOf('php-1')] }],
  ['with a mail of the thread on its way', { mail: [mailOf('php-1', {})] }],
  ['with background work', { hasBackgroundWork: true }],
])('a thread stays with its branch in a turn %s, also after a read', async (_, one) => {
  const { asked } = await atWork(one)
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
  await read(asked, 'two')
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
})

test('a branch in a turn about something else keeps the thread once it gets a mail of it', async () => {
  const { asked, got } = await atWork()
  await got(mailOf('php-1'))
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
})

test('a branch’s mail of the thread counts however much mail it got after it', async () => {
  const { asked } = await atWork({ mail: [mailOf('php-1', { sentAt: SINCE, deliveredAt: SINCE }), ...Array.from({ length: 120 }, () => mailOf('shop-1', { sentAt: SINCE, deliveredAt: SINCE }))] })
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
})

test.each(['turns', 'mail'])('a branch whose %s cmod does not answer for keeps its thread, also after a read, until cmod answers', async (part) => {
  const { asked, change, silent, turns } = await atWork({ prompt: 'Look at php-1' })
  silent.reads = part
  await change('one', { process: process('ready'), lastTurn: { at: SINCE } })
  turns['one'] = [{ prompt: { text: 'Look at shop-1' }, openedAt: '2026-01-01T00:02:00.000Z' }]
  await change('one', { process: process('running') })
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
  await read(asked, 'two')
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
  silent.reads = ''
  await change('one', { process: process('running') })
  expect(await labelThenReply(asked, 'two')).toEqual([READ_FIRST, READ_FIRST])
})

test('a branch that took a thread in an earlier turn and writes there again in this one keeps it, also after a read', async () => {
  const { asked } = await atWork()
  setSystemTime(new Date(SINCE))
  expect(await asked('one', 'reply', 'php-1', { text: 'This one waits on the shop.' })).toBeUndefined()
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
  await read(asked, 'two')
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
})

test('a branch’s write in its own thread is stored as its last one, and a read of it is not', async () => {
  const { asked, holders } = await atWork()
  setSystemTime(new Date(SINCE))
  await read(asked, 'one')
  expect(holders.find(AGENT, 'php-1')?.at).toBe(BEFORE)
  await labelThenReply(asked, 'one')
  expect(holders.find(AGENT, 'php-1')?.at).toBe(SINCE)
})

test.each(['two', MAIN])('a thread whose branch stands at a question goes to %s once it reads the thread, and the branch’s next write there is refused after the answer', async (writer) => {
  const { asked, held, change } = await heldBy(WAITING, { main: WORKING })
  expect(await labelThenReply(asked, writer)).toEqual([READ_FIRST, READ_FIRST])
  expect(await read(asked, writer)).toBeUndefined()
  expect(await labelThenReply(asked, writer)).toEqual([undefined, undefined])
  expect(held()['php-1']).toBe(writer)
  await change('one', { process: process('running') })
  expect(await asked('one', 'reply', 'php-1', { text: 'I go on.' })).toEqual(REFUSED)
})

test('a branch takes the thread of a main session that stands at a question by reading it', async () => {
  const { asked, held } = await program({ main: WAITING, branches: { one: WORKING }, held: { 'php-1': MAIN } })
  expect(await labelThenReply(asked, 'one')).toEqual([READ_FIRST, READ_FIRST])
  await read(asked, 'one')
  expect(await labelThenReply(asked, 'one')).toEqual([undefined, undefined])
  expect(held()['php-1']).toBe('one')
})

const projects = (one: object) => program({ branches: { one, two: WORKING }, held: { '#shop': 'one', '#php': 'two' } })
const TO_TWO = { refuse: HAND_OVER.refuse.replace('send one', 'send two') }

test('a project’s branch that writes in its own thread, held by a branch at work, is told to read it, and then has it', async () => {
  const { asked, held } = await projects(WORKING)
  await asked('one', 'reply', 'php-1', { text: 'Does this touch the shop?' })
  expect(await labelThenReply(asked, 'two')).toEqual([READ_FIRST, READ_FIRST])
  expect(await read(asked, 'two')).toBeUndefined()
  expect(await labelThenReply(asked, 'two')).toEqual([undefined, undefined])
  expect(held()['php-1']).toBe('two')
})

test('a branch that writes in another project’s thread, held by that project’s branch at work, is refused, also after a read', async () => {
  const { asked } = await projects(WORKING)
  await asked('two', 'reply', 'php-1', { text: 'On it.' })
  expect(await labelThenReply(asked, 'one')).toEqual([TO_TWO, TO_TWO])
  await read(asked, 'one')
  expect(await labelThenReply(asked, 'one')).toEqual([TO_TWO, TO_TWO])
})

test('the main session takes the thread of an ended branch by reading it too, and gives it up when its turn ends', async () => {
  const { asked, held, change } = await heldBy(ENDED, { main: WORKING })
  expect(await labelThenReply(asked, MAIN)).toEqual([READ_FIRST, READ_FIRST])
  await read(asked, MAIN)
  expect(await labelThenReply(asked, MAIN)).toEqual([undefined, undefined])
  await change(MAIN, { process: process('ready'), lastTurn: { at: new Date().toISOString() } })
  expect(held()).toEqual({})
})

test('a thread the main session writes in after its turn ended stays with it when cmod tells of that end again', async () => {
  const { asked, held, change } = await heldBy(ENDED, { held: {} })
  await asked(MAIN, 'reply', 'php-1', { text: 'Yes.' })
  await change(MAIN, { process: process('running'), lastTurn: { at: BEFORE } })
  expect(held()).toEqual({ 'php-1': MAIN })
})

test('a branch keeps its threads when its turn ends', async () => {
  const { held, change } = await heldBy(WORKING)
  await change('one', { process: process('ready'), lastTurn: { at: new Date().toISOString() } })
  expect(held()).toEqual({ 'php-1': 'one' })
})

test('a branch that reads the thread of an ended branch with no refused write there leaves the thread as it is', async () => {
  const { asked, held } = await heldBy(ENDED)
  await labelThenReply(asked, 'two')
  expect(await read(asked, 'three')).toBeUndefined()
  expect(held()).toEqual({ 'php-1': 'one' })
})

test('a branch that reads one reply of a thread that refused its write has the thread', async () => {
  const thread = 'th_abcdefghijkl'
  const { asked, held } = await heldBy(ENDED, { held: { [thread]: 'one' } })
  expect(await asked('two', 'reply', `${thread}-3a2pj`, { text: 'On it.' })).toEqual({ refuse: READ_FIRST.refuse.replaceAll('php-1', thread) })
  await asked('two', 'thread', `${thread}-4b3qk`)
  expect(held()).toEqual({ [thread]: 'two' })
})

test.each([['runs', { isRunning: true }], ['is in a turn', WORKING], ['is starting', { isRunning: false, process: process('starting') }]])('a write in the thread of a branch that %s is refused with the command that hands it the words, also after a read', async (_, one) => {
  const { asked } = await heldBy(one)
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
  await read(asked, 'two')
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
})

test('one of two refused branches that read the thread of an ended branch at once gets it, and the other’s next write is refused', async () => {
  const { asked, held } = await heldBy(ENDED)
  await Promise.all([labelThenReply(asked, 'two'), labelThenReply(asked, 'three')])
  await Promise.all([read(asked, 'two'), read(asked, 'three')])
  const [holder, other] = held()['php-1'] === 'two' ? ['two', 'three'] : ['three', 'two']
  const handOver = { refuse: HAND_OVER.refuse.replace('send one', `send ${holder}`) }
  expect([await labelThenReply(asked, holder!), await labelThenReply(asked, other!)]).toEqual([[undefined, undefined], [handOver, handOver]])
})

test.each([['a main session', MAIN], ['a branch', 'one']])('%s whose worker never answers replies in its own thread, and the reply goes through with nothing asked of any session', async (_, writer) => {
  const { asked, silent, calls } = await program({ main: WORKING, branches: { one: WORKING } })
  await asked(writer, 'reply', 'php-1', { text: 'On it.' })
  await settle()
  const before = calls.length
  silent.sessions = true
  expect(await asked(writer, 'reply', 'php-1', { text: 'Done.' })).toBeUndefined()
  expect(calls.slice(before)).toEqual([])
})

test('while cmod answers no read, a write in another branch’s thread is decided from what the program heard before', async () => {
  const { asked, silent } = await projects(WORKING)
  await asked('one', 'reply', 'php-1', { text: 'Does this touch the shop?' })
  await asked('two', 'reply', 'php-2', { text: 'On it.' })
  silent.sessions = true
  expect(await asked('one', 'reply', 'php-2', { text: 'Me too.' })).toEqual({ refuse: TO_TWO.refuse.replace('php-1', 'php-2') })
})

test('a branch cmod never told of keeps its thread while cmod answers no read, and the write is decided in time', async () => {
  const { asked, silent } = await heldBy(ENDED, { held: { 'php-1': 'gone' }, answersMs: 20 })
  await asked('two', 'reply', 'shop-1', { text: 'On it.' })
  silent.sessions = true
  expect(await asked('two', 'reply', 'php-1', { text: 'On it.' })).toEqual({ refuse: HAND_OVER.refuse.replace('send one', 'send gone') })
})

test('a write of a session cmod gives no record of is no decision, so cmod refuses it', async () => {
  const { asked } = await program()
  expect(asked('unknown', 'reply', 'php-1', { text: 'On it.' })).rejects.toThrow('cmod gave no record of session unknown.')
})

test('a branch’s inbox lists the threads it works on, from every page, and the main session’s the ones no branch works on', async () => {
  const inbox = { first: { items: [{ id: 'php-1' }, { id: 'free' }], older: '2' }, '2': { items: [{ id: 'php-2' }, { id: 'php-3' }], older: null } }
  const { asked } = await program({ branches: { one: WORKING, two: WORKING, three: WORKING }, held: { 'php-1': 'one', 'php-2': 'one', 'php-3': 'two' }, inbox })
  const listed = async (session: string) => ((await asked(session, 'inbox.items', { unread: true })) as { result: { items: { id: string }[] } }).result.items.map(({ id }) => id)
  expect({ one: await listed('one'), two: await listed('two'), idle: await listed('three'), main: await listed(MAIN) }).toEqual({ one: ['php-1', 'php-2'], two: ['php-3'], idle: [], main: ['free'] })
})

test('a branch that never started keeps its thread for 10 minutes and no longer', async () => {
  setSystemTime(new Date('2025-12-31T00:09:59.000Z'))
  const { asked } = await program({ branches: { two: WORKING }, held: { 'php-1': 'one' } })
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
  setSystemTime(new Date('2025-12-31T00:10:00.000Z'))
  expect(await labelThenReply(asked, 'two')).toEqual([READ_FIRST, READ_FIRST])
  await read(asked, 'two')
  expect(await labelThenReply(asked, 'two')).toEqual([undefined, undefined])
})

test.each([
  ['the agent’s file', {}, undefined],
  ['its own entry', { memory: 'project', history: 'linear' }, undefined],
  ['no recall', { memory: 'off' }, 'branched'],
])('every Board call of a session that has no branches by %s goes through', async (_, totalrecall, history) => {
  const { asked, held } = await program({ main: { metadata: { totalrecall }, roleSettings: { totalrecall: { recall: 'user', ...(history === undefined ? {} : { history }) } } }, held: { 'php-1': 'one' } })
  for (const method of ['inbox.items', 'thread', 'reply']) expect(await asked(MAIN, method, 'php-1')).toBeUndefined()
  expect(held()).toEqual({ 'php-1': 'one' })
})

test('a session’s writes are decided from the moment the person turns branches on, and no longer once they turn them off', async () => {
  const { asked, change } = await heldBy(WORKING, { main: { roleSettings: { totalrecall: { recall: 'user', history: 'linear' } }, ...WORKING } })
  expect(await asked(MAIN, 'reply', 'php-1')).toBeUndefined()
  await change(MAIN, { metadata: { totalrecall: { history: 'branched' } }, process: process('running') }, 'metadata')
  expect(await asked(MAIN, 'reply', 'php-1')).toEqual(HAND_OVER)
  await change(MAIN, { metadata: { totalrecall: { history: 'linear' } }, process: process('running') }, 'metadata')
  expect(await asked(MAIN, 'reply', 'php-1')).toBeUndefined()
})

const LINEAR = { totalrecall: { recall: 'user', history: 'linear' } }

test('cmod tells of no change of an agent’s file, so once it turns branches off a write that was refused goes through at the next try', async () => {
  const { asked, fileSays } = await heldBy(WORKING)
  fileSays(LINEAR)
  expect(await asked(MAIN, 'reply', 'php-1')).toEqual(HAND_OVER)
  await settle()
  expect(await asked(MAIN, 'reply', 'php-1')).toBeUndefined()
})

test('a session’s writes are decided from its first branch on, once its agent’s file turned branches on', async () => {
  const { asked, fileSays, threads, change, held } = await program({ main: { ...WORKING, roleSettings: LINEAR } })
  fileSays(BRANCHED)
  const branch = await threads.route({ session: MAIN as never, from: null, type: 'prompt', text: `<board-event>${JSON.stringify({ message: { channel: 'php', thread: 'php-1' } })}</board-event>` }, 'new')
  expect(await asked(MAIN, 'reply', 'php-1')).toEqual({ refuse: HAND_OVER.refuse.replace('send one', `send ${branch}`) })
  await asked(MAIN, 'reply', 'php-2')
  await change(MAIN, { process: process('ready'), lastTurn: { at: new Date().toISOString() } })
  expect(held()).toEqual({ '#php': 'new', 'php-1': 'new' })
})

test('a session that speaks as another agent, whose settings cmod’s record lacks, has its writes decided once it has a branch', async () => {
  const main = { agentType: 'reviewer', metadata: { totalrecall: { agent: 'architect' } }, ...WORKING }
  const thread = 'th_abcdefghijkl'
  expect(await (await heldBy(WORKING, { main, held: { [thread]: 'one' } })).asked(MAIN, 'reply', thread)).toBeUndefined()
  expect(await (await heldBy(WORKING, { main, held: { [thread]: 'one', '#php': 'one' } })).asked(MAIN, 'reply', thread)).toEqual({ refuse: HAND_OVER.refuse.replace('php-1', thread) })
})

test('after /clear the main session still takes a thread that refused its write before, by reading it', async () => {
  const { asked, held, branch } = await heldBy(ENDED)
  await labelThenReply(asked, MAIN)
  branch('second', { ...WORKING, instance: undefined, roleSettings: { totalrecall: { recall: 'user', history: 'branched' } } } as never)
  expect(await read(asked, 'second')).toBeUndefined()
  expect(held()).toEqual({ 'php-1': 'second' })
})

test('each holder is the same once the program starts again', async () => {
  const first = await heldBy(WORKING, { held: {} })
  await first.asked('one', 'reply', 'php-1', { text: 'On it.' })
  await first.asked('two', 'reply', 'shop-1', { text: 'On it.' })
  const again = await heldBy(WORKING, { held: {}, path: first.path })
  expect(again.held()).toEqual({ 'php-1': 'one', 'shop-1': 'two' })
  expect(await again.asked('two', 'reply', 'php-1', { text: 'Me too.' })).toEqual(HAND_OVER)
})

test('a write is no decision while the file of the holders can not be read, and cmod gets the reason', async () => {
  const { asked, path } = await program({ branches: { one: WORKING } })
  new Database(path).run('DROP TABLE holders')
  await expect(asked('one', 'reply', 'php-1')).rejects.toThrow('no such table: holders')
})

test('threads the main session wrote in before its turn ended are free when the program starts after that end', async () => {
  const { held } = await program({ main: { ...IDLE, lastTurn: { at: SINCE } }, branches: { one: IDLE }, held: { 'php-1': MAIN, 'php-2': 'one' }, at: BEFORE })
  expect(held()).toEqual({ 'php-2': 'one' })
})

test('a thread that a session of the old version takes after the program started is refused to one of the new version', async () => {
  const { asked, old, held } = await heldBy(WORKING, { held: { 'php-2': 'two' }, at: BEFORE })
  old.push({ name: 'php-1', session: 'one', at: SINCE }, { name: 'php-2', session: 'one', at: '2025-12-30T00:00:00.000Z' })
  expect(await asked('two', 'reply', 'php-1', { text: 'On it.' })).toEqual(HAND_OVER)
  expect(held()).toEqual({ 'php-1': 'one', 'php-2': 'two' })
})

test('a thread the program gave up stays free, though the old version’s record still names its holder', async () => {
  const old = [{ name: 'php-1', session: 'one', at: BEFORE }]
  const { threads, asked, held } = await heldBy(ENDED, { old, held: {} })
  await asked('two', 'reply', 'shop-1', { text: 'On it.' })
  await threads.release('one')
  await asked('three', 'reply', 'shop-2', { text: 'On it.' })
  expect(held()).toEqual({ 'shop-1': 'two', 'shop-2': 'three' })
})

test('a holder that starts again after its end has its thread again', async () => {
  const { asked, change } = await heldBy(ENDED)
  expect(await labelThenReply(asked, 'two')).toEqual([READ_FIRST, READ_FIRST])
  await change('one', WORKING, 'running')
  expect(await labelThenReply(asked, 'two')).toEqual([HAND_OVER, HAND_OVER])
  await settle()
})
