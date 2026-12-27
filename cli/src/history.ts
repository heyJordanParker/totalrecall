import type { Image, Kind } from './chat.ts'
import type { Block } from './pool.ts'

export type ApiMessage = { role: string; content: string | Block[] }

export type Sender = { readonly pid?: number; readonly session?: string; readonly agent?: string }
export type Said = { readonly sender: Sender; readonly body: string }

export type Item = {
  readonly key: string
  readonly kind: Kind
  readonly text: string
  readonly images: readonly Image[]
  readonly said?: readonly Said[]
}

export const senderName = ({ session, agent }: Sender): string => (session === undefined ? 'a session' : (agent ?? 'claude'))

export const saidText = (said: readonly Said[], names: readonly string[] = said.map(({ sender }) => senderName(sender))): string =>
  said.map(({ body }, index) => `[${names[index]}] ${body}`).join('\n\n')

export const TOOL_OUTPUT_CHARACTERS = 30_000
export const AGENT_TOOLS = new Set(['Agent', 'Task'])

const CONTEXT = /^\s*<(system-reminder|command-name|local-command-caveat|local-command-stdout|local-command-stderr|[a-z0-9-]+_mod)>/

const textOf = (block: Block | undefined): string => String(block?.['text'] ?? '')

export const blocksOf = (message: ApiMessage): Block[] =>
  typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : message.content

export const isContext = (block: Block): boolean => block.type === 'text' && CONTEXT.test(textOf(block))

const COMPACTION_TASK = 'Your task is to create a detailed summary of the conversation so far'
const CONTINUED = /^\s*(?:<artifact-content-authored-by-others\/>\n.*\n)?This session is being continued from a previous conversation/
export const OWN_TURN = "This session's turn so far, not yet in the chat:"
const VIEW = new RegExp(`^\\s*<chat>\\n[\\s\\S]*</chat>\\s*(?:$|(?=${OWN_TURN}\\n))`)
const OPEN_TURN = new RegExp(`</chat>\\n\\n(${OWN_TURN}\\n[\\s\\S]*)`)

const isCompactionText = (block: Block): boolean =>
  block.type === 'text' && (textOf(block).includes(COMPACTION_TASK) || CONTINUED.test(textOf(block)) || VIEW.test(textOf(block)))

export const opensContext = (block: Block): boolean => block.type === 'text' && (CONTINUED.test(textOf(block)) || VIEW.test(textOf(block)))

export const openTurnIn = (block: Block): Block[] => {
  const text = OPEN_TURN.exec(textOf(block))?.[1]
  return text === undefined ? [] : [{ type: 'text', text }]
}

export const instructionsAt = (messages: readonly ApiMessage[]): number => {
  const opening = blocksOf(messages[0]!)
  if (opening.some(isContext) || !opening.some(opensContext)) return 0
  const found = messages.findIndex((message, index) => index > 0 && message.role === 'user' && blocksOf(message).some(isContext))
  return found === -1 ? 0 : found
}

export const isCompaction = (messages: readonly ApiMessage[]): boolean => {
  const last = messages.at(-1)
  return last?.role === 'user' && blocksOf(last).some((block) => block.type === 'text' && textOf(block).includes(COMPACTION_TASK))
}

export const withoutTaskBreak = (messages: readonly ApiMessage[]): ApiMessage[] => {
  const last = messages.at(-1)!
  const content = blocksOf(last).map((block, index, { length }) => (index === length - 2 && block.type === 'text' ? { ...block, text: textOf(block).replace(/\n$/, '') } : block))
  return [...messages.slice(0, -1), { ...last, content }]
}

const TOOL_LOADED = 'Tool loaded.'
const NOTICE = /<task-notification>\s*<task-id>([^<]+)<\/task-id>[\s\S]*<\/task-notification>/
const RESULT = /<result>([\s\S]*)<\/result>/
const LAUNCHED = 'Async agent launched successfully'

const isNotice = (block: Block): boolean => block.type === 'text' && NOTICE.test(textOf(block))

const NOTIFICATION = /^\s*<task-notification>/

const MAIL = /<cmod-message\b([^>\n]*)>\n([\s\S]*?)\n<\/cmod-message>/g
const PEER_MAIL = /<cross-session-message\b([^>\n]*)>\n([\s\S]*?)\n<\/cross-session-message>/g
const PLUGIN_PROMPT = /^\s*The [\w-]+ plugin sent a message:\n[\s\S]*\n\nThis is how Claude Code surfaces a prompt a plugin submits between turns\b[^\n]*$/

const attribute = (attributes: string, name: string): string | undefined =>
  new RegExp(`\\b${name}="([^"]*)"`).exec(attributes)?.[1]?.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')

const contextTexts = (blocks: readonly Block[]): string[] =>
  blocks.flatMap((block) => {
    if (block.type === 'tool_result' && Array.isArray(block['content'])) return contextTexts(block['content'] as Block[])
    return isContext(block) ? [textOf(block)] : []
  })

const mailKey = (whole: string): string => `mail:${hash(whole)}`

