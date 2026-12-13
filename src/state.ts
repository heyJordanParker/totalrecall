export type TotalrecallState = {
  session: { isOn: boolean }
  memory: { hasTools: boolean; recall: string }
}

export const initialState: TotalrecallState = { session: { isOn: false }, memory: { hasTools: false, recall: '' } }
