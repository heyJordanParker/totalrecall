import { shownKind, spoken, type Chat } from './chat.ts'
import { page } from '../../src/clip.ts'
import type { BufferCleanup } from './cleanup.ts'
import type { Speaker } from './filter.ts'
import type { Home } from './home.ts'
import type { Histories, History } from './histories.ts'
import { imageBlock } from './history.ts'
import type { Imported } from './import.ts'
import type { Block } from './pool.ts'
import { chatBlocks, TURN_BLOCK_LINES } from './render.ts'
import type { Device, FilteredRequest, FilteredResponse, FilterMetadata, FoldLine, RequestAnswer, Zoom } from '../../src/protocol.ts'
import type { Folds } from './folds.ts'
import { children, render } from './view.ts'

export const zoom = ({ chat, branches }: Pick<History, 'chat' | 'branches'>, input: Zoom): Block[] => {
  const from = Number(input.at)
  const at = Number.isInteger(from) && from > 0 ? from : 0
  if (typeof input.id === 'string') {
    const branch = branches.read(input.id)
    if (branch !== undefined) return [{ type: 'text', text: page(branch, at) }]
    if (!/^\s*\d+\s*$/.test(input.id)) return [{ type: 'text', text: `No agent is named ${input.id}.` }]
  }
  const id = Number(input.id)
  const n = Number(input.n ?? 1)
  if (!Number.isInteger(id) || id < 0 || id >= chat.total) return [{ type: 'text', text: `There is no message ${id}. The chat has messages 0 to ${chat.total - 1}.` }]
  if (!Number.isInteger(Math.log2(n)) || id % n !== 0) return [{ type: 'text', text: `n is a power of 2, and id a multiple of n: ${id}+${n} is no line.` }]
  if (n === 1) {
    const message = chat.message(id)
    return [
      { type: 'text', text: `${id}|${shownKind(message)}: ${page(spoken(message), at)}` },
      ...(at === 0 ? (message.images ?? []).map(imageBlock) : []),
    ]
  }
  const lines = children({ l: Math.log2(n), i: id / n }).filter((line) => line.i * 2 ** line.l < chat.total)
  return [{ type: 'text', text: lines.map((line) => render(line, chat)).join('\n') }]
}

export const date = (chat: Chat, id: number): string => {
  if (!Number.isInteger(id) || id < 0 || id >= chat.total) return `There is no message ${id}.`
  const when = new Date(chat.date(id))
  return when.toLocaleString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short' })
}

const view = (chat: Chat): string =>
  chatBlocks(chat.rendered(), TURN_BLOCK_LINES).blocks.map((block) => block['text']).join('')

export const recall = (histories: Histories, path: string, input: Record<string, unknown>): Response | undefined => {
  const history = typeof input['history'] === 'string' ? input['history'] : undefined
  if (path === '/zoom') return Response.json(zoom(histories.get(history), input['zoom'] as Zoom))
  if (path === '/date') return Response.json(date(histories.get(history).chat, Number(input['id'])))
  if (path === '/agent') return Response.json(histories.get(history).chat.agentId(String(input['name'])) ?? null)
  if (path === '/view') {
    const { chat, branches } = histories.get(history)
    return Response.json(view(chat) + branches.own(String(input['session'])))
  }
  return undefined
}

export const imports = (histories: Histories, path: string, input: Record<string, unknown>): Response | undefined => {
  const { imports } = histories.get()
  if (path === '/imported') return Response.json(imports.state())
  if (path === '/import') return Response.json({ messages: imports.add(input['sessions'] as Imported[]) })
  return undefined
}

export const folding = async (folds: Folds, path: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<Response | undefined> => {
  if (path !== '/folds') return undefined
  return Response.json(await folds.pull(String(input['session']), input['working'] as number[], input['lines'] as FoldLine[], signal))
}

export const homing = (home: Home, start: () => void, path: string, input: Record<string, unknown>): Response | undefined => {
  if (path === '/holds') return Response.json(home.held())
  if (path === '/home') {
    home.keep(input['device'] as Device)
    return Response.json({})
  }
  if (path === '/start') {
    const { holds, home: other } = home.held()
    if (other !== null) return new Response(`The chat is on ${other.name}, so none starts here.`, { status: 409 })
    if (!holds) start()
    return Response.json({})
  }
  return undefined
}

export const filterOn = (histories: Histories, cleanup?: BufferCleanup) => ({
  request: async ({ request }: { readonly request: FilteredRequest }, metadata: FilterMetadata): Promise<RequestAnswer> => {
    if ('strip' in metadata) return histories.get().filter.strip(request)
    const { session, device, history, agent, branched } = metadata
    const copyOf = metadata.copyOf ?? (request.headers['x-claude-code-session-id'] === session ? undefined : session)
    const speaker: Speaker = { ...(agent === undefined ? {} : { agent }), ...(copyOf === undefined ? {} : { copyOf }), isBranched: branched === true }
    const answer = await histories.get(history).filter.request(device, request, speaker)
    cleanup?.check(request, answer)
    return answer
  },
  response: async ({ response }: { readonly response: FilteredResponse }, metadata: FilterMetadata): Promise<void> => {
    if (!('strip' in metadata)) await histories.get(metadata.history).filter.response(response)
  },
})
