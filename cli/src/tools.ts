import type { Tool } from './filter.ts'
import type { Block } from './pool.ts'

export type StartTool = { readonly tool: Tool; readonly isLoaded: boolean }
export type OwnTools = { readonly held: readonly StartTool[]; readonly waiting: readonly Tool[]; readonly taken: ReadonlySet<string> }

export const INLINE_TOOLS = 'inline-tools-2026-09-15'

const shown = ({ cache_control: _marked, defer_loading: _deferred, ...tool }: Tool): Tool => tool as Tool

const byName = (tools: readonly Tool[]): Map<string, Tool> => new Map(tools.map((tool) => [tool.name, tool]))

export const loadsOf = (tools: readonly Tool[], changes: readonly Block[]): Map<string, Tool | undefined> => {
  const loads = new Map<string, Tool | undefined>()
  for (const change of changes) {
    const named = change['tool'] as { definition?: Tool; name?: string } | undefined
    const name = named?.definition?.name ?? named?.name
    if (name === undefined) continue
    const tool = named?.definition ?? loads.get(name) ?? tools.find((each) => each.name === name)
    if (change.type === 'tool_removal') loads.set(name, undefined)
    else if (tool === undefined) loads.delete(name)
    else loads.set(name, shown(tool))
  }
  return loads
}

export const ownTools = (tools: readonly Tool[], loads: ReadonlyMap<string, Tool | undefined>): OwnTools => {
  const others = tools.filter(({ name }) => !loads.has(name))
  return {
    held: [
      ...others.filter((tool) => tool['defer_loading'] !== true).map((tool) => ({ tool: shown(tool), isLoaded: false })),
      ...[...loads.values()].flatMap((tool) => (tool === undefined ? [] : [{ tool, isLoaded: true }])),
    ],
    waiting: others.filter((tool) => tool['defer_loading'] === true).map(shown),
    taken: new Set([...loads].flatMap(([name, tool]) => (tool === undefined ? [name] : []))),
  }
}

export const movedTools = (kept: readonly StartTool[], { held, waiting, taken }: OwnTools): StartTool[] => {
  const mine = new Set(held.map(({ tool }) => tool.name))
  const newer = byName(waiting)
  return [...held, ...kept.filter(({ tool: { name }, isLoaded }) => isLoaded && !mine.has(name) && !taken.has(name)).map(({ tool, isLoaded }) => ({ tool: newer.get(tool.name) ?? tool, isLoaded }))]
}

export const toolChanges = (start: readonly StartTool[], { held, waiting, taken }: OwnTools): Block[] => {
  const shared = byName(start.map(({ tool }) => tool))
  const mine = byName([...held.map(({ tool }) => tool), ...waiting.filter(({ name }) => shared.has(name))])
  const lacking = start.filter(({ tool: { name }, isLoaded }) => taken.has(name) || (!isLoaded && !mine.has(name)))
  return [
    ...lacking.map(({ tool: { name } }) => ({ type: 'tool_removal', tool: { type: 'tool_reference', name } })),
    ...[...mine.values()].filter((tool) => !Bun.deepEquals(shared.get(tool.name), tool)).map((definition) => ({ type: 'tool_addition', tool: { type: 'tool_definition', definition } })),
  ]
}

export const toolsSent = (tools: readonly Tool[], start: readonly StartTool[], { taken }: OwnTools, changes: readonly Block[]): Tool[] => {
  const shared = new Set(start.map(({ tool }) => tool.name))
  const added = new Set(changes.map((change) => (change['tool'] as { definition?: Tool }).definition?.name))
  const behind = tools
    .filter(({ name, defer_loading }) => !shared.has(name) && (defer_loading === true || !added.has(name)))
    .map(({ cache_control: _marked, ...tool }) => (taken.has(tool.name) ? { ...tool, defer_loading: true } : tool) as Tool)
  return [...start.map(({ tool }) => tool), ...behind]
}
