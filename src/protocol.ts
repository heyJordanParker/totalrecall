import type { BoardCall, BoardCallAnswer, Mail } from '../node_modules/@cmodjs/core/mod.js'

export type Block = { readonly type: string; readonly [field: string]: unknown }

export type Zoom = { readonly id: number | string; readonly n?: number | string; readonly at?: number | string }

export type Recall = { readonly scope: 'global' | 'user' | 'project' | 'local'; readonly isBranched: boolean }

export type FoldSystem = readonly { readonly text: string; readonly cache?: true }[]

export type Fold = { readonly system: FoldSystem; readonly content: readonly Block[]; readonly maxTokens: number; readonly effort: string; readonly thinking: boolean }

export type FoldUsage = { readonly input_tokens?: number; readonly cache_read_input_tokens?: number; readonly cache_creation_input_tokens?: number }

export type FoldAnswer = ({ readonly isAnswered: true; readonly text: string } | { readonly isAnswered: false; readonly reason: string; readonly status?: number | null }) & { readonly usage?: FoldUsage }

export type HandedFold = Fold & { readonly id: number }

export type FoldLine = { readonly id: number; readonly answer: FoldAnswer }

export type Pulled = { readonly folds: readonly HandedFold[]; readonly isMore: boolean } | { readonly waitMs: number }

export type Device = { readonly id: string; readonly name: string }

export type Held = { readonly holds: boolean; readonly home: Device | null }

export type FilterMetadata = { readonly strip: true } | { readonly session: string; readonly device: string; readonly history: string; readonly agent?: string; readonly branched?: true; readonly copyOf?: string }

export type FilteredRequest = { readonly id: string; readonly path: string; readonly headers: Readonly<Record<string, string>>; readonly body: unknown }
export type RequestAnswer = { readonly headers?: Readonly<Record<string, string | null>>; readonly body?: unknown }
export type FilteredResponse = { readonly id: string; readonly body: unknown; readonly endOfStream: boolean }

export type Routed = Pick<Mail, 'session' | 'type' | 'text'> & { readonly from?: string | null }

declare module 'claude-code' {
  interface AgentSettings {
    readonly recall?: Recall['scope'] | 'off'
    readonly team?: string
    readonly history?: 'linear' | 'branched'
  }
  interface CmodInterfaces {
    'totalrecall/Filter': {
      methods: {
        request(input: { readonly request: FilteredRequest }, metadata: FilterMetadata): RequestAnswer
        response(input: { readonly response: FilteredResponse }, metadata: FilterMetadata): void
      }
      events: Record<never, never>
    }
    'totalrecall/Threads': {
      methods: {
        decide(call: BoardCall): BoardCallAnswer | undefined
        route(mail: Routed, newBranch: string): string
        release(session: string): void
      }
      events: Record<never, never>
    }
    'totalrecall/Recall': {
      methods: { state(): Recall | null }
      events: { Change: Record<never, never> }
    }
  }
}
