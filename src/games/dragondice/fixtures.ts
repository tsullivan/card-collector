/** The real catalogue, for tests: it comes with the app. Node only. */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SCHEMA_VERSION } from '../../lib/data/types.ts'
import type { IndexFile, Printing } from '../../lib/data/types.ts'
import { readGroups, transform } from './transform.ts'
import type { RawCatalogue } from './transform.ts'

export const catalogue = JSON.parse(readFileSync(join(import.meta.dirname, 'dice.json'), 'utf8')) as RawCatalogue

/** Where addresses such as `/dice-art/x.svg` are served from. */
export const PUBLIC = join(import.meta.dirname, '../../../public')

export const index: IndexFile = {
  schemaVersion: SCHEMA_VERSION,
  builtAt: '2026-12-25T00:00:00Z',
  sourceUpdatedAt: '2026-12-25T00:00:00Z',
  sets: readGroups(catalogue.groups),
  printings: catalogue.dice.map(transform),
}

export function die(name: string): Printing {
  const found = index.printings.find((p) => p.name === name)
  if (!found) throw new Error(`No die is called ${name}`)
  return found
}

/** Whether an address is a die picture that comes with the app. */
export const isPicture = (address: string): boolean =>
  address.startsWith('/dice-art/') && existsSync(join(PUBLIC, address))
