import type { Tool } from './filter.ts'
import type { Shared } from './instructions.ts'
import { LISTS } from './lists.ts'
import type { Block } from './pool.ts'

export type Front = { readonly system?: readonly Block[] | undefined; readonly shared: Shared | undefined; readonly missing: Block[]; readonly loaded: readonly Tool[] | undefined }
export type Note = { readonly text: string; answers?: number }
export type OpenTurn = { readonly opening: string | undefined; readonly view: string[]; readonly branches: string; readonly seen: string[]; front?: Front; readonly notes: Note[]; savedNotes?: number }

type SavedShared = { readonly words: string; readonly files: [string, string][]; readonly lists: [string, string][] }
type SavedTurn = Omit<OpenTurn, 'front'> & { readonly system?: readonly Block[]; readonly missing: Block[]; readonly shared?: SavedShared; readonly loaded?: readonly Tool[] }

export const turnText = ({ front, ...turn }: OpenTurn): string => {
  const shared = front?.shared
  return JSON.stringify({
    ...turn,
    system: front?.system,
    missing: front?.missing ?? [],
    loaded: front?.loaded,
    ...(shared === undefined ? {} : { shared: { words: shared.rules.words, files: [...shared.rules.files], lists: [...shared.lists].map(([list, text]) => [list.name, text]) } }),
  })
}

export const turnFrom = (text: string): OpenTurn => {
  const { system, missing, shared, loaded, ...turn } = JSON.parse(text) as SavedTurn
  return {
    ...turn,
    front: {
      system,
      missing,
      loaded,
      shared: shared === undefined ? undefined : { rules: { words: shared.words, files: new Map(shared.files) }, lists: new Map(shared.lists.map(([name, sent]) => [LISTS.find((list) => list.name === name)!, sent])) },
    },
  }
}
