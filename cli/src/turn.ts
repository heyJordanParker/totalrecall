import type { Block } from './pool.ts'
import { savedStart, startFrom, type SavedStart, type Start } from './start.ts'

export type Front = Start & { readonly missing: Block[]; readonly changes?: readonly Block[] }
export type Note = { readonly text: string; answers?: number }
export type Next = { readonly cut: string; readonly to: number }
export type OpenTurn = { readonly opening: string | undefined; readonly device: string; readonly view: string[]; readonly branches: string; readonly seen: string[]; front?: Front; readonly notes: Note[]; savedNotes?: number; readonly cut?: string | undefined; readonly unthought?: string | undefined; base?: number | undefined; isMeasured?: boolean; isLong?: boolean; next?: Next | undefined }

type SavedTurn = Omit<OpenTurn, 'front' | 'device'> & SavedStart & { readonly device?: string; readonly missing: Block[]; readonly changes?: readonly Block[] }

export const turnText = ({ front, ...turn }: OpenTurn): string =>
  JSON.stringify({ ...turn, missing: front?.missing ?? [], changes: front?.changes, ...(front === undefined ? {} : savedStart(front)) })

export const turnFrom = (text: string, device: string): OpenTurn => {
  const { system, missing, shared, tools, changes, ...turn } = JSON.parse(text) as SavedTurn
  return { device, ...turn, front: { ...startFrom({ system, shared, tools }), missing, ...(changes === undefined ? {} : { changes }) } }
}
