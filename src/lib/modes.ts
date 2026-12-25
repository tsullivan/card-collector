/** The workspace's modes. */
import { readPref } from './prefs.ts'
import { words } from './words.ts'

export type Mode = 'search' | 'trade'

const { cards, deck, printings } = words()

export const MODES: { mode: Mode; label: string; description: string }[] = [
  { mode: 'search', label: 'Search', description: `Find ${printings} and add them to a ${deck}.` },
  { mode: 'trade', label: 'Trade', description: `See a ${deck}’s ${cards} and move them to another ${deck}.` },
]

/** The mode used last, or Search. */
export function savedMode(): Mode {
  const saved = readPref('mode')
  // `view` is what Trade was saved as before it was renamed.
  return saved === 'trade' || saved === 'view' ? 'trade' : 'search'
}
