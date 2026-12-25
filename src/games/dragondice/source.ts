/**
 * The Dragon Dice catalogue, `dice.json`, which comes with the app. `scripts/dice/export.py` makes
 * it. Node only.
 *
 * Must only use TypeScript syntax that Node can strip.
 */
import { copyFile, readFile } from 'node:fs/promises'
import type { CardSource } from '../types.ts'
import { meta } from './meta.ts'
import { readGroups, transform } from './transform.ts'
import type { RawCatalogue } from './transform.ts'

const FILE = new URL('./dice.json', import.meta.url)

const read = async (file: URL | string) => JSON.parse(await readFile(file, 'utf8')) as RawCatalogue

export const source: CardSource = {
  name: 'Dragon Dice',
  kinds: meta.kinds,
  filterVersion: 1,
  files: { cards: 'dice.json', sets: 'groups.json' },
  local: true,

  async latest() {
    const { updated, groups } = await read(FILE)
    // The middle of the day, so it's the same date in every American time zone.
    return { updatedAt: `${updated}T17:00:00Z`, sets: groups, download: (path) => copyFile(FILE, path) }
  },

  readSets: (body) => readGroups(body as RawCatalogue['groups']),

  async readCards(file) {
    return (await read(file)).dice.map(transform)
  },
}
