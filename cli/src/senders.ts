export type CmodJson = (args: readonly string[]) => Promise<unknown>

const CMOD_MS = 10_000

type Running = {
  readonly agentType?: string
  readonly metadata?: unknown
  readonly process?: { readonly pid?: number; readonly startedAt?: string }
}

const entryAgent = (metadata: unknown): string | undefined => {
  const entry = typeof metadata === 'object' && metadata !== null ? (metadata as Record<string, unknown>)['totalrecall'] : undefined
  const agent = typeof entry === 'object' && entry !== null ? (entry as Record<string, unknown>)['agent'] : undefined
  return typeof agent === 'string' && agent !== '' ? agent : undefined
}

export class Senders {
  private readonly listings = new Map<string, Promise<readonly Running[]>>()

  constructor(private readonly cmod: CmodJson) {}

  async ofProcess(computer: string, pid: number, startedBefore: number | undefined): Promise<string | undefined> {
    const running = await this.runningOn(computer)
    const found = running.find(({ process }) => process?.pid === pid && (startedBefore === undefined || Date.parse(process.startedAt ?? '') < startedBefore))
    return found === undefined ? undefined : (entryAgent(found.metadata) ?? found.agentType ?? 'claude')
  }

  private runningOn(computer: string): Promise<readonly Running[]> {
    const listing = this.listings.get(computer) ?? (this.cmod(['sessions', 'list', '--device', computer, '--running', '--every-project']) as Promise<readonly Running[]>).finally(() => this.listings.delete(computer))
    this.listings.set(computer, listing)
    return listing
  }

  async ofSession(session: string, agent: string | undefined): Promise<string> {
    return entryAgent(await this.cmod(['sessions', 'read', 'metadata', session])) ?? agent ?? 'claude'
  }
}

export const cmodJson = async (args: readonly string[], timeoutMs = CMOD_MS): Promise<unknown> => {
  const run = Bun.spawn(['cmod', ...args, '--json'], { stdout: 'pipe', stderr: 'pipe', timeout: timeoutMs })
  const [output, errors, code] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited])
  if (run.signalCode !== null) throw new Error(`cmod ${args.join(' ')} gave no answer in ${timeoutMs / 1000} s`)
  if (code !== 0) throw new Error(`cmod ${args.join(' ')} failed: ${errors.trim()}`)
  return JSON.parse(output)
}
