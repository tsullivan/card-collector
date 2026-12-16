/** A deck's size and value. What else it holds depends on the game: see `game.deckInfo`. */
import { priceFor } from './cards.ts'
import type { OwnedCard } from './owned.ts'

export interface DeckStats {
  cards: number
  /** USD, for the cards with a price. */
  value: number
  /** Cards left out of `value`. */
  unpriced: number
}

/** Today's price for the row's finish, or else the one the sheet recorded. */
function priceOf(card: OwnedCard): number | null {
  const text = (card.printing && priceFor(card.printing, card.finish)) || card.priceUsd
  const price = Number(text)
  return text && Number.isFinite(price) ? price : null
}

export function deckStats(owned: OwnedCard[]): DeckStats {
  const stats: DeckStats = { cards: 0, value: 0, unpriced: 0 }
  let cents = 0
  for (const card of owned) {
    const n = card.quantity
    stats.cards += n
    const price = priceOf(card)
    if (price === null) stats.unpriced += n
    else cents += Math.round(price * 100) * n
  }
  stats.value = cents / 100
  return stats
}
