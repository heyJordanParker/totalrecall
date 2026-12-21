export type Block = { type: string; [field: string]: unknown }

export type StreamEvent = {
  type: string
  index?: number
  content_block?: Block
  delta?: { type?: string; text?: string; thinking?: string; signature?: string; partial_json?: string; stop_reason?: string }
  error?: { type?: string; message?: string }
}


export class PoolError extends Error {
  constructor(
    message: string,
    readonly isLasting: boolean,
    readonly retryAfterMs: number | undefined,
  ) {
    super(message)
  }
}

export class Accumulator {
  private readonly blocks: Block[] = []
  private readonly json: string[] = []
  stopReason: string | undefined

  add(event: StreamEvent): void {
    if (event.type === 'error') {
      throw new PoolError(`${event.error?.type ?? 'error'}: ${event.error?.message ?? ''}`, event.error?.type === 'invalid_request_error', undefined)
    }
    if (event.type === 'content_block_start' && event.index !== undefined && event.content_block !== undefined) {
      this.blocks[event.index] = { ...event.content_block }
      this.json[event.index] = ''
    }
    if (event.type === 'content_block_delta' && event.index !== undefined && event.delta !== undefined) {
      const block = this.blocks[event.index]
      const { delta } = event
      if (block === undefined) return
      if (delta.type === 'text_delta') block['text'] = `${String(block['text'] ?? '')}${delta.text ?? ''}`
      if (delta.type === 'thinking_delta') block['thinking'] = `${String(block['thinking'] ?? '')}${delta.thinking ?? ''}`
      if (delta.type === 'signature_delta') block['signature'] = delta.signature ?? ''
      if (delta.type === 'input_json_delta') this.json[event.index] = `${this.json[event.index] ?? ''}${delta.partial_json ?? ''}`
    }
    if (event.type === 'content_block_stop' && event.index !== undefined && this.json[event.index]) {
      this.blocks[event.index]!['input'] = JSON.parse(this.json[event.index]!)
    }
    if (event.type === 'message_delta' && event.delta?.stop_reason !== undefined) this.stopReason = event.delta.stop_reason
  }

  get content(): Block[] {
    return this.blocks.filter((block) => block !== undefined)
  }
}

export const textOf = (content: readonly Block[]): string =>
  content
    .filter((block) => block.type === 'text')
    .map((block) => String(block['text'] ?? ''))
    .join('')
    .trim()
