import { expect, jest, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chat } from '../src/chat.ts'
import { BufferCleanup } from '../src/cleanup.ts'
import { Compactor } from '../src/compactor.ts'
import { Filter } from '../src/filter.ts'
import { filterOn } from '../src/routes.ts'
import { Senders } from '../src/senders.ts'
import { Sessions } from '../src/sessions.ts'
import type { FilterMetadata } from '../../src/protocol.ts'

const DEVICE = 'mac:/work'
const TOOLS = [{ name: 'Bash', description: 'Runs a command.', input_schema: { type: 'object' } }]
const said = (text: string) => ({ role: 'user', content: [{ type: 'text', text }] })
const pictureStep = (id: string, characters: number) => [
  { role: 'assistant', content: [{ type: 'tool_use', id, name: 'Read', input: { file_path: '/shot.png' } }] },
  { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'x'.repeat(characters) } }] }] },
]
const FULL = [said('read the shots'), ...pictureStep('t1', 1_100_000)]
const asked = (session: string) => ['cmod/Sessions', 'compact', [session, {}, { as: { account: 'app+totalrecall' } }]]

const setup = () => {
  const folder = mkdtempSync(join(tmpdir(), 'totalrecall-cleanup-'))
  const chat = new Chat(folder)
  const compactor = new Compactor(chat, () => new Promise<never>(() => {}), () => Promise.resolve())
  chat.listen(compactor)
  const filter = new Filter(chat, compactor, new Sessions(join(folder, 'sessions')), new Senders(async () => { throw new Error('no cmod in this test') }))
  const cmod = { called: [] as unknown[][], refusal: undefined as Error | undefined }
  const cleanup = new BufferCleanup(async (...call) => {
    cmod.called.push(call)
    if (cmod.refusal !== undefined) throw cmod.refusal
    return null
  })
  const on = filterOn({ get: () => ({ filter }) } as never, cleanup)
  let requests = 0
  const ask = (messages: unknown[], { session = 's1', path = '/v1/messages', headers = {}, metadata }: { session?: string; path?: string; headers?: Record<string, string>; metadata?: FilterMetadata } = {}) =>
    on.request(
      { request: { id: `r${(requests += 1)}`, path, headers: { 'x-claude-code-session-id': session, ...headers }, body: { model: 'claude-opus-5-5', system: [], tools: TOOLS, messages } } },
      metadata ?? { session, device: DEVICE, history: 'everything' },
    )
  return { cmod, ask }
}

test('a conversation that passes 1,000,000 characters is compacted at its turn’s end, and one below it goes on', async () => {
  const { cmod, ask } = setup()
  const small = [said('read the shots'), ...pictureStep('t1', 600_000)]
  await ask(small)
  expect(cmod.called).toEqual([])
  const answer = await ask([...small, ...pictureStep('t2', 600_000)])
  expect(answer.body).toBeDefined()
  expect(cmod.called).toEqual([asked('s1')])
})

test('a context that opens in the middle of a turn, and that this turn fills, is compacted', async () => {
  const { cmod, ask } = setup()
  await ask([said('<chat>\n0+1|user: read the shots\n</chat>'), ...pictureStep('t1', 1_100_000)])
  expect(cmod.called).toEqual([asked('s1')])
})

test('a full branch is compacted by its own id', async () => {
  const { cmod, ask } = setup()
  await ask(FULL, { session: 'b1', metadata: { session: 's1', device: DEVICE, history: 'everything', branched: true } })
  expect(cmod.called).toEqual([asked('b1')])
})

test('a subagent, a token count, a compaction’s own request, a session without recall, and a history still waiting for its summaries ask for no compaction', async () => {
  const { cmod, ask } = setup()
  await ask(FULL, { headers: { 'x-claude-code-agent-id': 'a1' } })
  await ask(FULL, { path: '/v1/messages/count_tokens' })
  await ask([...FULL, said('Your task is to create a detailed summary of the conversation so far')])
  await ask(FULL, { metadata: { strip: true } })
  expect(await ask([said('x'.repeat(1_100_000)), { role: 'assistant', content: [{ type: 'text', text: 'read it' }] }, said('go on')], { session: 'joins' })).toEqual({})
  expect(cmod.called).toEqual([])
})

test('a compaction cmod refuses is logged, the step goes out, and the next step asks again', async () => {
  const { cmod, ask } = setup()
  const errors = jest.spyOn(console, 'error')
  const logged = new Promise<unknown>((resolve) => errors.mockImplementation(resolve))
  cmod.refusal = new Error('cmod is restarting')
  const answer = await ask(FULL)
  expect(answer.body).toBeDefined()
  expect(await logged).toBe('totalrecall: session s1 is full, and cmod did not take the request to compact it, so its next step asks again: cmod is restarting')
  errors.mockRestore()
  cmod.refusal = undefined
  await ask([...FULL, ...pictureStep('t2', 10)])
  expect(cmod.called).toEqual([asked('s1'), asked('s1')])
})
