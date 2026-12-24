import type { Tool } from './filter.ts'
import type { Block } from './pool.ts'
import { savedStart, startFrom, type SavedStart, type Start } from './start.ts'

export type Front = Start & { readonly missing: Block[]; readonly loaded: readonly Tool[] | undefined }
export type Note = { readonly text: string; answers?: number }
export type OpenTurn = { readonly opening: string | undefined; readonly device: string; readonly view: string[]; readonly branches: string; readonly seen: string[]; front?: Front; readonly notes: Note[]; savedNotes?: number }

type SavedTurn = Omit<OpenTurn, 'front' | 'device'> & SavedStart & { readonly device?: string; readonly missing: Block[]; readonly loaded?: readonly Tool[] }

export const turnText = ({ front, ...turn }: OpenTurn): string =>
  JSON.stringify({ ...turn, missing: front?.missing ?? [], loaded: front?.loaded, ...(front === undefined ? {} : savedStart(front)) })

export const turnFrom = (text: string, device: string): OpenTurn => {
  const { system, missing, shared, loaded, ...turn } = JSON.parse(text) as SavedTurn
  return { device, ...turn, front: { ...startFrom({ system, shared }), missing, loaded } }
}
