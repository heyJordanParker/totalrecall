export type TotalrecallState = {
  session: { conversations: Record<string, string> }
}

export const initialState: TotalrecallState = { session: { conversations: {} } }
