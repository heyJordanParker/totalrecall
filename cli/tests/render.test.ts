import { expect, test } from 'bun:test'
import { chatBlocks, SUMMARY_BLOCK_LINES, TURN_BLOCK_LINES } from '../src/render.ts'
import { UNBUILT } from '../src/view.ts'

const summarized = (from: number, count: number): string[] => Array.from({ length: count }, (_, k) => `${from + k}+1|user: message ${from + k}`)
const waiting = (id: number): string => `${id}+1|user: message ${id}${UNBUILT}`

test('the cache mark ends the last whole block of lines that no longer change, so a summary that arrives keeps the text before the mark as it is', () => {
  const marked = {
    'one line without a summary after 10 summarized': chatBlocks([...summarized(0, 10), waiting(10), ...summarized(11, 9)], SUMMARY_BLOCK_LINES).marked,
    'one line without a summary among the first 4': chatBlocks([...summarized(0, 2), waiting(2), ...summarized(3, 9)], SUMMARY_BLOCK_LINES).marked,
    'every line summarized': chatBlocks(summarized(0, 20), SUMMARY_BLOCK_LINES).marked,
    'every line summarized, in a turn': chatBlocks(summarized(0, 20), TURN_BLOCK_LINES).marked,
  }
  expect(marked).toEqual({
    'one line without a summary after 10 summarized': 1,
    'one line without a summary among the first 4': -1,
    'every line summarized': 4,
    'every line summarized, in a turn': 1,
  })
})
