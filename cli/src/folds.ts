import type { Fold, FoldAnswer, Pulled } from '../../src/protocol.ts'

export const HOLD_MS = 30_000
export const ANSWER_MS = 600_000
const POLL_MS = 20_000

export type Model = (fold: Fold) => Promise<FoldAnswer>

type Waiting = { readonly id: number; readonly fold: Fold; readonly resolve: (answer: FoldAnswer) => void; handedAt: number }

export class Folds {
  private nextId = 0
  private readonly waiting: Waiting[] = []
  private readonly handed = new Map<number, Waiting>()
  private readonly pulls: (() => void)[] = []
  private holder: { readonly session: string; readonly at: number } | undefined
  private readonly used = { folds: 0, input: 0, read: 0 }

  constructor(private readonly pollMs = POLL_MS) {}

  readonly complete: Model = (fold) =>
    new Promise((resolve) => {
      this.waiting.push({ id: this.nextId++, fold, resolve, handedAt: 0 })
      for (const wake of this.pulls.splice(0)) wake()
    })

  async pull(session: string, signal?: AbortSignal): Promise<Pulled> {
    const now = Date.now()
    if (this.holder !== undefined && this.holder.session !== session && now - this.holder.at < HOLD_MS) return { waitMs: HOLD_MS }
    this.holder = { session, at: now }
    this.reclaim(now)
    const next = this.waiting.shift()
    if (next !== undefined) {
      next.handedAt = now
      this.handed.set(next.id, next)
      return { fold: { ...next.fold, id: next.id } }
    }
    const isWoken = await new Promise<boolean>((resolve) => {
      const stop = (): void => {
        clearTimeout(timer)
        const at = this.pulls.indexOf(wake)
        if (at !== -1) this.pulls.splice(at, 1)
        resolve(false)
      }
      const timer = setTimeout(stop, this.pollMs)
      const wake = (): void => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', stop)
        resolve(true)
      }
      signal?.addEventListener('abort', stop, { once: true })
      this.pulls.push(wake)
    })
    this.holder = { session, at: Date.now() }
    return isWoken && signal?.aborted !== true ? this.pull(session, signal) : { waitMs: 0 }
  }

  answer(id: number, answer: FoldAnswer): void {
    const handed = this.handed.get(id)
    if (handed === undefined) return
    this.handed.delete(id)
    const { input_tokens = 0, cache_creation_input_tokens = 0, cache_read_input_tokens = 0 } = answer.usage ?? {}
    this.used.folds += 1
    this.used.input += input_tokens + cache_creation_input_tokens + cache_read_input_tokens
    this.used.read += cache_read_input_tokens
    handed.resolve(answer)
  }

  report(): string | undefined {
    const { folds, input, read } = this.used
    if (folds === 0) return undefined
    Object.assign(this.used, { folds: 0, input: 0, read: 0 })
    return `totalrecall: ${folds} summaries in the last hour read ${input === 0 ? '0.0' : ((read / input) * 100).toFixed(1)}% of their ${input} input tokens from the cache`
  }

  private reclaim(now: number): void {
    for (const handed of [...this.handed.values()].filter((each) => now - each.handedAt >= ANSWER_MS).reverse()) {
      this.handed.delete(handed.id)
      this.waiting.unshift(handed)
    }
  }
}
