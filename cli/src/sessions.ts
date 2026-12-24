import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Tool } from './filter.ts'
import { sharedFrom, sharedText, type SharedStart } from './start.ts'
import { turnFrom, turnText, type OpenTurn } from './turn.ts'

const linesIn = (path: string): string[] | undefined => (existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter((line) => line !== '') : undefined)

const replace = (path: string, text: string): void => {
  writeFileSync(`${path}.tmp`, text)
  renameSync(`${path}.tmp`, path)
}

export class Sessions {
  private readonly seen = new Map<string, string[]>()
  private readonly ever = new Map<string, Set<string>>()

  constructor(private readonly folder: string) {
    mkdirSync(folder, { recursive: true })
  }

  private path(history: string, kind: 'keys' | 'logged' | 'turn' | 'tools' | 'asked' | 'shared' = 'keys'): string {
    return join(this.folder, `${encodeURIComponent(history)}.${kind}`)
  }

  histories(): string[] {
    return readdirSync(this.folder)
      .filter((file) => file.endsWith('.keys'))
      .map((file) => decodeURIComponent(file.slice(0, -'.keys'.length)))
  }

  keys(history: string): string[] {
    const known = this.seen.get(history)
    if (known !== undefined) return known
    const keys = linesIn(this.path(history)) ?? []
    this.seen.set(history, keys)
    return keys
  }

  logged(history: string): ReadonlySet<string> {
    return this.everLogged(history)
  }

  log(history: string, key: string): void {
    const logged = this.everLogged(history)
    if (logged.has(key)) return
    logged.add(key)
    appendFileSync(this.path(history, 'logged'), `${key}\n`)
  }

  private everLogged(history: string): Set<string> {
    const known = this.ever.get(history)
    if (known !== undefined) return known
    const path = this.path(history, 'logged')
    const kept = linesIn(path)
    const logged = new Set(kept ?? this.keys(history))
    if (kept === undefined) writeFileSync(path, [...logged].map((key) => `${key}\n`).join(''))
    this.ever.set(history, logged)
    return logged
  }

  keep(history: string, keys: readonly string[], from: number): void {
    const kept = this.keys(history)
    if (from === kept.length) {
      if (keys.length === 0) return
      kept.push(...keys)
      appendFileSync(this.path(history), keys.map((key) => `${key}\n`).join(''))
      return
    }
    kept.splice(from, kept.length - from, ...keys)
    writeFileSync(this.path(history), kept.map((key) => `${key}\n`).join(''))
  }

  turn(history: string, device: string): OpenTurn | undefined {
    const path = this.path(history, 'turn')
    return existsSync(path) ? turnFrom(readFileSync(path, 'utf8'), device) : undefined
  }

  keepTurn(history: string, turn: OpenTurn | undefined): void {
    const path = this.path(history, 'turn')
    if (turn === undefined) return rmSync(path, { force: true })
    replace(path, turnText(turn))
  }

  asked(history: string): string | undefined {
    const path = this.path(history, 'asked')
    return existsSync(path) ? readFileSync(path, 'utf8') : undefined
  }

  keepAsked(history: string, asked: string): void {
    replace(this.path(history, 'asked'), asked)
  }

  shared(history: string): SharedStart | undefined {
    const path = this.path(history, 'shared')
    return existsSync(path) ? sharedFrom(readFileSync(path, 'utf8')) : undefined
  }

  keepShared(history: string, shared: SharedStart): void {
    replace(this.path(history, 'shared'), sharedText(shared))
  }

  tools(history: string): Tool[] {
    return (linesIn(this.path(history, 'tools')) ?? []).map((line) => JSON.parse(line) as Tool)
  }

  keepTools(history: string, tools: readonly Tool[]): void {
    replace(this.path(history, 'tools'), tools.map((tool) => `${JSON.stringify(tool)}\n`).join(''))
  }
}
