import { expect, test } from 'bun:test'
import { holderOf, TwoChats, type Reach } from '../src/holder.js'
import type { Device, Held } from '../src/protocol.js'

const LAPTOP: Device = { id: 'a-laptop', name: 'laptop' }
const SERVER: Device = { id: 'b-server', name: 'server' }

const computers = (held: Record<string, Held | undefined>) => {
  const told: [string, string, object][] = []
  const reach = (async (device: Device, path: string, input: object) => {
    const answer = held[device.id]
    if (answer === undefined) throw new Error('unreachable')
    if (path === '/holds') return answer
    told.push([device.name, path, input])
    return {}
  }) as Reach
  return { reach, told }
}

test('the copy that holds the chat is found, and every other copy remembers its computer', async () => {
  const { reach, told } = computers({ 'a-laptop': { holds: false, home: null }, 'b-server': { holds: true, home: null } })
  expect(await holderOf([LAPTOP, SERVER], reach)).toEqual(SERVER)
  expect(told).toEqual([['laptop', '/home', { device: SERVER }]])
})

test('a copy that remembers the holder already is told nothing', async () => {
  const { reach, told } = computers({ 'a-laptop': { holds: false, home: SERVER }, 'b-server': { holds: true, home: null } })
  await holderOf([LAPTOP, SERVER], reach)
  expect(told).toEqual([])
})

test('while the holder is off, the computer that remembers it names it and starts no second chat', async () => {
  const { reach, told } = computers({ 'a-laptop': { holds: false, home: SERVER } })
  await expect(holderOf([LAPTOP], reach)).rejects.toThrow('The chat on server does not answer.')
  expect(told).toEqual([])
})

test('a copy that does not answer may hold the chat, so no other copy starts one', async () => {
  const { reach, told } = computers({ 'a-laptop': { holds: false, home: null }, 'b-server': undefined })
  await expect(holderOf([LAPTOP, SERVER], reach)).rejects.toThrow('The chat on server does not answer.')
  expect(told).toEqual([])
})

test('with no chat anywhere, every computer picks the same one to start it', async () => {
  const none = { holds: false, home: null }
  for (const devices of [[LAPTOP, SERVER], [SERVER, LAPTOP]]) {
    const { reach, told } = computers({ 'a-laptop': none, 'b-server': none })
    expect(await holderOf(devices, reach)).toEqual(LAPTOP)
    expect(told).toEqual([['laptop', '/start', {}]])
  }
})

test('two copies that both hold a chat are refused by name', async () => {
  const { reach } = computers({ 'a-laptop': { holds: true, home: null }, 'b-server': { holds: true, home: null } })
  await expect(holderOf([LAPTOP, SERVER], reach)).rejects.toThrow(TwoChats)
  await expect(holderOf([LAPTOP, SERVER], reach)).rejects.toThrow('laptop and server each hold a chat')
})
