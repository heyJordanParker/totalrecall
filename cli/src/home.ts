import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Device, Held } from '../../src/protocol.ts'

export class Home {
  private readonly path: string

  constructor(private readonly folder: string) {
    this.path = join(folder, 'home')
  }

  held(): Held {
    return { holds: existsSync(join(this.folder, 'main')), home: existsSync(this.path) ? (JSON.parse(readFileSync(this.path, 'utf8')) as Device) : null }
  }

  keep(device: Device): void {
    mkdirSync(this.folder, { recursive: true })
    writeFileSync(this.path, JSON.stringify(device))
  }
}
