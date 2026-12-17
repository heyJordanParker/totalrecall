export type Block = { readonly type: string; readonly [field: string]: unknown }

export type Zoom = { readonly id: number | string; readonly n?: number; readonly at?: number }

export type Recall = { readonly scope: 'global' | 'user' | 'project' | 'local'; readonly isBranched: boolean }

declare module 'claude-code' {
  interface CmodInterfaces {
    'totalrecall/Recall': {
      methods: { state(): Recall | null }
      events: { Change: Record<never, never> }
    }
  }
}
