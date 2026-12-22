import type { Device, Held } from './protocol.js'

export type Reach = <Answer>(device: Device, path: string, input: object) => Promise<Answer>

export class TwoChats extends Error {}

export const holderOf = async (devices: readonly Device[], reach: Reach): Promise<Device> => {
  const copies = await Promise.all(devices.map(async (device) => ({ device, held: await reach<Held>(device, '/holds', {}).catch(() => undefined) })))
  const holders = copies.filter(({ held }) => held?.holds === true).map(({ device }) => device)
  if (holders.length > 1) throw new TwoChats(`${holders.map(({ name }) => name).join(' and ')} each hold a chat, so recall stays off until only one does.`)
  const [holder] = holders
  if (holder !== undefined) {
    await Promise.allSettled(copies.filter(({ device, held }) => held !== undefined && device.id !== holder.id && held.home?.id !== holder.id).map(({ device }) => reach(device, '/home', { device: holder })))
    return holder
  }
  const silent = copies.find(({ held }) => held?.home != null)?.held?.home ?? copies.find(({ held }) => held === undefined)?.device
  if (silent != null) throw new Error(`The chat on ${silent.name} does not answer.`)
  const [first] = [...devices].sort((a, b) => a.id.localeCompare(b.id))
  if (first === undefined) throw new Error('No computer runs total recall’s program yet.')
  await reach(first, '/start', {})
  return first
}
