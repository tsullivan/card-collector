/**
 * Card data that grows as the page asks a helper for more, for a game whose whole index is too big
 * to load, such as comics. The data on hand, and what the helper sends, are put together as one
 * `CardData`, so search and the grids work as they do on a whole index.
 */
import { cardDataFrom } from './load.ts'
import type { CardData } from './load.ts'
import type { Printing, SetInfo } from './types.ts'
import { words } from '../words.ts'

/** What the helper answers: a slice of the index. */
interface Slice {
  sets: SetInfo[]
  printings: Printing[]
}

export interface Remote {
  /** Brings the series that the words name, once the typing has paused. */
  search(text: string): void
  /** Brings these series, by set code, unless the page has them. */
  series(codes: string[]): void
}

interface Options {
  /** Where the helper is, such as `/comics-api`. */
  api: string
  /** Told of each bigger `CardData`. */
  onData: (data: CardData) => void
  /** Told when the helper can't answer. */
  onError: (message: string) => void
  doFetch?: typeof fetch
  /** How long typing must pause before a search is sent. */
  delayMs?: number
}

export const SEARCH_DELAY_MS = 250
export const SERIES_PER_ASK = 50

export function createRemote(base: CardData, options: Options): Remote {
  const doFetch = options.doFetch ?? fetch
  const printings = new Map<string, Printing>()
  for (const name of base.names) for (const p of name.printings) printings.set(p.id, p)
  const sets = new Map<string, SetInfo>(base.sets)
  /** Series asked for, and answered or on their way. */
  const asked = new Set<string>(sets.keys())
  const searched = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined

  async function bring(path: string): Promise<boolean> {
    try {
      const response = await doFetch(`${options.api}/${path}`)
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null
        throw new Error(body?.error ?? `HTTP ${response.status}`)
      }
      const slice = (await response.json()) as Slice
      let added = false
      for (const set of slice.sets) {
        sets.set(set.code, set)
        asked.add(set.code)
      }
      for (const p of slice.printings) {
        if (!printings.has(p.id)) added = true
        printings.set(p.id, p)
      }
      if (added) options.onData(cardDataFrom([...printings.values()], sets.values(), base.sourceUpdatedAt))
      return true
    } catch (error) {
      options.onError(`Couldn’t look up more ${words().cards}: ${(error as Error).message}`)
      return false
    }
  }

  return {
    search(text) {
      clearTimeout(timer)
      const key = text.trim().toLowerCase().replace(/\s+/g, ' ')
      if (key.length < 2 || searched.has(key)) return
      timer = setTimeout(() => {
        searched.add(key)
        // A search that failed is made again when the words are typed again.
        void bring(`search?q=${encodeURIComponent(key)}`).then((ok) => {
          if (!ok) searched.delete(key)
        })
      }, options.delayMs ?? SEARCH_DELAY_MS)
    },
    series(codes) {
      const wanted = [...new Set(codes)].filter((code) => !asked.has(code))
      if (!wanted.length) return
      for (const code of wanted) asked.add(code)
      // The helper answers for at most this many series at a time, so a big deck is asked in turns.
      for (let i = 0; i < wanted.length; i += SERIES_PER_ASK) {
        const group = wanted.slice(i, i + SERIES_PER_ASK)
        // A series that failed is asked for again the next time.
        void bring(`series?codes=${encodeURIComponent(group.join(','))}`).then((ok) => {
          if (!ok) for (const code of group) asked.delete(code)
        })
      }
    },
  }
}
