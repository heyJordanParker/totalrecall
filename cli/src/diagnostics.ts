import type { FoldUsage } from '../../src/protocol.ts'
import type { Body } from './filter.ts'
import { blocksOf } from './history.ts'
import { FILES } from './instructions.ts'
import type { Block } from './pool.ts'
import type { Sessions } from './sessions.ts'

type Piece = { readonly block: number; readonly opens: string; readonly lines: readonly string[]; readonly hash: string }
type ViewLine = readonly [name: string, hash: string]
type View = { readonly lines: readonly ViewLine[]; readonly markedLines: number; readonly markedBlocks: number }
type Parts = { readonly settings: ReadonlyMap<string, string>; readonly tools: ReadonlyMap<string, string>; readonly system: readonly Piece[]; readonly start: readonly Piece[]; readonly billing: string; readonly view: View | undefined }
type Last = { at: number; readonly parts: Parts }
type SavedLast = { readonly at: number; readonly parts: Omit<Parts, 'settings' | 'tools'> & { readonly settings: [string, string][]; readonly tools: [string, string][] } }
export type Asked = { readonly reason: string; readonly viewReason: string; readonly sinceMs: number | undefined; readonly startShare: number; readonly viewShare: number }

const OPENS_CHARACTERS = 60
const LOOK_BACK_BLOCKS = 20
const BILLING = 'x-anthropic-billing-header'
const UNCHANGED = 'nothing before the view changed'
const VIEW_UNCHANGED = "nothing up to the view's mark changed"
const REMINDER = /^\s*<system-reminder>\s*/

const hashOf = (value: unknown): string => Bun.hash(JSON.stringify(value) ?? '').toString(36)
const textOf = (block: Block): string => (block.type === 'text' ? String(block['text']) : JSON.stringify(block))
const sizeOf = (blocks: readonly Block[]): number => blocks.reduce((total, block) => total + (block.type === 'image' ? 0 : textOf(block).length), 0)

const cutOff = (text: string): string => text.replace(/\s+/g, ' ').trimStart().slice(0, OPENS_CHARACTERS).trimEnd()

const piecesOf = (blocks: readonly Block[]): Piece[] =>
  blocks.flatMap((block, index) => {
    const text = textOf(block)
    return text.split(FILES).map((piece) => ({ block: index + 1, opens: cutOff(piece.replace(REMINDER, '')), lines: piece.split('\n').filter((line) => line.trim() !== ''), hash: hashOf(piece) }))
  })

const markedOf = (view: readonly Block[]): readonly Block[] => view.slice(0, view.findLastIndex((block) => block['cache_control'] !== undefined) + 1)

const isBilling = (block: Block): boolean => textOf(block).startsWith(BILLING)

const changedPiece = (name: string, before: readonly Piece[], now: readonly Piece[]): string | undefined => {
  const at = Array.from({ length: Math.max(before.length, now.length) }).findIndex((_, index) => before[index]?.hash !== now[index]?.hash)
  if (at === -1) return undefined
  const [last, piece] = [before[at], now[at]]
  if (piece === undefined) return `${name} block ${last!.block} is gone: ${last!.opens}`
  const line = last === undefined ? -1 : Array.from({ length: Math.max(last.lines.length, piece.lines.length) }).findIndex((_, index) => last.lines[index] !== piece.lines[index])
  const changedLine = line < 0 ? '' : piece.lines[line] === undefined ? `${cutOff(last!.lines[line]!)} is gone` : cutOff(piece.lines[line])
  return `${name} block ${piece.block} changed: ${piece.opens}${changedLine === '' || piece.opens.startsWith(changedLine) ? '' : `: ${changedLine}`}`
}

const changedTools = (before: ReadonlyMap<string, string>, now: ReadonlyMap<string, string>): string | undefined => {
  if (hashOf([...before]) === hashOf([...now])) return undefined
  const kinds = {
    added: [...now.keys()].filter((name) => !before.has(name)),
    removed: [...before.keys()].filter((name) => !now.has(name)),
    changed: [...now].filter(([name, hash]) => before.has(name) && before.get(name) !== hash).map(([name]) => name),
  }
  const named = Object.entries(kinds).filter(([, names]) => names.length > 0).map(([kind, names]) => `${kind} ${names.join(', ')}`)
  return `tools changed: ${named.length === 0 ? 'another order' : named.join('; ')}`
}

const viewOf = (blocks: readonly Block[]): View => {
  const linesOf = (some: readonly Block[]): ViewLine[] =>
    some.flatMap((block) => textOf(block).split('\n')).filter((line) => line.includes('|')).map((line) => [line.slice(0, line.indexOf('|')), hashOf(line)])
  const markedBlocks = markedOf(blocks).length
  return { lines: linesOf(blocks), markedLines: linesOf(blocks.slice(0, markedBlocks)).length, markedBlocks }
}

const firstOf = (name: string): string => name.slice(0, name.indexOf('+'))

const changedView = (before: View, now: View): string => {
  const kept = before.lines.slice(0, before.markedLines)
  const folded = kept.findIndex(([name], index) => name !== now.lines[index]?.[0])
  if (folded !== -1 && now.lines[folded] !== undefined && firstOf(now.lines[folded][0]) === firstOf(kept[folded]![0])) return `the view folded at line ${now.lines[folded][0]}`
  const at = kept.findIndex(([, hash], index) => hash !== now.lines[index]?.[1])
  if (at !== -1) return `line ${(now.lines[at] ?? kept[at]!)[0]} of the view changed`
  const moved = now.markedBlocks - before.markedBlocks
  return moved >= LOOK_BACK_BLOCKS ? `the view's mark moved ${moved} blocks` : VIEW_UNCHANGED
}

