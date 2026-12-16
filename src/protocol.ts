import type { Recall } from './state.js'

export type Block ={ readonly type: string; readonly [field: string]: unknown }

export type Zoom = { readonly id: number | string; readonly n?: number; readonly at?: number }

declare module 'claude-code' {
  interface CmodInterfaces {
    'totalrecall/Recall': {
      methods: {
        zoom(history: string, input: Zoom): Block[]
        date(history: string, id: number): string
        agent(history: string, name: string): string | null
        view(history: string, session: string): string
      }
      events: Record<never, never>
    }
    'totalrecall/Session': {
      methods: {
        recall(): Recall | null
      }
      events: { Change: Record<never, never> }
    }
  }
}
