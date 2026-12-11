import { shownKind, spoken, type Chat } from './chat.ts'
import { page } from './clip.ts'
import type { FilteredRequest, FilteredResponse, Speaker } from './filter.ts'
import type { Histories, History } from './histories.ts'
import { imageBlock } from './history.ts'
import type { Imported } from './import.ts'
import type { Block } from './pool.ts'
import { chatBlocks } from './render.ts'
import { children, render } from './view.ts'

export const zoom = ({ chat, branches }: Pick<History, 'chat' | 'branches'>, input: { id: number | string; n?: number; at?: number }): Block[] => {
  const at = Number.isInteger(input.at) && input.at! > 0 ? input.at! : 0
  if (typeof input.id === 'string') {
    const branch = branches.read(input.id)
    if (branch !== undefined) return [{ type: 'text', text: page(branch, at) }]
    const log = chat.agent(input.id)
    if (log === undefined) return [{ type: 'text', text: `No agent is named ${input.id}.` }]
    return [{ type: 'text', text: page(log.text, at) }, ...(at === 0 ? log.images.map(imageBlock) : [])]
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

export const tools = (histories: Histories, path: string, input: Record<string, unknown>): Response | undefined => {
  if (!['/zoom', '/date', '/view', '/imported', '/import'].includes(path)) return undefined
  const history = histories.get(typeof input['history'] === 'string' ? input['history'] : undefined)
  const { chat, imports, branches } = history
  if (path === '/zoom') return Response.json({ content: zoom(history, input as { id: number | string; n?: number; at?: number }) })
  if (path === '/date') return Response.json({ text: date(chat, Number(input['id'])) })
  if (path === '/view') return Response.json({ text: view(chat) + branches.own(String(input['session'] ?? '')) })
  if (path === '/imported') return Response.json(imports.state())
  return Response.json({ messages: imports.add(input['sessions'] as Imported[]) })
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