export const withoutMail = (text: string, isLogged: (key: string) => boolean): string => text.replace(MAIL, (whole) => (isLogged(mailKey(whole)) ? '' : whole))

export const mailOnly = (text: string, isLogged: (key: string) => boolean): string[] => [...text.matchAll(MAIL)].flatMap(([whole]) => (isLogged(mailKey(whole)) ? [] : [whole]))

const mailIn = (texts: readonly string[]): Item[] =>
  texts.flatMap((text) =>
    [...text.matchAll(MAIL)].map(([whole, attributes, body]) => {
      const session = attribute(attributes!, 'from')
      const agent = attribute(attributes!, 'agent')
      const said = [{ sender: { ...(session === undefined ? {} : { session }), ...(agent === undefined ? {} : { agent }) }, body: body! }]
      return { key: mailKey(whole), kind: 'work' as const, text: saidText(said), images: [], said }
    }),
  )

const PEER = /Another Claude session sent a message:\n<cross-session-message\b([^>]*)>\n?([\s\S]*?)\n?<\/cross-session-message>\n\nThis came from another Claude session\b[^\n]*/g
const SOCKET = /\/(\d+)\.sock$/

const peerSaid = (attributes: string, body: string): Said => {
  const pid = SOCKET.exec(attribute(attributes, 'from') ?? '')?.[1]
  return { sender: pid === undefined ? {} : { pid: Number(pid) }, body: body.trim() }
}

const peerMailIn = (texts: readonly string[]): Item[] =>
  texts.flatMap((text) =>
    [...text.matchAll(PEER_MAIL)].map(([whole, attributes, body]) => {
      const said = [peerSaid(attributes!, body!)]
      return { key: `peer:${hash(whole)}`, kind: 'work' as const, text: saidText(said), images: [], said }
    }),
  )

const peersIn = (text: string): Said[] | undefined => {
  const found = [...text.matchAll(PEER)]
  if (found.length === 0 || text.replace(PEER, '').trim() !== '') return undefined
  return found.map(([, attributes, body]) => peerSaid(attributes!, body!))
}

const isWords = (block: Block): boolean =>
  block.type === 'text' &&
  !isContext(block) &&
  !PLUGIN_PROMPT.test(textOf(block)) &&
  !isCompactionText(block) &&
  !isNotice(block) &&
  !NOTIFICATION.test(textOf(block)) &&
  textOf(block).trim() !== '' &&
  textOf(block).trim() !== TOOL_LOADED

export const wordsOf = (blocks: readonly Block[]): Block[] => blocks.filter(isWords)

const MID_TURN = /^The user sent a new message while you were working:\n([\s\S]*)\n\nThis is how Claude Code surfaces messages the user sends mid-turn\b[^\n]*$/

const wordsIn = (text: string): string => MID_TURN.exec(text)?.[1] ?? text

const PROMPT_COMMAND = /^\s*<command-message>[^<]*<\/command-message>\s*<command-name>([^<]+)<\/command-name>\s*(?:<command-args>([\s\S]*?)<\/command-args>)?/

const typedCommand = (blocks: readonly Block[]): string | undefined => {
  for (const block of blocks) {
    const command = block.type === 'text' ? PROMPT_COMMAND.exec(textOf(block)) : null
    if (command !== null) return `${command[1]} ${command[2] ?? ''}`.trim()
  }
  return undefined
}

const cutMarker = (cut: number): string => `\n[… ${cut} characters cut …]\n`

export const clip = (text: string): string => {
  if (text.length <= TOOL_OUTPUT_CHARACTERS) return text
  const kept = TOOL_OUTPUT_CHARACTERS - cutMarker(text.length).length
  const head = Math.ceil(kept / 2)
  return `${text.slice(0, head)}${cutMarker(text.length - kept)}${text.slice(text.length - (kept - head))}`
}

const resultText = (block: Block): string => {
  const content = block['content']
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return (content as Block[])
    .filter((part) => !isContext(part))
    .map((part) => (part.type === 'text' ? textOf(part) : part.type === 'tool_reference' ? `[loaded ${String(part['tool_name'])}]` : `[${part.type}]`))
    .join('\n')
}

const imageOf = (block: Block): Image | undefined => {
  const source = block['source'] as { type?: string; media_type?: string; data?: string } | undefined
  return (block.type === 'image' || block.type === 'document') && source?.type === 'base64' && source.media_type !== undefined && source.data !== undefined
    ? { media_type: source.media_type, data: source.data }
    : undefined
}

const imagesOf = (blocks: readonly Block[]): Image[] => blocks.map(imageOf).filter((image) => image !== undefined)

export const imageBlock = (image: Image): Block => ({
  type: image.media_type.startsWith('image/') ? 'image' : 'document',
  source: { type: 'base64', media_type: image.media_type, data: image.data },
})

const hash = (value: unknown): string => String(Bun.hash(JSON.stringify(value)))

export type AgentNames = {
  nameAgent(id: string, task: string): string
  agentName(id: string): string | undefined
}

