/** What the search box offers, and which printings each choice opens. */
import { colorNames, initialHighlight, powerToughness } from './cards.ts'
import type { CardData } from './data/load.ts'
import { comparePrintings, findBySetNumber } from './data/lookup.ts'
import { normalize, searchNames } from './data/rank.ts'
import type { NameEntry } from './data/rank.ts'
import { parentCode } from './data/sets.ts'
import type { SetMap } from './data/sets.ts'
import type { Printing } from './data/types.ts'
import { parseSetNumber } from './parseQuery.ts'

export type Suggestion =
  | { type: 'lookup'; key: string; entry: NameEntry; printing: Printing }
  | { type: 'name'; key: string; entry: NameEntry }

export interface Suggestions {
  items: Suggestion[]
  /** Set when a set + number search found nothing at all. */
  noLookupMatch: boolean
}

/** The name group a printing's grid opens under. */
export function entryFor(data: CardData, printing: Printing): NameEntry | undefined {
  const faces = printing.name.split(' // ')
  if (printing.kind === 'token') {
    return data.namesByKey.get(`token|${printing.faces?.[0]?.name ?? faces[0]}`)
  }
  const name = faces.every((f) => f === faces[0]) ? faces[0] : printing.name
  return data.namesByKey.get(`card|${name}`)
}

export function suggest(data: CardData, text: string): Suggestions {
  const query = parseSetNumber(text)
  const hits: Suggestion[] = []
  if (query) {
    for (const printing of findBySetNumber(data.bySetNumber, data.sets, query.set, query.num)) {
      const entry = entryFor(data, printing)
      if (entry) hits.push({ type: 'lookup', key: `id|${printing.id}`, entry, printing })
    }
  }
  const names: Suggestion[] = searchNames(data.names, text).map((entry) => ({
    type: 'name',
    key: entry.key,
    entry,
  }))
  return { items: [...hits, ...names], noLookupMatch: !!query && !hits.length && !names.length }
}

const sortedCache = new WeakMap<NameEntry, Printing[]>()

export function sortedPrintings(entry: NameEntry): Printing[] {
  let sorted = sortedCache.get(entry)
  if (!sorted) {
    sorted = [...entry.printings].sort(comparePrintings)
    sortedCache.set(entry, sorted)
  }
  return sorted
}

/** The printing the grid would highlight first for a suggestion. */
export function firstPrinting(
  data: CardData,
  suggestion: Suggestion,
  preferred: string | null,
): Printing {
  if (suggestion.type === 'lookup') return suggestion.printing
  const sorted = sortedPrintings(suggestion.entry)
  return sorted[initialHighlight(sorted, data.sets, { preferred })]
}

/**
 * The grid filter. Every term must match the set code, parent set code, set
 * name or collector number; for tokens, also power/toughness or a color.
 */
export function filterPrintings(printings: Printing[], filter: string, sets: SetMap): Printing[] {
  const terms = filter.toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return printings
  return printings.filter((p) => {
    const parent = parentCode(p.set, sets)
    const setName = ` ${normalize(sets.get(p.set)?.name ?? '')}`
    const num = p.num.toLowerCase()
    return terms.every((term) => {
      const word = normalize(term)
      if (p.set.startsWith(term) || parent?.startsWith(term) || num.startsWith(term)) return true
      // "1/1" is power/toughness, not two words of a set name.
      if (!term.includes('/') && word && setName.includes(` ${word}`)) return true
      return !!p.faces?.some(
        (face) =>
          powerToughness(face) === term ||
          colorNames(face.colors).toLowerCase().split('/').some((c) => c.startsWith(term)),
      )
    })
  })
}
