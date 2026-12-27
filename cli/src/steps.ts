import { blocksOf, type ApiMessage } from './history.ts'
import type { Block } from './pool.ts'

const KEPT_CHARACTERS = 80_000
const PICTURE_CHARACTERS = 16_000
const THINKING = new Set(['thinking', 'redacted_thinking'])

const sizeOf = (blocks: readonly Block[]): number =>
  blocks.reduce((size, block) => {
    if (THINKING.has(block.type)) return size
    if (block.type === 'image' || block.type === 'document') return size + PICTURE_CHARACTERS
    if (Array.isArray(block['content'])) return size + sizeOf(block['content'] as Block[])
    return size + JSON.stringify(block).length
  }, 0)

const callsIn = (message: ApiMessage): string[] =>
  message.role === 'assistant' ? blocksOf(message).filter(({ type }) => type === 'tool_use').map((block) => String(block['id'])) : []

const opensStep = (messages: readonly ApiMessage[], index: number): boolean => callsIn(messages[index]!).length > 0 && messages[index - 1]?.role !== 'assistant'

export const stepOf = (messages: readonly ApiMessage[], start: number, call: string | undefined): number | undefined => {
  const at = call === undefined ? -1 : messages.findIndex((message, index) => index > start && callsIn(message).includes(call))
  return at === -1 ? undefined : at
}

export const lastCall = (messages: readonly ApiMessage[]): string | undefined => messages.flatMap(callsIn).at(-1)

export const newestSteps = (messages: readonly ApiMessage[], from: number): { readonly at: number; readonly call: string } | undefined => {
  const steps = messages.flatMap((_, index) => (index >= from && opensStep(messages, index) ? [index] : []))
  const sizes = steps.map((step, k) => messages.slice(step, steps[k + 1]).reduce((size, message) => size + sizeOf(blocksOf(message)), 0))
  let [first, size] = [steps.length - 1, sizes.at(-1) ?? 0]
  while (first > 0 && size + sizes[first - 1]! <= KEPT_CHARACTERS) size += sizes[(first -= 1)]!
  return first <= 0 ? undefined : { at: steps[first]!, call: callsIn(messages[steps[first]!]!)[0]! }
}

export const withoutThinking = (messages: readonly ApiMessage[], call: string | undefined): ApiMessage[] => {
  if (call === undefined) return [...messages]
  const last = messages.findIndex((message) => callsIn(message).includes(call))
  return messages.flatMap((message, index) => {
    if (message.role !== 'assistant' || (last !== -1 && index > last)) return [message]
    const content = blocksOf(message).filter(({ type }) => !THINKING.has(type))
    return content.length === 0 ? [] : [{ ...message, content }]
  })
}
