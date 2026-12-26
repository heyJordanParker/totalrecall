import { providers } from '@cmodjs/core/mod.js'
import type { OldHolder } from './holders.ts'

const DATABASE = 'mod:totalrecall'

let isKept: Promise<boolean> | undefined

export const oldHolders = async (agent: string, device: string | undefined): Promise<readonly OldHolder[]> => {
  const database = (await providers('cmod/Database')).find((each) => each.device?.id === device)
  if (database === undefined) throw new Error('cmod keeps no documents on this computer.')
  isKept ??= database.databases().then((all) => all.some(({ name }) => name === DATABASE))
  isKept.catch(() => (isKept = undefined))
  if (!(await isKept)) return []
  return (await database.all(DATABASE, { prefix: `${agent}/` })).map(({ id, body }) => {
    const { holder, at } = body as { readonly holder: string; readonly at: string }
    return { name: id.slice(agent.length + 1), session: holder, at }
  })
}
