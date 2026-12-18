/** The orders Trade can list a deck's cards in. */
import { game } from '../games/current.ts'
import { readPref } from './prefs.ts'
import type { OwnedCard } from './owned.ts'

export type SortId = 'name' | 'name-desc' | 'added' | 'added-old' | 'price' | 'price-low' | 'type'

export const SORTS: { id: SortId; label: string }[] = [
  { id: 'name', label: 'Name (A to Z)' },
  { id: 'name-desc', label: 'Name (Z to A)' },
  { id: 'added', label: 'Date added (newest)' },
  { id: 'added-old', label: 'Date added (oldest)' },
  { id: 'price', label: 'Price (high to low)' },
  { id: 'price-low', label: 'Price (low to high)' },
  { id: 'type', label: 'Card type' },
]

/** The order used last, or by name. */
export function savedSort(): SortId {
  const saved = readPref('sort')
  return SORTS.some((s) => s.id === saved) ? (saved as SortId) : 'name'
}

/** The group a card is under when sorted by type. */
export function typeGroupOf(card: OwnedCard): string {
  return game.typeGroup?.(card) || card.kind || 'Other'
}

/** Where a group comes: the game's order, then any other group by name, then "Other". */
function groupRank(label: string): number {
  const at = game.typeGroups?.indexOf(label) ?? -1
  if (at >= 0) return at
  return label === 'Other' ? Number.MAX_SAFE_INTEGER : (game.typeGroups?.length ?? 0)
}

const priceOf = (card: OwnedCard): number | null => {
  const n = card.priceUsd === '' ? NaN : Number(card.priceUsd)
  return Number.isFinite(n) ? n : null
}

/** A missing value always goes last, whichever way the rest run. */
function byValue(value: (card: OwnedCard) => number | null, descending: boolean) {
  return (a: OwnedCard, b: OwnedCard): number => {
    const x = value(a)
    const y = value(b)
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
    return descending ? y - x : x - y
  }
}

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
  else if (sort === 'price') compare = byValue(priceOf, true)
  else if (sort === 'price-low') compare = byValue(priceOf, false)
  else {
    const rank = new Map<string, number>()
    const of = (c: OwnedCard) => {
      const label = typeGroupOf(c)
      if (!rank.has(label)) rank.set(label, groupRank(label))
      return rank.get(label)!
    }
    compare = (a, b) => of(a) - of(b) || typeGroupOf(a).localeCompare(typeGroupOf(b))
  }
  // Array.prototype.sort is stable.
  return [...cards].sort(compare)
}
