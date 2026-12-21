import { expect, test } from 'bun:test'
import { Tally } from '../src/tally.ts'

test('each hour reports how much of the turns’ and the summaries’ input the cache held, then starts again', () => {
  const tally = new Tally()
  tally.add('summaries', { input_tokens: 10, cache_creation_input_tokens: 90, cache_read_input_tokens: 0 })
  tally.add('summaries', { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 90 })
  tally.add('turns', { input_tokens: 2, cache_creation_input_tokens: 8, cache_read_input_tokens: 990 })
  tally.add('turns', undefined)
  expect(tally.report()).toEqual([
    'totalrecall: 2 summaries in the last hour read 45.0% of their 200 input tokens from the cache',
    'totalrecall: 2 turns in the last hour read 99.0% of their 1000 input tokens from the cache',
  ])
  expect(tally.report()).toEqual([])
})
