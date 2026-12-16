/**
 * Scryfall's bulk card file, which `scripts/build-data.ts` downloads and reads. Node only.
 *
 * Must only use TypeScript syntax that Node can strip.
 */
import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { StringDecoder } from 'node:string_decoder'
import { createGunzip } from 'node:zlib'
import type { Printing } from '../../lib/data/types.ts'
import type { CardSource } from '../types.ts'
import { meta } from './meta.ts'
import { transform, transformSet } from './transform.ts'
import type { RawCard, RawSet } from './transform.ts'

const API = 'https://api.scryfall.com'
const API_SPACING_MS = 500

/** Streams a gzipped JSON Lines file, one line at a time. */
async function eachLine(path: string, onLine: (line: string, n: number) => void): Promise<void> {
  await pipeline(createReadStream(path), createGunzip(), async (source) => {
    const decoder = new StringDecoder('utf8')
    let rest = ''
    let n = 0
    for await (const chunk of source) {
      const lines = (rest + decoder.write(chunk as Buffer)).split('\n')
      rest = lines.pop()!
      for (const line of lines) {
        n++
        if (line.trim()) onLine(line, n)
      }
    }
    rest += decoder.end()
    if (rest.trim()) onLine(rest, n + 1)
  })
}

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
    return { updatedAt: entry.updated_at, cardsUrl: entry.jsonl_download_uri, sets }
  },

  readSets(body) {
    const { data } = body as { data?: RawSet[] }
    if (!data?.length) throw new Error('The sets response has no sets')
    return data.map(transformSet)
  },

  async readCards(file, sets, today) {
    const bySet = new Map(sets.map((s) => [s.code, s]))
    const printings: Printing[] = []
    await eachLine(file, (line, n) => {
      let raw: RawCard
      try {
        raw = JSON.parse(line) as RawCard
      } catch {
        throw new Error(`Line ${n} of the card file isn't valid JSON`)
      }
      const printing = transform(raw, today, bySet)
      if (printing) printings.push(printing)
    })
    return printings
  },
}
