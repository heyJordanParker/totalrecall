export type Block = { readonly type: string; readonly [field: string]: unknown }

export type Zoom = { readonly id: number | string; readonly n?: number; readonly at?: number }

export type Recall = { readonly scope: 'global' | 'user' | 'project' | 'local'; readonly isBranched: boolean }

export type FoldSystem = readonly { readonly text: string; readonly cache?: true }[]

export type Fold = { readonly system: FoldSystem; readonly content: readonly Block[]; readonly maxTokens: number; readonly effort: string; readonly thinking: boolean }

export type FoldUsage = { readonly input_tokens?: number; readonly cache_read_input_tokens?: number; readonly cache_creation_input_tokens?: number }

export type FoldAnswer = ({ readonly isAnswered: true; readonly text: string } | { readonly isAnswered: false; readonly reason: string; readonly status?: number | null }) & { readonly usage?: FoldUsage }

export type Pulled = { readonly fold: Fold & { readonly id: number } } | { readonly waitMs: number }

declare module 'claude-code' {
  interface CmodInterfaces {
    'totalrecall/Recall': {
      methods: { state(): Recall | null }
      events: { Change: Record<never, never> }
    }
  }
}
