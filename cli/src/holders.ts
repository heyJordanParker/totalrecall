import { Database } from 'bun:sqlite'

export type Held = { readonly session: string; readonly at: string }
type Row = { readonly name: string; readonly session: string | null; readonly at: string }
export type OldHolder = Held & { readonly name: string }

const now = (): string => new Date().toISOString()

export class Holders {
  private readonly database: Database

  constructor(path: string) {
    this.database = new Database(path)
    this.database.run('PRAGMA journal_mode = WAL')
    this.database.run('PRAGMA synchronous = NORMAL')
    this.database.run('CREATE TABLE IF NOT EXISTS holders (agent TEXT NOT NULL, name TEXT NOT NULL, session TEXT, at TEXT NOT NULL, PRIMARY KEY (agent, name)) WITHOUT ROWID')
  }

  find(agent: string, name: string): Held | undefined {
    return this.database.query<Held, [string, string]>('SELECT session, at FROM holders WHERE agent = ? AND name = ? AND session IS NOT NULL').get(agent, name) ?? undefined
  }

  all(agent: string): Record<string, string> {
    const rows = this.database.query<Row, [string]>('SELECT name, session, at FROM holders WHERE agent = ? AND session IS NOT NULL').all(agent)
    return Object.fromEntries(rows.map(({ name, session }) => [name, session!]))
  }

  give(agent: string, name: string, session: string): void {
    this.database.query('INSERT OR REPLACE INTO holders VALUES (?, ?, ?, ?)').run(agent, name, session, now())
  }

  giveUp(session: string, until = now()): void {
    this.database.query('UPDATE holders SET session = NULL, at = ? WHERE session = ? AND at <= ?').run(now(), session, until)
  }

  takeOver(agent: string, old: readonly OldHolder[]): void {
    const take = this.database.query('INSERT INTO holders VALUES (?, ?, ?, ?) ON CONFLICT (agent, name) DO UPDATE SET session = excluded.session, at = excluded.at WHERE excluded.at > holders.at')
    this.database.transaction(() => {
      for (const { name, session, at } of old) take.run(agent, name, session, at)
    })()
  }
}
