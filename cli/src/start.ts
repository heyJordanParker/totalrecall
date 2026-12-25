import { differences, type OwnShared, type Shared } from './instructions.ts'
import { LISTS } from './lists.ts'
import type { Block } from './pool.ts'
import { movedTools, toolChanges, type OwnTools, type StartTool } from './tools.ts'

export type Start = { readonly system?: readonly Block[] | undefined; readonly shared: Shared | undefined; readonly tools?: readonly StartTool[] | undefined }
export type Own = Omit<Start, 'tools' | 'shared'> & { readonly shared: OwnShared | undefined; readonly tools: OwnTools | undefined }
type OtherStart = Start & { readonly saved: number }
export type SharedStart = Start & { readonly others: readonly OtherStart[] }

export type SavedStart = { readonly system?: readonly Block[] | undefined; readonly shared?: { readonly words: string; readonly files: [string, string][]; readonly lists: [string, string][]; readonly notes?: readonly string[] | undefined } | undefined; readonly tools?: readonly StartTool[] | undefined }
type SavedShared = SavedStart & { readonly others: readonly (SavedStart & { readonly saved: number })[] }

const CACHE_LASTS_MS = 3600e3

export const savedStart = ({ system, shared, tools }: Start): object => ({
  system,
  tools,
  ...(shared === undefined ? {} : { shared: { words: shared.rules.words, files: [...shared.rules.files], lists: [...shared.lists].map(([list, text]) => [list.name, text]), notes: shared.notes } }),
})

export const startFrom = ({ system, shared, tools }: SavedStart): Start => ({
  system,
  tools,
  shared: shared === undefined ? undefined : { rules: { words: shared.words, files: new Map(shared.files) }, lists: new Map(shared.lists.map(([name, sent]) => [LISTS.find((list) => list.name === name)!, sent])), notes: shared.notes },
})

export const sharedText = ({ others, ...start }: SharedStart): string => JSON.stringify({ ...savedStart(start), others: others.map(({ saved, ...other }) => ({ saved, ...savedStart(other) })) })

export const sharedFrom = (text: string): SharedStart => {
  const { others, ...start } = JSON.parse(text) as SavedShared
  return { ...startFrom(start), others: others.map(({ saved, ...other }) => ({ ...startFrom(other), saved })) }
}

export const isEqual = (one: unknown, other: unknown): boolean => JSON.stringify(one) === JSON.stringify(other)

export const lengthOf = (texts: readonly string[]): number => texts.reduce((total, text) => total + text.length, 0)

export const promptTexts = (prompt: readonly Block[]): string[] => prompt.map((block) => String(block['text']))

const startTexts = ({ shared, tools = [] }: Start): string[] => [...(shared === undefined ? [] : [shared.rules.words, ...shared.rules.files.values(), ...shared.lists.values(), ...(shared.notes ?? [])]), ...tools.map(({ tool }) => JSON.stringify(tool))]

const isMissingIn = (kept: Start, { system, shared }: Own): boolean =>
  (system !== undefined && kept.system === undefined) || (shared !== undefined && (kept.shared === undefined || [...shared.lists.keys()].some((list) => !kept.shared!.lists.has(list))))

const differenceSent = (kept: Start, { system, shared, tools }: Own): number =>
  (system === undefined || kept.system === undefined || isEqual(kept.system, system) ? 0 : lengthOf(promptTexts(system))) + (shared === undefined || kept.shared === undefined ? 0 : lengthOf(differences(kept.shared, shared))) +
  (tools === undefined || kept.tools === undefined ? 0 : lengthOf(toolChanges(kept.tools, tools).map((change) => JSON.stringify(change))))

const movedTo = (kept: Start | undefined, { system, shared, tools }: Own): Start => {
  const lists = new Map([...(kept?.shared?.lists ?? []), ...(shared?.lists ?? [])])
  const rules = shared?.rules ?? kept?.shared?.rules
  return { system: system ?? kept?.system, tools: tools === undefined ? kept?.tools : movedTools(kept?.tools ?? [], tools), shared: rules === undefined ? undefined : { rules, lists: new Map(LISTS.flatMap((list) => (lists.has(list) ? [[list, lists.get(list)!] as const] : []))), notes: shared?.notes } }
}

const filled = <S extends Start>(start: S, { tools, shared }: Start): S => ({ ...start, tools: start.tools ?? tools, shared: start.shared && { ...start.shared, notes: start.shared.notes ?? shared?.notes } })

const isUnfilled = ({ tools, shared }: Start, mine: Own): boolean => (tools === undefined && mine.tools !== undefined) || (shared !== undefined && shared.notes === undefined && mine.shared?.notes !== undefined)

export const startAfter = (last: SharedStart | undefined, mine: Own, otherLength: number, lastAt: number | undefined): SharedStart => {
  const moved = movedTo(last, mine)
  const kept = last !== undefined && isUnfilled(last, mine) ? { ...filled(last, moved), others: last.others.map((other) => filled(other, moved)) } : last
  if (kept === undefined || isMissingIn(kept, mine)) return { ...moved, others: [] }
  const sent = differenceSent(kept, mine)
  if (sent === 0 && kept.others.length === 0) return kept
  if (sent > 0 && lastAt !== undefined && Date.now() - lastAt > CACHE_LASTS_MS) return { ...moved, others: [] }
  const isKnown = sent === 0 || kept.others.some((other) => differenceSent(other, mine) === 0)
  const others = [...kept.others, ...(isKnown ? [] : [{ ...moved, saved: 0 }])]
    .map((other) => ({ ...other, saved: other.saved + sent - differenceSent(other, mine) }))
    .filter(({ saved }) => saved > 0)
  const best = others.reduce<OtherStart | undefined>((most, other) => (most === undefined || other.saved > most.saved ? other : most), undefined)
  if (best === undefined || best.saved < otherLength + lengthOf(startTexts(kept))) return { ...kept, others }
  return { system: best.system, shared: best.shared, tools: best.tools, others: [] }
}
