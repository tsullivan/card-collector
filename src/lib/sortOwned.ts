/** The orders Trade can list a deck's cards in. */
import { game } from '../games/current.ts'
import type { Typed } from '../games/game.ts'
import { readPref } from './prefs.ts'
import type { OwnedCard } from './owned.ts'

export type SortId = 'name' | 'name-desc' | 'added' | 'added-old' | 'released' | 'released-old' | 'price' | 'price-low' | 'type'

const ALL_SORTS: { id: SortId; label: string }[] = [
  { id: 'name', label: 'Name (A to Z)' },
  { id: 'name-desc', label: 'Name (Z to A)' },
  { id: 'added', label: 'Date added (newest)' },
  { id: 'added-old', label: 'Date added (oldest)' },
  { id: 'released', label: 'Released date (newest)' },
  { id: 'released-old', label: 'Released date (oldest)' },
  { id: 'price', label: 'Price (high to low)' },
  { id: 'price-low', label: 'Price (low to high)' },
  { id: 'type', label: game.typeSortLabel ?? 'Card type' },
]

export const SORTS = ALL_SORTS.filter((s) => !game.noPrices || !s.id.startsWith('price'))

/** The order used last, or by name. */
export function savedSort(): SortId {
  const saved = readPref('sort')
  return SORTS.some((s) => s.id === saved) ? (saved as SortId) : 'name'
}

/** The group a card is under when sorted by type. */
export function typeGroupOf(card: Typed): string {
  return game.typeGroup?.(card) || card.kind || 'Other'
}

/** Where a group comes: the game's order, then any other group by name, then "Other". */
export function typeRank(label: string): number {
  const at = game.typeGroups?.indexOf(label) ?? -1
  if (at >= 0) return at
  return label === 'Other' ? Number.MAX_SAFE_INTEGER : (game.typeGroups?.length ?? 0)
}

const priceOf = (card: OwnedCard): number | null => {
  const n = card.priceUsd === '' ? NaN : Number(card.priceUsd)
  return Number.isFinite(n) ? n : null
}

/** A missing value always goes last, whichever way the rest run. */
function byValue<T extends string | number>(
  value: (card: OwnedCard) => T | null,
  descending: boolean,
  diff: (a: T, b: T) => number = (a, b) => (a < b ? -1 : a > b ? 1 : 0),
) {
  return (a: OwnedCard, b: OwnedCard): number => {
    const x = value(a)
    const y = value(b)
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
    return descending ? diff(y, x) : diff(x, y)
  }
}

/** When the printing came out, or null for a row the card data lacks. */
const releasedOf = (card: OwnedCard): string | null => card.printing?.released || null

/**
 * The cards in an order. Ties keep the order given, which is by name, so a sort never has to
 * say how to break them.
 */
export function sortOwned(cards: OwnedCard[], sort: SortId): OwnedCard[] {
  if (sort === 'name') return cards
  if (sort === 'name-desc') return [...cards].reverse()
  let compare: (a: OwnedCard, b: OwnedCard) => number
  if (sort === 'added') compare = byValue((c) => c.firstAdded, true)
  else if (sort === 'added-old') compare = byValue((c) => c.firstAdded, false)
  else if (sort === 'released') compare = byValue(releasedOf, true)
  else if (sort === 'released-old') compare = byValue(releasedOf, false)
  else if (sort === 'price') compare = byValue(priceOf, true)
  else if (sort === 'price-low') compare = byValue(priceOf, false)
  else {
    const rank = new Map<string, number>()
    const of = (c: OwnedCard) => {
      const label = typeGroupOf(c)
      if (!rank.has(label)) rank.set(label, typeRank(label))
      return rank.get(label)!
    }
    compare = (a, b) => of(a) - of(b) || typeGroupOf(a).localeCompare(typeGroupOf(b))
  }
  // Array.prototype.sort is stable.
  return [...cards].sort(compare)
}
