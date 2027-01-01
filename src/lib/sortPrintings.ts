/** The orders Search can list printings in: one card's, or a whole set's. */
import { game } from '../games/current.ts'
import { defaultFinish, priceFor } from './cards.ts'
import { compareNames } from './data/lookup.ts'
import type { SetMap } from './data/sets.ts'
import type { Printing } from './data/types.ts'
import { readPref } from './prefs.ts'
import { canSortBy, compareGroups, compareInGroup, compareKindGroups, kindGroupOf, typeGroupOf } from './sortOwned.ts'
import type { Typed } from '../games/game.ts'

export type PrintingSortId = 'best' | 'name' | 'name-desc' | 'released' | 'released-old' | 'price' | 'price-low' | 'type' | 'kind'

const ALL_SORTS: { id: PrintingSortId; label: string }[] = [
  { id: 'best', label: 'Best match' },
  { id: 'name', label: 'Name (A to Z)' },
  { id: 'name-desc', label: 'Name (Z to A)' },
  { id: 'released', label: 'Released date (newest)' },
  { id: 'released-old', label: 'Released date (oldest)' },
  { id: 'price', label: 'Price (high to low)' },
  { id: 'price-low', label: 'Price (low to high)' },
  { id: 'type', label: game.typeSortLabel ?? 'Card type' },
  { id: 'kind', label: game.kindSort?.label ?? '' },
]

export const PRINTING_SORTS = ALL_SORTS.filter((s) => canSortBy(s.id))

/** The order used last, or the usual one. */
export function savedPrintingSort(): PrintingSortId {
  const saved = readPref('printingSort')
  return PRINTING_SORTS.some((s) => s.id === saved) ? (saved as PrintingSortId) : 'best'
}

const typed = (p: Printing, sets: SetMap): Typed => ({ kind: p.kind, printing: p, set: p.set, setName: sets.get(p.set)?.name })

export const printingTypeGroup = (p: Printing, sets: SetMap): string => typeGroupOf(typed(p, sets))
export const printingKindGroup = (p: Printing, sets: SetMap): string => kindGroupOf(typed(p, sets))

const priceOf = (p: Printing): number | null => {
  const n = Number(priceFor(p, defaultFinish(p)))
  return priceFor(p, defaultFinish(p)) === '' || !Number.isFinite(n) ? null : n
}

/** A missing value goes last whichever way the rest run. */
function byValue<T extends string | number>(value: (p: Printing) => T | null, descending: boolean, diff: (a: T, b: T) => number) {
  return (a: Printing, b: Printing): number => {
    const x = value(a)
    const y = value(b)
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
    return descending ? diff(y, x) : diff(x, y)
  }
}

/**
 * The printings in an order. Ties keep the order given, except within a group in a game that orders
 * its own groups: a series' issues go by name.
 */
export function sortPrintings(printings: Printing[], sort: PrintingSortId, sets: SetMap): Printing[] {
  const text = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' })
  const num = (a: number, b: number) => a - b
  const released = (p: Printing) => p.released || null
  switch (sort) {
    case 'best':
      return printings
    case 'name':
      return [...printings].sort((a, b) => compareNames(a.name, b.name))
    case 'name-desc':
      return [...printings].sort((a, b) => compareNames(b.name, a.name))
    case 'released':
      return [...printings].sort(byValue(released, true, text))
    case 'released-old':
      return [...printings].sort(byValue(released, false, text))
    case 'price':
      return [...printings].sort(byValue(priceOf, true, num))
    case 'price-low':
      return [...printings].sort(byValue(priceOf, false, num))
    case 'kind':
      return [...printings].sort(
        (a, b) => compareKindGroups(printingKindGroup(a, sets), printingKindGroup(b, sets)) || compareNames(a.name, b.name),
      )
    case 'type':
      return [...printings].sort(
        (a, b) =>
          compareGroups(printingTypeGroup(a, sets), printingTypeGroup(b, sets)) ||
          compareInGroup(a, b) ||
          (game.compareTypeGroups ? compareNames(a.name, b.name) : 0),
      )
  }
}
