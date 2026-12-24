import { differences, type Shared } from './instructions.ts'
import { LISTS } from './lists.ts'
import type { Block } from './pool.ts'

export type Start = { readonly system?: readonly Block[] | undefined; readonly shared: Shared | undefined }
export type SharedStart = Start & { readonly spent: number }

export type SavedStart = { readonly system?: readonly Block[] | undefined; readonly shared?: { readonly words: string; readonly files: [string, string][]; readonly lists: [string, string][] } | undefined }

const CACHE_LASTS_MS = 3600e3

export const savedStart = ({ system, shared }: Start): object => ({
  system,
  ...(shared === undefined ? {} : { shared: { words: shared.rules.words, files: [...shared.rules.files], lists: [...shared.lists].map(([list, text]) => [list.name, text]) } }),
})

export const startFrom = ({ system, shared }: SavedStart): Start => ({
  system,
  shared: shared === undefined ? undefined : { rules: { words: shared.words, files: new Map(shared.files) }, lists: new Map(shared.lists.map(([name, sent]) => [LISTS.find((list) => list.name === name)!, sent])) },
})

export const sharedText = ({ spent, ...start }: SharedStart): string => JSON.stringify({ spent, ...savedStart(start) })

export const sharedFrom = (text: string): SharedStart => {
  const saved = JSON.parse(text) as SavedStart & { readonly spent: number }
  return { ...startFrom(saved), spent: saved.spent }
}

export const isEqual = (one: unknown, other: unknown): boolean => JSON.stringify(one) === JSON.stringify(other)

export const lengthOf = (texts: readonly string[]): number => texts.reduce((total, text) => total + text.length, 0)

export const promptTexts = (prompt: readonly Block[]): string[] => prompt.map((block) => String(block['text']))

const startTexts = ({ shared }: Start): string[] => (shared === undefined ? [] : [shared.rules.words, ...shared.rules.files.values(), ...shared.lists.values()])

const isMissingIn = (kept: Start, { system, shared }: Start): boolean =>
  (system !== undefined && kept.system === undefined) || (shared !== undefined && (kept.shared === undefined || [...shared.lists.keys()].some((list) => !kept.shared!.lists.has(list))))

const differenceSent = (kept: Start, { system, shared }: Start): number =>
  (system === undefined || kept.system === undefined || isEqual(kept.system, system) ? 0 : lengthOf(promptTexts(system))) + (shared === undefined || kept.shared === undefined ? 0 : lengthOf(differences(kept.shared, shared)))

const movedTo = (kept: Start | undefined, { system, shared }: Start): SharedStart => {
  const lists = new Map([...(kept?.shared?.lists ?? []), ...(shared?.lists ?? [])])
  const rules = shared?.rules ?? kept?.shared?.rules
  return { system: system ?? kept?.system, shared: rules === undefined ? undefined : { rules, lists: new Map(LISTS.flatMap((list) => (lists.has(list) ? [[list, lists.get(list)!] as const] : []))) }, spent: 0 }
}

export const startAfter = (kept: SharedStart | undefined, mine: Start, otherLength: number, lastAt: number | undefined): SharedStart => {
  if (kept === undefined || isMissingIn(kept, mine)) return movedTo(kept, mine)
  const sent = differenceSent(kept, mine)
  if (sent === 0) return kept
  const spent = kept.spent + sent
  const isCacheGone = lastAt !== undefined && Date.now() - lastAt > CACHE_LASTS_MS
  return isCacheGone || spent >= otherLength + lengthOf(startTexts(kept)) ? movedTo(kept, mine) : { ...kept, spent }
}
