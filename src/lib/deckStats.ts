/** What a deck holds, in total: its value, card types and colors. */
import { priceFor } from './cards.ts'
import type { OwnedCard } from './owned.ts'

export interface Tally {
  label: string
  cards: number
}

export interface LandType extends Tally {
  /** The lands of this type, by name. */
  names: Tally[]
}

export interface DeckStats {
  cards: number
  /** USD, for the cards with a price. */
  value: number
  /** Cards left out of `value`. */
  unpriced: number
  /** These six add up to `cards`. */
  lands: number
  creatures: number
  /** Artifacts that are neither lands nor creatures. */
  artifacts: number
  otherSpells: number
  tokens: number
  /** Rows the card data lacks, so their types aren't known. */
  unknown: number
  /** By type line, most cards first. */
  landTypes: LandType[]
  /** Nonland cards by color or color combination: one color first, then more, then none. */
  colors: Tally[]
}

const WUBRG = ['W', 'U', 'B', 'R', 'G']
const COLOR_NAMES: Record<string, string> = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' }
const colorNames = (colors: string[]) =>
  colors.length ? colors.map((c) => COLOR_NAMES[c] ?? c).join('/') : 'Colorless'

/** Today's price for the row's finish, or else the one the sheet recorded. */
function priceOf(card: OwnedCard): number | null {
  const text = (card.printing && priceFor(card.printing, card.finish)) || card.priceUsd
  const price = Number(text)
  return text && Number.isFinite(price) ? price : null
}

/** Sorts one-color before two-color and so on, in WUBRG order, with colorless last. */
function colorOrder(colors: string[]): string {
  return `${colors.length || 9}${colors.map((c) => WUBRG.indexOf(c)).join('')}`
}

const byCount = (a: Tally, b: Tally) => b.cards - a.cards || a.label.localeCompare(b.label)

export function deckStats(owned: OwnedCard[]): DeckStats {
  const stats: DeckStats = {
    cards: 0, value: 0, unpriced: 0,
    lands: 0, creatures: 0, artifacts: 0, otherSpells: 0, tokens: 0, unknown: 0,
    landTypes: [], colors: [],
  }
  let cents = 0
  const landTypes = new Map<string, Map<string, number>>()
  const colorGroups = new Map<string, Tally>()

  for (const card of owned) {
    const n = card.quantity
    stats.cards += n
    const price = priceOf(card)
    if (price === null) stats.unpriced += n
    else cents += Math.round(price * 100) * n

    if (card.kind.toLowerCase() === 'token' || card.printing?.kind === 'token') {
      stats.tokens += n
      continue
    }
    if (!card.printing) {
      stats.unknown += n
      continue
    }
    // The front face decides, as when the card is in a library or hand.
    const typeLine = card.printing.type.split(' // ')[0]!
    const types = typeLine.split(' — ')[0]!.split(' ')
    if (types.includes('Land')) {
      stats.lands += n
      const names = landTypes.get(typeLine) ?? new Map<string, number>()
      names.set(card.name, (names.get(card.name) ?? 0) + n)
      landTypes.set(typeLine, names)
      continue
    }
    if (types.includes('Creature')) stats.creatures += n
    else if (types.includes('Artifact')) stats.artifacts += n
    else stats.otherSpells += n

    const colors = [...(card.printing.colors ?? [])].sort((a, b) => WUBRG.indexOf(a) - WUBRG.indexOf(b))
    const order = colorOrder(colors)
    const group = colorGroups.get(order) ?? { label: colorNames(colors), cards: 0 }
    group.cards += n
    colorGroups.set(order, group)
  }

  stats.value = cents / 100
  stats.landTypes = [...landTypes]
    .map(([label, names]) => {
      const list = [...names].map(([name, cards]) => ({ label: name, cards })).sort(byCount)
      return { label, cards: list.reduce((sum, l) => sum + l.cards, 0), names: list }
    })
    .sort(byCount)
  stats.colors = [...colorGroups].sort(([a], [b]) => a.localeCompare(b)).map(([, tally]) => tally)
  return stats
}
