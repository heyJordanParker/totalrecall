export type List = { readonly name: string; readonly tool?: string; readonly opens: RegExp; readonly changes: RegExp; readonly entries: RegExp; readonly named: RegExp }

const SKILLS: List = { name: 'Skills', tool: 'Skill', opens: /^The following skills are available for use/, changes: /^(?!)/, entries: /\n(?=- \S[^\n]*?: )/, named: /^- (.+?): / }
const AGENTS: List = { name: 'agents', tool: 'Agent', opens: /^Available agent types for/, changes: /^(?:New agent types are now available|The following agent types are no longer available)/, entries: SKILLS.entries, named: SKILLS.named }
const TOOLS: List = { name: 'tools to load', tool: 'ToolSearch', opens: /^The following deferred tools are (?:now )?available/, changes: /^(?:The following (?:tools just became|(?:deferred )?tools are no longer) available|\d+ deferred tools? (?:is|are) available again)/, entries: /\n/, named: /^([\w-]+)/ }
const SERVERS: List = { name: 'MCP server instructions', opens: /^# MCP Server Instructions\n/, changes: /^The following MCP servers have disconnected/, entries: /\n\n(?=## )/, named: /^## ([^\n]+)/ }
export const LISTS: readonly List[] = [TOOLS, AGENTS, SERVERS, SKILLS]

const PIECES = /\n\n(?=\0|The following (?:deferred tools|tools|agent types|skills) (?:are|just)|The following MCP servers (?:are configured|have disconnected)|Available agent types for|New agent types are|\d+ deferred tools? (?:is|are) available again|# MCP Server Instructions\n|# Environment|You are powered by|While [^\n]* mode is active:|Today's date is|[\w:.]+ hook (?:additional context|success):)/g

export const piecesOf = (text: string, quoting: readonly RegExp[]): string[] => {
  const plain = quoting.reduce((left, pattern) => left.replace(pattern, (quoted) => '\0'.repeat(quoted.length)), text)
  const cuts = [...plain.matchAll(PIECES)].map(({ index }) => index)
  return [0, ...cuts].map((cut, k) => text.slice(k === 0 ? 0 : cut + 2, cuts[k]))
}

const entriesOf = ({ entries, named }: List, text: string): { readonly name: string | undefined; readonly text: string }[] =>
  text.split(entries).map((entry) => ({ name: named.exec(entry)?.[1], text: entry }))

export const differenceOf = (list: List, shared: string, own: string | undefined): string[] => {
  if (own === undefined) return [`The list of ${list.name} before the chat is another session's. This session's own comes in this turn, once Claude Code sends it.`]
  const theirs = entriesOf(list, shared)
  const mine = entriesOf(list, own)
  const [known, names] = [new Set(theirs.map(({ text }) => text)), new Set(mine.map(({ name }) => name))]
  const unlike = mine.filter(({ text }) => !known.has(text)).map(({ text }) => text)
  const gone = theirs.flatMap(({ name }) => (name === undefined || names.has(name) ? [] : [name]))
  return [
    ...(unlike.length === 0 ? [] : [`In this session, these entries replace or join the list of ${list.name} before the chat:\n\n${unlike.join('\n')}`]),
    ...(gone.length === 0 ? [] : [`In this session, the list of ${list.name} before the chat has none of these: ${gone.join(', ')}`]),
  ]
}
