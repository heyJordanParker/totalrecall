import { appendFileSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Chat, Entry } from './chat.ts'
import { OWN_TURN } from './history.ts'

export const STALE_MS = 60 * 60 * 1000
const NAME_CHARACTERS = 80

type Branch = { readonly session: string; readonly steps: Stored[]; readonly copyOf?: string; name: string; lastAt: number; landed: number }
type Stored = Entry & { readonly copyOf?: string }
type Landed = { readonly landed: number }

const nameOf = (steps: readonly Entry[]): string => {
  const asked = steps.find((step) => step.kind === 'user') ?? steps[0]
  return (asked?.text.split('\n').find((line) => line.trim() !== '') ?? '').trim().slice(0, NAME_CHARACTERS).trimEnd()
}

const clock = (date: string | undefined): string => new Date(date ?? Date.now()).toLocaleTimeString('sv-SE').slice(0, 5)

const stepText = (steps: readonly Entry[]): string => steps.map((step) => `${step.kind}: ${step.agent === undefined ? '' : `[${step.agent}] `}${step.text}`).join('\n\n')

const linesIn = (path: string): (Stored | Landed)[] =>
  readFileSync(path, 'utf8')
    .split('\n')
    .flatMap((line) => {
      try {
        return line === '' ? [] : [JSON.parse(line) as Stored | Landed]
      } catch {
        return []
      }
    })

export class Branches {
  private readonly open = new Map<string, Branch>()

  constructor(
    private readonly folder: string,
    private readonly chat: Chat,
  ) {
    mkdirSync(folder, { recursive: true })
    for (const file of readdirSync(folder).filter((each) => each.endsWith('.jsonl'))) {
      const session = decodeURIComponent(file.slice(0, -'.jsonl'.length))
      const lines = linesIn(join(folder, file))
      const steps = lines.filter((line): line is Stored => !('landed' in line))
      const landed = lines.findLast((line): line is Landed => 'landed' in line)?.landed ?? 0
      const copyOf = steps[0]?.copyOf
      this.open.set(session, { session, steps, ...(copyOf === undefined ? {} : { copyOf }), name: nameOf(steps), lastAt: Date.parse(steps.at(-1)?.date ?? '') || Date.now(), landed })
    }
  }

  private path(session: string): string {
    return join(this.folder, `${encodeURIComponent(session)}.jsonl`)
  }

  add(session: string, step: Entry, now = new Date(), copyOf?: string): void {
    const dated = { ...step, date: step.date ?? now.toISOString() }
    const branch = this.open.get(session) ?? { session, steps: [], ...(copyOf === undefined ? {} : { copyOf }), name: '', lastAt: 0, landed: 0 }
    branch.steps.push(dated)
    branch.name = nameOf(branch.steps)
    branch.lastAt = now.getTime()
    this.open.set(session, branch)
    appendFileSync(this.path(session), `${JSON.stringify(branch.copyOf === undefined ? dated : { ...dated, copyOf: branch.copyOf })}\n`)
  }

  land(session: string, now = new Date()): void {
    const branch = this.open.get(session)
    if (branch === undefined) return
    this.open.delete(session)
    this.log(branch, branch.steps.length, now)
    rmSync(this.path(session), { force: true })
  }

  landAllBut(session: string, newest: number, now = new Date()): void {
    const branch = this.open.get(session)
    if (branch === undefined || branch.steps.length - newest <= branch.landed) return
    this.log(branch, branch.steps.length - newest, now)
    appendFileSync(this.path(session), `${JSON.stringify({ landed: branch.landed } satisfies Landed)}\n`)
  }

  private log(branch: Branch, upto: number, now: Date): void {
    const steps = branch.steps.slice(branch.landed, upto)
    branch.landed = upto
    if (steps.length === 0) return
    const heading = { kind: 'note' as const, text: `Branch ${JSON.stringify(branch.name)} ran beside the main session, ${clock(steps[0]!.date)} to ${clock(steps.at(-1)!.date)}:`, date: steps[0]!.date ?? now.toISOString() }
    this.chat.logBlock(branch.copyOf === undefined ? steps : [heading, ...steps], now)
  }

  landStale(now = new Date()): void {
    for (const branch of this.open.values()) if (now.getTime() - branch.lastAt >= STALE_MS) this.land(branch.session, now)
  }

  shown(except?: string): string {
    const others = [...this.open.values()].filter((branch) => branch.session !== except)
    if (others.length === 0) return ''
    return `\nOpen branches, turns other sessions of this history still run, which land in the chat when they end:\n${others.map((branch) => `- ${JSON.stringify(branch.name)}: mcp__totalrecall__zoom(${JSON.stringify(branch.name)}) reads its steps so far`).join('\n')}`
  }

  opened(except: string): { readonly session: string; readonly line: string }[] {
    return [...this.open.values()]
      .filter((branch) => branch.copyOf !== undefined && branch.session !== except)
      .map((branch) => ({ session: branch.session, line: `Branch ${JSON.stringify(branch.name)} opened at ${clock(branch.steps[0]?.date)}.\nmcp__totalrecall__zoom(${JSON.stringify(branch.name)}) reads its steps so far.` }))
  }

  read(name: string): string | undefined {
    const branch = [...this.open.values()].find((each) => each.name === name)
    return branch === undefined ? undefined : stepText(branch.steps)
  }

  own(session: string): string {
    const branch = this.open.get(session)
    if (branch === undefined) return ''
    return `\n\n${OWN_TURN}\n${stepText(branch.steps.slice(branch.landed))}`
  }
}
