import { AbovePrompt, BelowPrompt, type WidgetInit } from '../../node_modules/@cmodjs/core/mod.js'
import { Text } from '../../node_modules/@cmodjs/core/ui/elements.js'
import type { TotalrecallState } from '../state.js'

export const recallWidget: WidgetInit<TotalrecallState> = {
  id: 'recall',
  title: 'Recall',
  areas: [BelowPrompt, AbovePrompt],
  render: (mod) => (mod.state.memory.recall === '' ? undefined : <Text>recall: {mod.state.memory.recall}</Text>),
}
