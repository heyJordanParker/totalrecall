import { expect, setSystemTime, test } from 'bun:test'
import type { ApiMessage } from '../src/history.ts'
import type { Block } from '../src/pool.ts'
import { chatBlocks, TURN_BLOCK_LINES } from '../src/render.ts'
import { CONTEXT, replay, settle } from './replay.ts'

const text = (value: string): Block => ({ type: 'text', text: value })
const SKILLS = `The following skills are available for use with the Skill tool:\n\n- commit: ${'c'.repeat(10_000)}`
const status = text('<system-reminder>\n# gitStatus\nOn branch main\n</system-reminder>')
const hook = (source: string): Block => text(`<system-reminder>\nSessionStart:${source} hook success: ${'n'.repeat(6000)}\n</system-reminder>`)
const BEFORE: ApiMessage[] = [{ role: 'user', content: [CONTEXT, status, hook('startup'), text('Plan the work.')] }, { role: 'system', content: [text(SKILLS)] }]

test('the first turn after a /compact that changes a session’s own notes reads the system prompt, the files, and the lists from the cache', async () => {
  const { chat, send } = replay()
  const emptied = (): ApiMessage[] => [
    { role: 'user', content: [text(chatBlocks(chat.rendered(), TURN_BLOCK_LINES).blocks.map((block) => block['text']).join(''))] },
    { role: 'user', content: [CONTEXT, status, hook('compact'), text('Go on.')] },
  ]
  const asked = send('alone', BEFORE).then(() => send('alone', emptied()))
  await settle()
  const { read } = await asked
  setSystemTime()
  expect(read).toBeGreaterThan(20_000 + 30_000 + 10_000)
})