const changedBefore = (before: Parts, now: Parts): string | undefined => {
  const setting = [...now.settings].find(([name, hash]) => before.settings.get(name) !== hash)
  if (setting !== undefined) return `the ${setting[0]} changed`
  return changedTools(before.tools, now.tools) ?? changedPiece('system', before.system, now.system) ?? changedPiece('start', before.start, now.start)
}

const changedBilling = (before: Parts, now: Parts): string | undefined => (before.billing === now.billing ? undefined : 'only the billing line of Claude Code changed')

const readOf = (request: Body): { readonly parts: Parts; readonly startShare: number; readonly viewShare: number } => {
  const { thinking, speed, tool_choice, output_config } = request
  const tools = (request.tools ?? []).filter((tool) => tool['defer_loading'] !== true)
  const system = typeof request.system === 'string' ? [{ type: 'text', text: request.system }] : (request.system ?? [])
  const said = (request.messages ?? []).flatMap(blocksOf)
  const opens = said.findIndex((block) => block.type === 'text' && textOf(block).startsWith('<chat>\n'))
  const start = opens === -1 ? said : said.slice(0, opens)
  const chat = opens === -1 ? [] : said.slice(opens, said.findIndex((block, index) => index >= opens && block.type === 'text' && textOf(block).endsWith('</chat>')) + 1)
  const marked = sizeOf(markedOf(chat))
  const before = JSON.stringify(tools).length + sizeOf(system)
  const settings = { thinking, effort: (output_config as { effort?: string } | undefined)?.effort, speed, tool_choice }
  return {
    parts: {
      settings: new Map(Object.entries(settings).map(([name, value]) => [name, hashOf(value)])),
      tools: new Map(tools.map((tool) => [tool.name, hashOf(tool)])),
      system: piecesOf(system.filter((block) => !isBilling(block))),
      start: piecesOf(start),
      billing: hashOf(system.filter(isBilling)),
      view: chat.length === 0 ? undefined : viewOf(chat),
    },
    startShare: (start.length === 0 ? before / 2 : before + sizeOf(start) / 2) / (before + sizeOf(said)),
    viewShare: marked === 0 ? 0 : (before + sizeOf(start) + marked / 2) / (before + sizeOf(said)),
  }
}

const lastText = ({ at, parts }: Last): string => JSON.stringify({ at, parts: { ...parts, settings: [...parts.settings], tools: [...parts.tools] } })

const lastFrom = (text: string): Last => {
  const { at, parts } = JSON.parse(text) as SavedLast
  return { at, parts: { ...parts, settings: new Map(parts.settings), tools: new Map(parts.tools) } }
}

export class Diagnostics {
  private readonly last = new Map<string, Last>()

  constructor(private readonly kept: Pick<Sessions, 'asked' | 'keepAsked'>) {}

  private lastOf(agent: string): Last | undefined {
    const known = this.last.get(agent)
    if (known !== undefined) return known
    const saved = this.kept.asked(agent)
    if (saved === undefined) return undefined
    const last = lastFrom(saved)
    this.last.set(agent, last)
    return last
  }

  lastAt(agent: string): number | undefined {
    return this.lastOf(agent)?.at
  }

  asked(agent: string, request: Body, isFirst: boolean, isWhole: boolean): Asked | undefined {
    const [last, now] = [this.lastOf(agent), Date.now()]
    if (!isFirst) {
      if (last !== undefined) last.at = now
      return undefined
    }
    const { parts, startShare, viewShare } = readOf(request)
    if (!isWhole) {
      const sent = { at: now, parts }
      this.last.set(agent, sent)
      this.kept.keepAsked(agent, lastText(sent))
    }
    const known = { sinceMs: last === undefined ? undefined : now - last.at, startShare, viewShare }
    const because = (reason: string): Asked => ({ ...known, reason, viewReason: reason })
    if (isWhole) return because('it went through whole, as its messages wait for their summaries')
    if (last === undefined) return because('no earlier turn of this agent on this model is known')
    const reason = changedBefore(last.parts, parts)
    if (reason !== undefined) return because(reason)
    const viewReason = last.parts.view === undefined || parts.view === undefined ? UNCHANGED : changedView(last.parts.view, parts.view)
    const isViewSame = viewReason === UNCHANGED || viewReason === VIEW_UNCHANGED
    return { ...known, reason: changedBilling(last.parts, parts) ?? (isViewSame ? UNCHANGED : `${UNCHANGED}, and ${viewReason}`), viewReason }
  }

  missed(session: string, asked: Asked | undefined, usage: FoldUsage | undefined): string | undefined {
    if (asked === undefined || usage === undefined) return undefined
    const { input_tokens = 0, cache_creation_input_tokens = 0, cache_read_input_tokens: read = 0 } = usage
    const total = input_tokens + cache_creation_input_tokens + read
    if (total === 0 || read / total >= Math.max(asked.startShare, asked.viewShare)) return undefined
    const reason = read / total < asked.startShare ? asked.reason : asked.viewReason
    return `totalrecall: a turn of ${session} read ${read} of ${total} tokens from the cache${asked.sinceMs === undefined ? '' : `, ${Math.round(asked.sinceMs / 60_000)} min after the last`}: ${reason}`
  }
}
