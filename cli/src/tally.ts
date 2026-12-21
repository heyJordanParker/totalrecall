import type { FoldUsage } from '../../src/protocol.ts'

type Count = { count: number; input: number; read: number }

export class Tally {
  private readonly kinds = new Map<string, Count>()

  add(kind: string, usage: FoldUsage | undefined): void {
    const { input_tokens = 0, cache_creation_input_tokens = 0, cache_read_input_tokens = 0 } = usage ?? {}
    const counted = this.kinds.get(kind) ?? { count: 0, input: 0, read: 0 }
    counted.count += 1
    counted.input += input_tokens + cache_creation_input_tokens + cache_read_input_tokens
    counted.read += cache_read_input_tokens
    this.kinds.set(kind, counted)
  }

  report(): string[] {
    const lines = [...this.kinds].map(([kind, { count, input, read }]) => `totalrecall: ${count} ${kind} in the last hour read ${input === 0 ? '0.0' : ((read / input) * 100).toFixed(1)}% of their ${input} input tokens from the cache`)
    this.kinds.clear()
    return lines
  }
}
