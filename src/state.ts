export type Recall = { memory: 'global' | 'user' | 'project' | 'local'; isBranched: boolean }

export type TotalrecallState = {
  session: { applied: Recall['memory'] | 'off' | null; isBranched: boolean; fromEntry: boolean; conversations: Record<string, string> }
  memory: { recall: Recall | null }
}

export const initialState: TotalrecallState = { session: { applied: null, isBranched: false, fromEntry: false, conversations: {} }, memory: { recall: null } }
