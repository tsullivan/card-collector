/**
 * TCGCSV's daily copy of TCGplayer's Pokémon sets, cards and prices, which
 * `scripts/build-data.ts` downloads and reads. Node only.
 *
 * TCGCSV asks for one sync a day at most, 100 ms between requests, and a User-Agent that names
 * the program. See https://tcgcsv.com/docs.
 *
 * Must only use TypeScript syntax that Node can strip.
 */
import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { createGzip } from 'node:zlib'
import { eachLine } from '../eachLine.ts'
import type { CardSource, Net } from '../types.ts'
import { meta } from './meta.ts'
import { readGroups, readSets } from './transform.ts'
import type { RawGroup, RawGroupFile, RawPrice, RawProduct } from './transform.ts'

const API = 'https://tcgcsv.com'
/** TCGplayer's number for Pokémon. */
const CATEGORY = `${API}/tcgplayer/3`
const SPACING_MS = 100
const RETRY_MS = 2000

function results<T>(body: unknown, what: string): T[] {
  const { success, results } = (body ?? {}) as { success?: boolean; results?: T[] }
  if (!success || !Array.isArray(results)) throw new Error(`TCGCSV's ${what} isn't usable`)
  return results
}

function groupsOf(body: unknown): RawGroup[] {
  const groups = results<RawGroup>(body, 'set list')
  if (!groups.length) throw new Error('The set list has no sets')
  return groups
}

/** Each set's cards and prices, as one gzipped line per set. */
async function download(net: Net, groups: RawGroup[], path: string): Promise<void> {
  const get = async <T>(url: string): Promise<T[]> => {
    const once = async () => {
      await net.sleep(SPACING_MS)
      return results<T>(await net.json(url), new URL(url).pathname)
    }
    try {
      return await once()
    } catch (error) {
      // One more try, as there are hundreds of requests. Never after a rate limit.
      if ((error as { rateLimited?: boolean }).rateLimited) throw error
      await net.sleep(RETRY_MS)
      return once()
    }
  }
  await pipeline(
    async function* () {
      for (const group of groups) {
        const products = await get<RawProduct>(`${CATEGORY}/${group.groupId}/products`)
        const prices = await get<RawPrice>(`${CATEGORY}/${group.groupId}/prices`)
        yield `${JSON.stringify({ group, products, prices })}\n`
      }
    },
    createGzip(),
    createWriteStream(path),
  )
}

export const source: CardSource = {
  name: 'TCGCSV',
  kinds: meta.kinds,
  filterVersion: 1,
  files: { cards: 'cards.jsonl.gz', sets: 'sets.json' },
  downloadNote: ' (two requests per set, about a minute)',

  async latest(net) {
    const stamp = new Date((await net.text(`${API}/last-updated.txt`)).trim())
    if (Number.isNaN(stamp.getTime())) throw new Error('TCGCSV didn’t say when it was last updated')
    await net.sleep(SPACING_MS)
    const body = await net.json(`${CATEGORY}/groups`)
    const groups = groupsOf(body)
    return { updatedAt: stamp.toISOString(), sets: body, download: (path) => download(net, groups, path) }
  },

  readSets(body) {
    return readSets(groupsOf(body))
  },

  async readCards(file, _sets, today) {
    const files: RawGroupFile[] = []
    await eachLine(file, (line) => files.push(line as RawGroupFile))
    return readGroups(files, today)
  },
}
