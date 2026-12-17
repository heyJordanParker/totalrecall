export type Recall = { memory: 'global' | 'user' | 'project' | 'local'; isBranched: boolean }

export type TotalrecallState = {
  session: { isOn: boolean; applied: Recall['memory'] | 'off' | null }
  memory: { recall: Recall | null }
}

export const initialState: TotalrecallState = { session: { isOn: false, applied: null }, memory: { recall: null } }
