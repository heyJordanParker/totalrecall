import { appendFileSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Chat, Entry } from './chat.ts'

export const STALE_MS = 60 * 60 * 1000
const NAME_CHARACTERS = 80

type Branch = { readonly session: string; readonly steps: Entry[]; name: string; lastAt: number }

const nameOf = (steps: readonly Entry[]): string => {
  const asked = steps.find((step) => step.kind === 'user') ?? steps[0]
  return (asked?.text.split('\n').find((line) => line.trim() !== '') ?? '').trim().slice(0, NAME_CHARACTERS)
}

const stepText = (steps: readonly Entry[]): string => steps.map((step) => `${step.kind}: ${step.agent === undefined ? '' : `[${step.agent}] `}${step.text}`).join('\n\n')

const stepsIn = (path: string): Entry[] =>
  readFileSync(path, 'utf8')
    .split('\n')
    .flatMap((line) => {
      try {
        return line === '' ? [] : [JSON.parse(line) as Entry]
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
      const steps = stepsIn(join(folder, file))
      this.open.set(session, { session, steps, name: nameOf(steps), lastAt: Date.parse(steps.at(-1)?.date ?? '') || Date.now() })
    }
  }

  private path(session: string): string {
    return join(this.folder, `${encodeURIComponent(session)}.jsonl`)
  }

  add(session: string, step: Entry, now = new Date()): void {
    const dated = { ...step, date: step.date ?? now.toISOString() }
    const branch = this.open.get(session) ?? { session, steps: [], name: '', lastAt: 0 }
    branch.steps.push(dated)
    branch.name = nameOf(branch.steps)
    branch.lastAt = now.getTime()
    this.open.set(session, branch)
    appendFileSync(this.path(session), `${JSON.stringify(dated)}\n`)
  }

  land(session: string, now = new Date()): void {
    const branch = this.open.get(session)
    if (branch === undefined) return
    this.open.delete(session)
    this.chat.logBlock(branch.steps, now)
    rmSync(this.path(session), { force: true })
  }

  landStale(now = new Date()): void {
    for (const branch of this.open.values()) if (now.getTime() - branch.lastAt >= STALE_MS) this.land(branch.session, now)
  }

  shown(except?: string): string {
    const others = [...this.open.values()].filter((branch) => branch.session !== except)
    if (others.length === 0) return ''
    return `\nOpen branches, turns other sessions of this history still run, which land in the chat when they end:\n${others.map((branch) => `- ${JSON.stringify(branch.name)}: mcp__totalrecall__zoom(${JSON.stringify(branch.name)}) reads its steps so far`).join('\n')}`
  }

  read(name: string): string | undefined {
    const branch = [...this.open.values()].find((each) => each.name === name)
    return branch === undefined ? undefined : stepText(branch.steps)
  }

  own(session: string): string {
    const branch = this.open.get(session)
    if (branch === undefined) return ''
    return `\n\nThis session's turn so far, not yet in the chat:\n${stepText(branch.steps)}`
  }
}
