import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { Branches } from './branches.ts'
import { Chat } from './chat.ts'
import { Compactor } from './compactor.ts'
import { Filter } from './filter.ts'
import type { Cmod } from './followed.ts'
import type { Model } from './folds.ts'
import { Imports } from './import.ts'
import type { Senders } from './senders.ts'
import type { Tally } from './tally.ts'
import { Sessions } from './sessions.ts'

export const EVERYTHING = 'everything'
const LANDING_MS = 60_000
const SCOPES = new Set(['user', 'project', 'local'])

export type History = { readonly key: string; readonly chat: Chat; readonly compactor: Compactor; readonly sessions: Sessions; readonly imports: Imports; readonly branches: Branches; readonly filter: Filter }

export const folderOf = (root: string, key: string): string => {
  if (key === EVERYTHING) return root
  const [scope, name, ...place] = key.split('/')
  if (scope === undefined || !SCOPES.has(scope) || name === undefined || ['', '.', '..'].includes(name) || ['.', '..'].includes(place.join('/'))) throw new Error(`${key} is no history. A history is ${EVERYTHING}, or user, project, or local, then /<agent or team>, and for project and local /<place>.`)
  const placed = place.join('/')
  if ((scope === 'user') !== (placed === '')) throw new Error(`${key} is no history: user takes no place, and project and local take one.`)
  return join(root, 'histories', scope, encodeURIComponent(name), ...(placed === '' ? [] : [encodeURIComponent(placed)]))
}

const keysIn = (root: string): string[] => {
  const histories = join(root, 'histories')
  const list = (folder: string): string[] => (existsSync(folder) ? readdirSync(folder) : [])
  return [...SCOPES].flatMap((scope) =>
    list(join(histories, scope)).flatMap((name) =>
      scope === 'user' ? [`user/${decodeURIComponent(name)}`] : list(join(histories, scope, name)).map((place) => `${scope}/${decodeURIComponent(name)}/${decodeURIComponent(place)}`),
    ),
  )
}

export class Histories {
  private readonly open = new Map<string, History>()

  constructor(
    private readonly root: string,
    private readonly model: Model,
    private readonly senders: Senders,
    private readonly tally?: Tally,
    private readonly call?: Cmod['call'],
  ) {
    for (const key of [EVERYTHING, ...keysIn(root)]) this.get(key)
    setInterval(() => this.landStale(), LANDING_MS).unref()
  }

  landStale(now = new Date()): void {
    for (const history of this.open.values()) history.branches.landStale(now)
  }

  get(key: string = EVERYTHING): History {
    const known = this.open.get(key)
    if (known !== undefined) return known
    const folder = folderOf(this.root, key)
    mkdirSync(folder, { recursive: true })
    const chat = new Chat(folder)
    const compactor = new Compactor(chat, this.model)
    const sessions = new Sessions(join(folder, 'sessions'))
    const imports = new Imports(chat, sessions, join(folder, 'imported.json'))
    const branches = new Branches(join(folder, 'branches'), chat)
    const filter = new Filter(chat, compactor, sessions, this.senders, (session) => imports.has(session), branches, this.tally, this.call)
    chat.listen(compactor)
    const history = { key, chat, compactor, sessions, imports, branches, filter }
    this.open.set(key, history)
    return history
  }
}
