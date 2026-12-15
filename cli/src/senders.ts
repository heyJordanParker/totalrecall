export type CmodJson = (args: readonly string[]) => Promise<unknown>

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
  constructor(private readonly cmod: CmodJson) {}

  async ofProcess(computer: string, pid: number, startedBefore: number | undefined): Promise<string | undefined> {
    const running = (await this.cmod(['sessions', 'list', '--device', computer, '--running', '--every-project'])) as readonly Running[]
    const found = running.find(({ process }) => process?.pid === pid && (startedBefore === undefined || Date.parse(process.startedAt ?? '') < startedBefore))
    return found === undefined ? undefined : (entryAgent(found.metadata) ?? found.agentType ?? 'claude')
  }

  async ofSession(session: string, agent: string | undefined): Promise<string> {
    return entryAgent(await this.cmod(['sessions', 'read', 'metadata', session])) ?? agent ?? 'claude'
  }
}

export const cmodJson: CmodJson = async (args) => {
  const run = Bun.spawn(['cmod', ...args, '--json'], { stdout: 'pipe', stderr: 'pipe' })
  const [output, errors, code] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited])
  if (code !== 0) throw new Error(`cmod ${args.join(' ')} failed: ${errors.trim()}`)
  return JSON.parse(output)
}
