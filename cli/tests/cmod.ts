import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BoardCall } from '@cmodjs/core/mod.js'
import type { Cmod, Session } from '../src/followed.ts'
import { Holders, type OldHolder } from '../src/holders.ts'
import type { Routed } from '../../src/protocol.ts'
import { Threads } from '../src/threads.ts'

export const MAIN = 'test-session'
export const AGENT = 'ag_architect'
export const BRANCHED = { totalrecall: { recall: 'user', history: 'branched' } }
const BEFORE = '2025-12-31T00:00:00.000Z'

export const process = (status: string, hasBackgroundWork = false) => ({ status, hasBackgroundWork })
export const ENDED = { isRunning: false }
export const IDLE = { isRunning: true, process: process('ready') }
export const WAITING = { isRunning: true, process: process('waiting') }
export const WORKING = { isRunning: true, process: process('running') }
const ENDS_A_TURN = { reason: 'answered', at: BEFORE }

export type Mail = { session: string; sentAt: string; deliveredAt?: string; failure?: string; discarded?: string; context: { tasks: string[] } }
type Turn = { prompt: { text: string }; openedAt: string; closedAt?: string }
type Fields = Partial<Omit<Session, 'id'>>
type Listener = { tell: (change: object) => unknown; session?: string; parts: readonly string[] }
export type Given = { main?: Fields; branches?: Record<string, Fields>; others?: Record<string, Fields>; held?: Record<string, string>; at?: string; mail?: Mail[]; turns?: Record<string, Turn[]>; inbox?: Record<string, object>; old?: OldHolder[]; path?: string; answersMs?: number }

export const channelOf = (thread: string): string => thread.split('-')[0]!
export const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 5; tick += 1) await new Promise((resolve) => setImmediate(resolve))
}

export const serving = (given: Given = {}) => {
  const sessions = new Map<string, Session>()
  const branch = (id: string, fields: Fields): void => void sessions.set(id, { id, agent: AGENT, instance: MAIN, parent: MAIN, device: { id: 'mac' }, metadata: { totalrecall: { memory: 'user', history: 'branched' } }, ...fields })
  sessions.set(MAIN, { id: MAIN, agent: AGENT, roleSettings: BRANCHED, device: { id: 'mac' }, ...(given.main ?? { ...IDLE, lastTurn: ENDS_A_TURN }) })
  for (const [id, fields] of Object.entries(given.branches ?? {})) branch(id, fields)
  for (const [id, fields] of Object.entries(given.others ?? {})) sessions.set(id, { id, isRunning: true, ...fields })
  const mail = [...(given.mail ?? [])]
  const turns = { ...given.turns }
  const old = [...(given.old ?? [])]
  const calls: string[] = []
  const silent = { sessions: false, reads: '' }
  const listeners = new Set<Listener>()
  const never = new Promise<never>(() => undefined)
  const answers: Record<string, (...args: never[]) => unknown> = {
    session: (id: string) => sessions.get(id) ?? Promise.reject(Object.assign(new Error(`No session ${id} on this computer.`), { code: -32098 })),
    sessions: ({ parent }: { parent: string }) => [...sessions.values()].filter((each) => each.parent === parent && each.isRunning === true).map(({ instance: _, ...each }) => each),
    read: (id: string, part: string, { last }: { last: number }) => (part === silent.reads ? Promise.reject(new Error('cmod does not answer')) : part === 'turns' ? (turns[id] ?? []).slice(-last) : mail.filter((each) => each.session === id).slice(-last)),
    thread: (_reader: string, id: string) => ({ message: { id, channel: channelOf(id) } }),
    inboxItems: (_reader: string, query?: { before?: string }) => given.inbox?.[query?.before ?? 'first'],
  }
  const cmod: Cmod = {
    call: async (name, method, params) => {
      calls.push([method, ...params.filter((each) => typeof each === 'string')].join(' '))
      return silent.sessions ? never : answers[method]!(...(params as never[]))
    },
    listen: (_name, _event, tell, options) => {
      const matcher = options!.matcher as { session?: string; part: readonly string[] }
      const listener = { tell: tell as Listener['tell'], ...(matcher.session === undefined ? {} : { session: matcher.session }), parts: matcher.part }
      listeners.add(listener)
      if (options!.initial !== undefined) for (const each of sessions.values()) if (each.isRunning === true && each.instance === undefined) tell({ session: each.id, part: 'running', data: each }, new AbortController().signal)
      return { remove: () => void listeners.delete(listener) }
    },
  }
  const tell = (session: string, change: { part: string }): void => {
    for (const listener of listeners) if (listener.parts.includes(change.part) && (listener.session === session || (listener.session === undefined && sessions.get(session)?.instance === undefined))) listener.tell({ session, ...change })
  }
  const path = given.path ?? join(mkdtempSync(join(tmpdir(), 'totalrecall-threads-')), 'holders.sqlite')
  const holders = new Holders(path)
  holders.takeOver(AGENT, Object.entries(given.held ?? {}).map(([name, session]) => ({ name, session, at: given.at ?? BEFORE })))
  const threads = new Threads(holders, cmod, async (agent) => (agent === AGENT ? old : []), given.answersMs)
  const methods = {
    decide: (call: BoardCall) => threads.decide(call),
    route: (mail: Routed, newBranch: string) => threads.route(mail, newBranch),
    release: (session: string) => threads.release(session),
  }
  return {
    threads,
    methods,
    holders,
    old,
    mail,
    turns,
    calls,
    silent,
    path,
    branch,
    asked: (session: string, method: string, ...args: unknown[]) => threads.decide({ session, method, args } as BoardCall),
    held: (): Record<string, string> => holders.all(AGENT),
    async change(id: string, fields: Fields, part = 'status'): Promise<void> {
      const { process: _process, lastTurn: _lastTurn, ...kept } = sessions.get(id)!
      sessions.set(id, { ...kept, ...fields })
      tell(id, part === 'status' ? { part, status: fields } as never : { part, data: sessions.get(id) } as never)
      await settle()
    },
    fileSays(roleSettings: Session['roleSettings']): void {
      sessions.set(MAIN, { ...sessions.get(MAIN)!, roleSettings: roleSettings! })
    },
    async got(each: Mail): Promise<void> {
      mail.push(each)
      tell(each.session, { part: 'mail' })
      await settle()
    },
  }
}
export type Program = ReturnType<typeof serving>

export const program = async (given: Given = {}): Promise<Program> => {
  const started = serving(given)
  await settle()
  return started
}
