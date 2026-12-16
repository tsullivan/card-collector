/**
 * Scryfall's bulk card file, which `scripts/build-data.ts` downloads and reads. Node only.
 *
 * Must only use TypeScript syntax that Node can strip.
 */
import type { Printing } from '../../lib/data/types.ts'
import { eachLine } from '../eachLine.ts'
import type { CardSource } from '../types.ts'
import { meta } from './meta.ts'
import { transform, transformSet } from './transform.ts'
import type { RawCard, RawSet } from './transform.ts'

const API = 'https://api.scryfall.com'
const API_SPACING_MS = 500

export const source: CardSource = {
  name: meta.source.name,
  kinds: meta.kinds,
  filterVersion: 1,
  files: { cards: 'default_cards.jsonl.gz', sets: 'sets.json' },

  async latest(net) {
    const bulk = (await net.json(`${API}/bulk-data`)) as {
      data?: { type: string; updated_at?: string; jsonl_download_uri?: string }[]
    }
    const entry = bulk.data?.find((d) => d.type === 'default_cards')
    if (!entry?.updated_at || !entry.jsonl_download_uri) {
      throw new Error('The bulk data list has no usable default_cards entry')
    }
    await net.sleep(API_SPACING_MS)
    const sets = await net.json(`${API}/sets`)
    const url = entry.jsonl_download_uri
    return { updatedAt: entry.updated_at, sets, download: (path) => net.save(url, path) }
  },

  readSets(body) {
    const { data } = body as { data?: RawSet[] }
    if (!data?.length) throw new Error('The sets response has no sets')
    return data.map(transformSet)
  },

  async readCards(file, sets, today) {
    const bySet = new Map(sets.map((s) => [s.code, s]))
    const printings: Printing[] = []
    await eachLine(file, (raw) => {
      const printing = transform(raw as RawCard, today, bySet)
      if (printing) printings.push(printing)
    })
    return printings
  },
}
