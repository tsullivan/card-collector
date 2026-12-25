/** Deck names. Each deck is a sheet tab. */
import { words } from './words.ts'
export const DEFAULT_DECK = 'Collection'
export const MAX_DECK_NAME = 100
/** The app's own tab, which can't be a deck. */
const RESERVED = 'log'

/** Why a new deck name can't be used, or null if it can. */
export function validateDeckName(name: string, existing: string[]): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'Enter a name.'
  if (trimmed.length > MAX_DECK_NAME) return `Use at most ${MAX_DECK_NAME} characters.`
  // Matching control characters is the point: they can't go in a tab name.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return 'Remove the special characters.'
  if (trimmed.toLowerCase() === RESERVED) return '“Log” is used by the sheet itself.'
  const same = existing.find((d) => d.toLowerCase() === trimmed.toLowerCase())
  if (same) return `There’s already a ${words().deck} called “${same}”.`
  return null
}

/** Tab names that differ only in case are the same tab. */
export function sameDeck(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

/** Collection first, then A→Z, keeping the first spelling of names that differ only in case. */
export function mergeDecks(...lists: readonly (readonly string[])[]): string[] {
  const byLower = new Map<string, string>([[DEFAULT_DECK.toLowerCase(), DEFAULT_DECK]])
  for (const list of lists) {
    for (const name of list) {
      const lower = name.toLowerCase()
      if (lower !== RESERVED && name.trim() && !byLower.has(lower)) byLower.set(lower, name)
    }
  }
  const rest = [...byLower.values()]
    .filter((d) => d !== DEFAULT_DECK)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  return [DEFAULT_DECK, ...rest]
}

/** " to Burn", or nothing for Collection, for messages. */
export function deckSuffix(deck: string, word: 'to' | 'from' | 'in'): string {
  return deck === DEFAULT_DECK ? '' : ` ${word} ${deck}`
}
