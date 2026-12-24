import type { BoardCall } from '../node_modules/@cmodjs/core/mod.js'

export type Holders = Readonly<Record<string, string>>
export type Decision = { readonly refuse: string } | { readonly takes: string } | { readonly lists: (thread: string) => boolean } | undefined

export const HEARD = /^(inbox\.items|reply|edit|delete|move|label|react|tasks\.(create|claim|release|complete|fail|block|unblock|cancel|reopen|assign))$/

export const channelKey = (channel: string): string => `#${channel}`

export const isThread = (name: string): boolean => name.startsWith('th_')

const threadOf = (id: string): string => /^th_[a-z2-7]{12}/.exec(id)?.[0] ?? id

export const idsOf = (thread: string): object => ({ args: new RegExp(`^${thread.replace(/\W/g, '\\$&')}`) })

export const threadIn = ({ method, args: [target] }: BoardCall): string | undefined => {
  if (typeof target === 'string') return method === 'tasks.create' ? undefined : threadOf(target)
  const re = (target as { readonly re?: unknown } | null | undefined)?.re
  return typeof re === 'string' ? threadOf(re) : undefined
}

export const decide = (call: BoardCall, holders: Holders, main: string, yielding?: string): Decision => {
  if (call.method === 'inbox.items') return { lists: (thread) => (holders[thread] ?? main) === call.session }
  const thread = threadIn(call)
  if (thread === undefined) return undefined
  const holder = holders[thread]
  if (holder === call.session) return undefined
  const isYielding = holder !== undefined && holder === yielding
  if (call.method === 'thread') return isYielding ? { takes: thread } : undefined
  if (holder === undefined) return { takes: thread }
  if (isYielding) return { refuse: `Another branch of you worked on #${thread}. Read it with cmod board read ${thread}, and it is yours. Then write what it still lacks.` }
  return { refuse: `${holder === main ? 'your main session' : 'another branch of you'} works on #${thread}. Hand it your words: cmod sessions send ${holder} "<your words>"` }
}
