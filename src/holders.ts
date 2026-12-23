import { device, providers } from '../node_modules/@cmodjs/core/mod.js'

const DATABASE = 'mod:totalrecall'
const REVISIONS_KEPT = 10

export type Held = { readonly holder: string; readonly at: string }
type Stored = { readonly id: string; readonly revision: { readonly edits: number; readonly hash: string }; readonly body: unknown }
export type Found = Held & { readonly stored: Stored }

const foundIn = (stored: Stored | null): Found | undefined => (stored === null ? undefined : { ...(stored.body as Held), stored })

export const storedHolders = () => {
  const open = async () => {
    const [{ id }, found] = await Promise.all([device.read(), providers('cmod/Database')])
    const database = found.find((each) => each.device?.id === id)
    if (database === undefined) throw new Error('cmod keeps no documents on this computer.')
    await database.create({ name: DATABASE, isReplicated: false })
    await database.setRevisionLimit(DATABASE, REVISIONS_KEPT)
    return database
  }
  let opened: ReturnType<typeof open> | undefined
  const database = (): ReturnType<typeof open> => {
    const now = (opened ??= open())
    now.catch(() => {
      if (opened === now) opened = undefined
    })
    return now
  }

  const writing = new Map<string, Promise<unknown>>()
  const inTurn = <Answer,>(list: string, name: string, work: () => Promise<Answer>): Promise<Answer> => {
    const id = `${list}/${name}`
    const answer = (writing.get(id) ?? Promise.resolve()).then(work, work)
    writing.set(id, answer)
    const end = (): void => {
      if (writing.get(id) === answer) writing.delete(id)
    }
    answer.then(end, end)
    return answer
  }

  const find = async (list: string, name: string): Promise<Found | undefined> => foundIn((await (await database()).get(DATABASE, `${list}/${name}`)) as Stored | null)

  const write = async (list: string, name: string, found: Found | undefined, holder: string | undefined): Promise<boolean> => {
    const body: Record<string, string> = holder === undefined ? {} : { holder, at: new Date().toISOString() }
    try {
      await (await database()).put(DATABASE, { id: `${list}/${name}`, base: found?.stored.revision ?? null, body, isDeleted: holder === undefined })
      return true
    } catch (error) {
      if ((await find(list, name))?.stored.revision.hash === found?.stored.revision.hash) throw error
      return false
    }
  }

  return {
    inTurn,
    find,
    take: write,
    all: async (list: string): Promise<Record<string, string>> => {
      const stored = (await (await database()).all(DATABASE, { prefix: `${list}/` })) as readonly Stored[]
      return Object.fromEntries(stored.map(({ id, body }) => [id.slice(list.length + 1), (body as Held).holder]))
    },
    give: (list: string, name: string, holder: string): Promise<void> =>
      inTurn(list, name, async () => {
        for (;;) {
          const found = await find(list, name)
          if (found?.holder === holder || (await write(list, name, found, holder))) return
        }
      }),
    giveUp: (list: string, name: string, holder: string): Promise<void> =>
      inTurn(list, name, async () => {
        for (;;) {
          const found = await find(list, name)
          if (found?.holder !== holder || (await write(list, name, found, undefined))) return
        }
      }),
  }
}
