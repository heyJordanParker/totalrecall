import { shownKind, spoken, type Chat } from './chat.ts'
import { page } from '../../src/clip.ts'
import type { FilteredRequest, FilteredResponse, Speaker } from './filter.ts'
import type { Histories, History } from './histories.ts'
import { imageBlock } from './history.ts'
import type { Imported } from './import.ts'
import type { Block } from './pool.ts'
import { chatBlocks } from './render.ts'
import type { FoldAnswer, Zoom } from '../../src/protocol.ts'
import type { Folds } from './folds.ts'
import { children, render } from './view.ts'

export const zoom = ({ chat, branches }: Pick<History, 'chat' | 'branches'>, input: Zoom): Block[] => {
  const at = Number.isInteger(input.at) && input.at! > 0 ? input.at! : 0
  if (typeof input.id === 'string') {
    const branch = branches.read(input.id)
    if (branch !== undefined) return [{ type: 'text', text: page(branch, at) }]
    return [{ type: 'text', text: `No agent is named ${input.id}.` }]
  }
  const { id } = input
  const n = input.n ?? 1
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
  chatBlocks(chat.rendered()).blocks.map((block) => block['text']).join('')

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
  if (path === '/fold') return Response.json(await folds.pull(String(input['session']), input['working'] as number[] | undefined, signal))
  if (path === '/line') {
    folds.answer(Number(input['id']), input['answer'] as FoldAnswer)
    return Response.json({})
  }
  return undefined
}

const speakerOf = (url: URL): Speaker => {
  const agent = url.searchParams.get('agent')
  const copyOf = url.searchParams.get('copyOf')
  return { ...(agent === null ? {} : { agent }), ...(copyOf === null ? {} : { copyOf }), isBranched: url.searchParams.get('branched') === '1' }
}

export const onFilter = async (history: History, url: URL, input: Record<string, unknown>): Promise<Response> => {
  if (url.pathname === '/strip' && 'request' in input) return Response.json(history.filter.strip(input['request'] as FilteredRequest))
  if (url.pathname !== '/on') return new Response('No such route.', { status: 404 })
  if ('request' in input) return Response.json(await history.filter.request(url.searchParams.get('device') ?? '', input['request'] as FilteredRequest, speakerOf(url)))
  if ('response' in input) return Response.json(history.filter.response(input['response'] as FilteredResponse))
  return Response.json({})
}
