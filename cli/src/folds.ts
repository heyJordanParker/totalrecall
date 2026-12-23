import type { Fold, FoldAnswer, FoldLine, Pulled } from '../../src/protocol.ts'
import type { Tally } from './tally.ts'

export const HOLD_MS = 30_000
export const ANSWER_MS = 600_000
const POLL_MS = 20_000
export const PULL_BYTES = 3 * 1024 * 1024

export type Model = (fold: Fold) => Promise<FoldAnswer>

type Waiting = { readonly id: number; readonly fold: Fold; readonly resolve: (answer: FoldAnswer) => void; handedAt: number }

export class Folds {
  private readonly waiting: Waiting[] = []
  private readonly handed = new Map<number, Waiting>()
  private readonly pulls: (() => void)[] = []
  private holder: { readonly session: string; readonly at: number } | undefined

  constructor(
    private readonly tally: Tally,
    private readonly pollMs = POLL_MS,
    private nextId = Date.now(),
  ) {}

  readonly complete: Model = (fold) =>
    new Promise((resolve) => {
      this.waiting.push({ id: this.nextId++, fold, resolve, handedAt: 0 })
      for (const wake of this.pulls.splice(0)) wake()
    })

  async pull(session: string, working: readonly number[], lines: readonly FoldLine[], signal?: AbortSignal): Promise<Pulled> {
    for (const { id, answer } of lines) this.answer(id, answer)
    if (lines.length > 0) await new Promise((resolve) => setImmediate(resolve))
    const now = Date.now()
    if (this.holder !== undefined && this.holder.session !== session && now - this.holder.at < HOLD_MS) return { waitMs: HOLD_MS }
    this.holder = { session, at: now }
    this.reclaim((each) => now - each.handedAt >= ANSWER_MS || !working.includes(each.id))
    if (this.waiting.length > 0 || working.length > 0 || lines.length > 0) return this.hand(now)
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
    return isWoken && signal?.aborted !== true ? this.hand(Date.now()) : { waitMs: 0 }
  }

  private hand(now: number): Pulled {
    const folds = this.waiting.splice(0, this.fitting()).map((next) => {
      next.handedAt = now
      this.handed.set(next.id, next)
      return { ...next.fold, id: next.id }
    })
    return { folds, isMore: this.waiting.length > 0 }
  }

  private answer(id: number, answer: FoldAnswer): void {
    const at = this.waiting.findIndex((each) => each.id === id)
    const fold = this.handed.get(id) ?? this.waiting[at]
    if (fold === undefined) return
    this.handed.delete(id)
    if (at !== -1) this.waiting.splice(at, 1)
    this.tally.add('summaries', answer.usage)
    fold.resolve(answer)
  }

  // cmod refuses an answer over 4 MiB, and a refused pull asks for the same folds again.
  private fitting(): number {
    let bytes = 0
    const over = this.waiting.findIndex(({ fold }, index) => (bytes += Buffer.byteLength(JSON.stringify(fold))) > PULL_BYTES && index > 0)
    return over === -1 ? this.waiting.length : over
  }

  private reclaim(isLost: (handed: Waiting) => boolean): void {
    for (const handed of [...this.handed.values()].filter(isLost).sort((a, b) => b.id - a.id)) {
      this.handed.delete(handed.id)
      this.waiting.unshift(handed)
    }
  }
}
