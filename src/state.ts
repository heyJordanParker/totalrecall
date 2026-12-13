export type Recall = { memory: 'global' | 'user' | 'project' | 'local'; isBranched: boolean }

export type TotalrecallState = {
  session: { isOn: boolean }
  memory: { hasTools: boolean; recall: Recall | null }
}

export const initialState: TotalrecallState = { session: { isOn: false }, memory: { hasTools: false, recall: null } }
