import { AbovePrompt, BelowPrompt, type WidgetInit } from '../../node_modules/@cmodjs/core/mod.js'
import { Badge } from '../../node_modules/@cmodjs/core/ui/components.js'
import { Text, type Color } from '../../node_modules/@cmodjs/core/ui/elements.js'
import type { Recall, TotalrecallState } from '../state.js'

const COLORS: Record<Recall['memory'], Color> = { global: 'magenta', user: 'blue', project: 'green', local: 'yellow' }

export const recallWidget: WidgetInit<TotalrecallState> = {
  id: 'recall',
  title: 'Recall',
  areas: [BelowPrompt, AbovePrompt],
  render: (mod) => {
    const { recall } = mod.state.memory
    if (recall === null) return undefined
    return (
      <Text>
        <Text dimColor>recall </Text>
        <Badge color={COLORS[recall.memory]}>{recall.memory}</Badge>
        {recall.isBranched ? <Text dimColor> branched</Text> : null}
      </Text>
    )
  },
}
