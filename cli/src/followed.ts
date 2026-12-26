import type { Connection } from '@cmodjs/core/rpc.js'

export type Cmod = Pick<Connection, 'call' | 'listen'>

type Process = { readonly status?: string; readonly hasBackgroundWork?: boolean }
type Status = { readonly process?: Process; readonly lastTurn?: { readonly at: string } }
type Entry = { readonly memory?: string; readonly history?: string; readonly agent?: string }
type Settings = { readonly recall?: string; readonly history?: string }
export type Session = Status & {
  readonly id: string
  readonly agent?: string
  readonly agentType?: string
  readonly instance?: string
  readonly parent?: string
  readonly isRunning?: boolean
  readonly device?: { readonly id: string }
  readonly metadata?: { readonly totalrecall?: Entry }
  readonly roleSettings?: { readonly totalrecall?: Settings }
}
export type Change = { readonly session: string; readonly part: string; readonly data?: Session | null; readonly status?: Status }
type Turn = { readonly prompt: { readonly text: string }; readonly openedAt: string; readonly closedAt?: string }
type Sent = { readonly session: string; readonly sentAt: string; readonly deliveredAt?: string; readonly failure?: unknown; readonly discarded?: unknown; readonly context?: { readonly tasks?: readonly string[] } }

type Work = { readonly turn: Turn; readonly mail: readonly Sent[] }

const SESSIONS = 'cmod/Sessions'
const NOT_HELD = -32098
const STARTS_WITHIN_MS = 600_000
const MAIL_READ = 50

const isNotHeld = (error: unknown): boolean => (error as { code?: unknown } | undefined)?.code === NOT_HELD
const isTurning = ({ process, lastTurn }: Status): boolean => (process?.status === 'running' || process?.status === 'waiting') && lastTurn === undefined

export class Followed {
  private session: Session | undefined
  private isMissing = false
  isFollowed = false
  private reading: Promise<void> | undefined
  private readonly heardMeanwhile: Change[] = []
  private turn: Turn | undefined
  private work: Work | undefined
  private isStale = false
  private looking: Promise<void> | undefined

  constructor(
    readonly id: string,
    private readonly cmod: Cmod,
    private readonly turnEnded: (followed: Followed, at: string) => void,
  ) {}

  get isKnown(): boolean {
    return this.session !== undefined
  }

  get agent(): string {
    return this.session?.agent ?? this.id
  }

  get device(): string | undefined {
    return this.session?.device?.id
  }

  get isBranch(): boolean {
    return this.session === undefined || this.session.instance !== undefined
  }

  get isRunning(): boolean {
    return this.session?.isRunning === true
  }

  get isWaiting(): boolean {
    return this.session?.process?.status === 'waiting'
  }

  get isInTurn(): boolean {
    return this.session !== undefined && isTurning(this.session)
  }

  get isIdle(): boolean {
    return this.session?.process?.status === 'ready' && this.session.process.hasBackgroundWork !== true
  }

  get hasBranches(): boolean | undefined {
    const { metadata, roleSettings, agentType } = this.session ?? {}
    const entry = metadata?.totalrecall ?? {}
    const own = entry.agent === undefined || entry.agent === agentType ? (roleSettings?.totalrecall ?? {}) : undefined
    const [memory, history] = [entry.memory ?? own?.recall, entry.history ?? own?.history]
    if (own === undefined && (memory === undefined || history === undefined)) return undefined
    return memory !== undefined && memory !== 'off' && history === 'branched'
  }

  worksSince(at: string): boolean {
    if (this.isMissing) return Date.now() - Date.parse(at) < STARTS_WITHIN_MS
    if (this.session === undefined) return true
    return !this.isWaiting && (this.isRunning || this.session.process?.status === 'starting')
  }

  isElsewhere(thread: string, at: string): boolean {
    if (this.work === undefined || this.session?.process?.hasBackgroundWork !== false) return false
    const { turn, mail } = this.work
    if (turn.prompt.text.includes(thread)) return false
    const isInTurn = (time: string): boolean => Date.parse(time) >= Date.parse(turn.openedAt)
    if (isInTurn(at)) return false
    return !mail.some((each) => each.session === this.id && each.context?.tasks?.includes(thread) && each.failure === undefined && each.discarded === undefined && (each.deliveredAt === undefined || isInTurn(each.deliveredAt)))
  }

  follow(): void {
    if (this.isFollowed) return
    this.isFollowed = true
    this.cmod.listen(SESSIONS, 'Change', (change) => this.hear(change as Change), {
      matcher: { session: this.id, part: ['running', 'status', 'metadata', 'mail', 'deleted'] },
      onMissed: () => void this.read().catch(() => undefined),
    })
    void this.read().catch(() => undefined)
  }

  async seen(): Promise<void> {
    if (!this.isKnown) {
      this.follow()
      await this.read()
    }
    await this.looking
  }

  hear(change: Change): void {
    if (this.reading !== undefined) this.heardMeanwhile.push(change)
    const { part, data, status } = change
    if (part === 'deleted' || data === null) {
      this.isMissing = true
      this.session = undefined
      this.moved()
    } else if (data !== undefined) this.has(data)
    else if (status !== undefined && this.session !== undefined) {
      const { process: _process, lastTurn: _lastTurn, ...kept } = this.session
      this.has({ ...kept, ...status })
    } else if (part === 'mail' && this.isWorking) this.look()
  }

  read(): Promise<void> {
    this.reading ??= this.cmod
      .call(SESSIONS, 'session', [this.id])
      .then(
        (session) => this.has(session as Session),
        (error: unknown) => {
          if (!isNotHeld(error)) throw error
          this.isMissing = true
        },
      )
      .finally(() => {
        this.reading = undefined
        for (const change of this.heardMeanwhile.splice(0)) this.hear(change)
      })
    return this.reading
  }

  private has(session: Session): void {
    const ended = this.session?.lastTurn?.at
    this.session = session
    this.isMissing = false
    if (session.lastTurn !== undefined && session.lastTurn.at !== ended) this.turnEnded(this, session.lastTurn.at)
    this.moved()
  }

  private get isWorking(): boolean {
    return this.isFollowed && this.isInTurn && this.session?.instance !== undefined
  }

  private moved(): void {
    if (this.isWorking) {
      if (this.work === undefined && this.looking === undefined) this.look()
      return
    }
    this.turn = undefined
    this.work = undefined
    this.isStale = true
  }

  private look(): void {
    this.work = undefined
    this.isStale = true
    this.looking ??= this.readWork()
      .catch(() => undefined)
      .finally(() => (this.looking = undefined))
  }

  private async readWork(): Promise<void> {
    while (this.isStale && this.isWorking) {
      this.isStale = false
      const turn = this.turn ?? (await this.openTurn())
      if (turn === undefined || this.isStale) continue
      this.turn = turn
      const mail = await this.mailSince(turn.openedAt)
      if (!this.isStale) this.work = { turn, mail }
    }
  }

  private async openTurn(): Promise<Turn | undefined> {
    const [last] = (await this.cmod.call(SESSIONS, 'read', [this.id, 'turns', { last: 1 }])) as readonly Turn[]
    return last?.closedAt === undefined ? last : undefined
  }

  private async mailSince(openedAt: string): Promise<readonly Sent[]> {
    for (let last = MAIL_READ; ; last *= 2) {
      const mail = (await this.cmod.call(SESSIONS, 'read', [this.id, 'mail', { last }])) as readonly Sent[]
      if (mail.length < last || Date.parse(mail[0]!.sentAt) < Date.parse(openedAt)) return mail
    }
  }
}
