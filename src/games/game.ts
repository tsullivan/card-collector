/**
 * Everything that differs between card games, as the app sees it. Shared code reads it from
 * `@game`, which Vite points at `src/games/<GAME>`, and knows nothing else about any game.
 */
import type { Finish } from '../lib/data/types.ts'
import type { SetMap } from '../lib/data/sets.ts'
import type { SetNumberQuery } from '../lib/parseQuery.ts'
import type { GameMeta } from './types.ts'

export interface GameText {
  /** The search box's accessible name and placeholder. */
  searchLabel: string
  searchPlaceholder: string
  /** The entry panel before anything is picked. */
  emptyEntry: string
  /** Placeholders for filtering one name's printings, a whole set, and a deck. */
  printingFilter: string
  setFilter: string
  deckFilter: string
  /** Heads the sheet's Details, for a printing the card data no longer has. */
  detailsLabel: string
  rankLabel: string
  /** For the keyboard help and placeholders. */
  examples: {
    set: string
    nameInSet: string
    setNumber: string
    deckFilter: string
  }
}

export interface Game extends GameMeta {
  logo: { url: string; width: number; height: number }
  /** A shape shown faintly behind the page. */
  watermarkUrl: string
  /** Follows the data's credit in the footer. */
  disclaimer: string
  defaultSheetName: string
  /** The plain one first: it goes without saying on a deck's row. Option/Alt+F cycles in this order. */
  finishes: readonly { id: Finish; label: string }[]
  languages: readonly { code: string; name: string }[]
  /** A set and collector number typed in the search box, or null for anything else. */
  parseSetNumber(text: string): SetNumberQuery | null
  /** Another set that a number lookup in this one also searches, such as its token set. */
  companionSet(code: string, sets: SetMap): string | undefined
  text: GameText
}