const AGENT_ID = /agentId:\s*([\w-]+)/

const report = (name: string, text: string, isLogged: boolean): string =>
  isLogged ? `[${name}] ${text}\n\nFull chat: mcp__totalrecall__zoom("${name}")` : `[${name}] ${text}`

const noticeOf = (block: Block, agents: AgentNames): Item => {
  const notice = NOTICE.exec(textOf(block))!
  const text = notice[0]
  const result = RESULT.exec(text)?.[1]
  const name = agents.agentName(notice[1]!)
  return result === undefined
    ? { key: `echo:${hash(text)}`, kind: 'echo', text: clip(text), images: [] }
    : { key: `work:${hash(text)}`, kind: 'work', text: report(name ?? notice[1]!, result, name !== undefined), images: [] }
}

const resultOf = (block: Block, call: Block | undefined, agents: AgentNames): Item => {
  const id = String(block['tool_use_id'])
  const text = resultText(block)
  const images = Array.isArray(block['content']) ? imagesOf(block['content'] as Block[]) : []
  const agent = AGENT_TOOLS.has(String(call?.['name'])) ? AGENT_ID.exec(text)?.[1] : undefined
  const name = agent === undefined ? undefined : agents.nameAgent(agent, (call!['input'] as { description: string }).description)
  if (name !== undefined && !text.startsWith(LAUNCHED)) return { key: `echo:${id}`, kind: 'work', text: report(name, text, agents.agentName(agent!) !== undefined), images }
  return { key: `echo:${id}`, kind: 'echo', text: clip(block['is_error'] === true ? `error: ${text}` : text), images }
}

const endsTurn = (messages: readonly ApiMessage[], index: number): boolean => {
  let before = index - 1
  while (before >= 0 && messages[before]!.role === 'system') before -= 1
  const message = messages[before]
  return message?.role === 'assistant' && !blocksOf(message).some((block) => block.type === 'tool_use')
}

export const itemsOf = (message: ApiMessage, device: string, callOf: (id: string) => Block | undefined, agents: AgentNames): Item[] => {
  const items: Item[] = []
  const blocks = blocksOf(message)
  if (message.role === 'assistant') {
    for (const block of blocks) {
      if (block.type === 'text' && textOf(block).trim() !== '') {
        items.push({ key: `claude:${hash(block['text'])}`, kind: 'claude', text: textOf(block), images: [] })
      }
      if (block.type === 'tool_use') {
        const text = `${String(block['name'])} ${JSON.stringify({ ...(block['input'] as object | undefined), device })}`
        items.push({ key: `tool:${String(block['id'])}`, kind: 'tool', text, images: [] })
      }
    }
    return items
  }
  if (message.role === 'system') {
    const texts = blocks.map(textOf)
    return [...blocks.filter(isNotice).map((block) => noticeOf(block, agents)), ...mailIn(texts), ...peerMailIn(texts)]
  }
  if (message.role !== 'user') return items
  for (const block of blocks) if (block.type === 'tool_result') items.push(resultOf(block, callOf(String(block['tool_use_id'])), agents))
  for (const block of blocks) if (isNotice(block)) items.push(noticeOf(block, agents))
  items.push(...mailIn(contextTexts(blocks)))
  const images = imagesOf(blocks)
  const command = typedCommand(blocks)
  const words = command === undefined ? wordsOf(blocks).map((block) => wordsIn(textOf(block))) : [command]
  if (words.length > 0 || images.length > 0) {
    const text = words.join('\n\n')
    const key = `user:${hash([text, images.length])}`
    const said = command === undefined && images.length === 0 ? peersIn(text) : undefined
    items.push(said === undefined ? { key, kind: 'user', text, images } : { key, kind: 'work', text: saidText(said), images: [], said })
  }
  return items
}

const SKILL = /^\s*(?:\(Re-invocation of [^\n]*\)\n)?Base directory for this skill: /

const isLoadedSkill = (blocks: readonly Block[]): boolean => {
  const words = wordsOf(blocks)
  return typedCommand(blocks) === undefined && words.length > 0 && words.every((block) => SKILL.test(textOf(block)))
}

export const skillsIn = (messages: readonly ApiMessage[]): Block[] =>
  messages.filter(({ role }) => role === 'user').flatMap((message) => blocksOf(message).filter((block) => block.type === 'text' && SKILL.test(textOf(block))))

export const opensTurn = (messages: readonly ApiMessage[], index: number): boolean => {
  const message = messages[index]!
  const blocks = blocksOf(message)
  if (blocks.some(isNotice) && endsTurn(messages, index)) return true
  if (message.role !== 'user' || blocks.some((block) => block.type === 'tool_result') || isLoadedSkill(blocks)) return false
  return wordsOf(blocks).length > 0 || blocks.some((block) => block.type === 'image' || (block.type === 'text' && PLUGIN_PROMPT.test(textOf(block))))
}

export const turnStart = (messages: readonly ApiMessage[]): number => Math.max(0, messages.findLastIndex((_, index) => opensTurn(messages, index)))
