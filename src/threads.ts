import type { BoardCall } from '../node_modules/@cmodjs/core/mod.js'

export type Holders = Readonly<Record<string, string>>
export type Decision = { readonly refuse: string } | { readonly takes: string } | { readonly lists: (thread: string) => boolean } | undefined

export const HEARD = /^(inbox\.(items|catchUp)|reply|edit|delete|move|label|react|tasks\.(create|claim|release|complete|fail|block|unblock|cancel|reopen|assign))$/

const threadOf = (id: string): string => /^th_[a-z2-7]{12}/.exec(id)?.[0] ?? id

const threadWrittenBy = ({ method, args: [target] }: BoardCall): string | undefined => {
  if (typeof target === 'string') return method === 'tasks.create' ? undefined : threadOf(target)
  const re = (target as { readonly re?: unknown } | null | undefined)?.re
  return typeof re === 'string' ? threadOf(re) : undefined
}

export const decide = (call: BoardCall, holders: Holders, main: string): Decision => {
  if (call.method === 'inbox.items') return { lists: (thread) => (holders[thread] ?? main) === call.session }
  if (call.method === 'inbox.catchUp') return call.session === main ? undefined : { refuse: 'it shows threads other branches of you work on. Run cmod board inbox --unread, which lists yours' }
  const thread = threadWrittenBy(call)
  if (thread === undefined) return undefined
  const holder = holders[thread]
  if (holder === undefined) return { takes: thread }
  if (holder === call.session) return undefined
  return { refuse: `${holder === main ? 'your main session' : 'another branch of you'} works on #${thread}. Hand it your words: cmod sessions send ${holder} "<your words>"` }
}
