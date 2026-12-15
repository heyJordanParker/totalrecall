export type Recall = { memory: 'global' | 'user' | 'project' | 'local'; isBranched: boolean }

export type TotalrecallState = {
  session: { isOn: boolean; applied: Recall['memory'] | 'off' | null }
  memory: { hasTools: boolean; recall: Recall | null }
}

export const initialState: TotalrecallState = { session: { isOn: false, applied: null }, memory: { hasTools: false, recall: null } }
