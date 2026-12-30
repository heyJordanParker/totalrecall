import type { Cmod } from './followed.ts'
import { isCompaction, type ApiMessage } from './history.ts'
import type { FilteredRequest, RequestAnswer } from '../../src/protocol.ts'

export const FULL_CHARACTERS = 1_000_000
const MESSAGES = '/v1/messages'

const isFull = (messages: readonly ApiMessage[], limit: number): boolean => {
  let characters = 0
  return messages.some((message) => (characters += JSON.stringify(message).length) > limit)
}

export class BufferCleanup {
  constructor(
    private readonly call?: Cmod['call'],
    private readonly limit = FULL_CHARACTERS,
  ) {}

  check(request: FilteredRequest, answer: RequestAnswer): void {
    if (answer.body === undefined || request.path !== MESSAGES) return
    const session = request.headers['x-claude-code-session-id']
    const agent = request.headers['x-claude-code-agent-id']
    if (session === undefined || (agent !== undefined && agent !== 'main')) return
    const messages = (request.body as { messages?: ApiMessage[] }).messages
    if (!Array.isArray(messages) || messages.length === 0 || isCompaction(messages)) return
    if (!isFull(messages, this.limit)) return
    this.call?.('cmod/Sessions', 'compact', [session, {}, { as: { account: 'app+totalrecall' } }]).catch((error: unknown) =>
      console.error(`totalrecall: session ${session} is full, and cmod did not take the request to compact it, so its next step asks again: ${error instanceof Error ? error.message : String(error)}`),
    )
  }
}
