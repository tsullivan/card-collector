/**
 * Everything that differs between card games, as the app sees it. Shared code reads the page's
 * game from `current.ts`, and knows nothing else about any game.
 */
import type { Condition } from '../lib/cards.ts'
import type { Finish, Kind, Printing } from '../lib/data/types.ts'
import type { SetMap } from '../lib/data/sets.ts'
import type { OwnedCard } from '../lib/owned.ts'
import type { SetNumberQuery } from '../lib/parseQuery.ts'
import type { GameMeta } from './types.ts'

/** What a game calls its things, in the middle of a sentence. Each is used after "a", so none starts with a vowel. */
export interface GameWords {
  card: string
  cards: string
  /** One version of a card, which is what Search lists. The same as `card` where there are no versions. */
  printing: string
  printings: string
  /** The loaded index, such as "card data". */
  data: string
  /** What cards are grouped in, as Magic's are by set. */
  set: string
  /** A tab in the sheet that cards go to. */
  deck: string
  decks: string
  /** The link from a card to itself in Search. */
  searchLink: string
}

export interface GameText {
  words: GameWords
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
    /** Left out where nothing is found by number. */
    setNumber?: string
    deckFilter: string
  }
}

/** What the type groups are made from: a deck row, or just a printing. */
export interface Typed {
  kind: string
  printing: Printing | null
  /** The set's code. */
  set?: string
  /** The set's name, from the sheet's row or the card data. A comic's is its series and year. */
  setName?: string
}

/** A score out of a few, drawn as dots: `value` of them filled. `label` says it in words. */
export interface Rating {
  value: number
  of: number
  label: string
}

/** A picture's colors: its drawing in `ink`, on `grounds`: one color, or two as a checkerboard. */
export interface PictureColors {
  ink: string
  grounds: string[]
}

export interface Tally {
  label: string
  cards: number
  /** For a bar: its `bands`, in place of the usual color. */
  colors?: string[]
}

/** A part of a deck's info, which the dialog just lays out. */
export type InfoSection = { title: string } & (
  | { type: 'counts'; rows: Tally[]; note?: string }
  /** Counts, each with what makes it up, such as land types and their lands. */
  | { type: 'groups'; groups: (Tally & { names: Tally[] })[]; empty: string }
  /** Counts with a bar each, such as colors. */
  | { type: 'bars'; rows: Tally[]; empty: string }
)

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
  /** A collector number as it's compared, so that "7" finds a printed "007" where a game pads them. */
  numberKey(num: string): string
  /**
   * The game's whole index is too big for the page, so a helper at `/<id>-api` sends the series the
   * page needs, as search and the deck's rows ask. What's in the loaded index is only a start.
   */
  remote?: boolean
  /**
   * More facts about a printing than the index holds, such as a comic's credits, read from the
   * helper when one is added or shown. `columns` are the headings, in the order they are saved.
   */
  details?: {
    columns: readonly string[]
    /** Each column's text for a card by its ID, empty when there is nothing. Rejects if the helper can't say. */
    load(cardId: string): Promise<Record<string, string>>
  }
  /** Set codes mean nothing to read, as with a comic's series, so only names and numbers are shown. */
  noSetCodes?: boolean
  /** The game has no prices: none are shown or sorted by, and a deck has no value. */
  noPrices?: boolean
  /** The data doesn't say when anything came out, so no dates are shown or sorted by. */
  noReleaseDates?: boolean
  /** Copies differ only in condition: no finish or language is shown or asked for. */
  conditionOnly?: boolean
  /** Everything is in just one set, so there's no set to prefer after adding from it. */
  oneSetEach?: boolean
  /** The pictures aren't ours to publish, so the Pages site goes without them. */
  localPictures?: boolean
  /** Said in place of a picture, if not that it's unavailable. */
  noPictureText?: string
  /** Pictures are black icons, so they go in a square white box rather than a card's shape. */
  squarePictures?: boolean
  /** Colors for pictures that are one-color drawings, as a die's icons are. Null leaves one as it comes. */
  pictureColors?(printing: Printing): PictureColors | null
  /** Shown as dots under a picture. Null for a printing with none. */
  rating?(printing: Printing): Rating | null
  /** Every `ink` that `pictureColors` gives, as each needs a filter on the page. */
  inks?: readonly string[]
  /** Shown as a colored band wherever a printing has them in its `colors`, such as a die's elements. */
  bands?: Readonly<Record<string, { label: string; color: string }>>
  /** A set and collector number typed in the search box, or null for anything else. */
  parseSetNumber(text: string): SetNumberQuery | null
  /** Another set that a number lookup in this one also searches, such as its token set. */
  companionSet(code: string, sets: SetMap): string | undefined
  /** Takes out of a search the words that say nothing, such as "Vol. 1" and "No.". */
  tidySearch?: (text: string) => string
  /**
   * The printings with a barcode, when the search is one, and whether it picks out issues rather than
   * every issue sharing a UPC. Null when the search is no barcode. Comics only.
   */
  findBarcode?(text: string, printings: Iterable<Printing>): { found: Printing[]; exact: boolean } | null
  /** A date ending the search, such as "october 2025", split from the name before it. Comics only. */
  splitDate?(text: string): { name: string; date: string } | null
  /**
   * Whether a printing's date fits one word of the grid filter, such as "oct" or "2025", or null
   * when the word is no date. A date word means only that: it doesn't match names or numbers.
   */
  matchesDate?(printing: Printing, word: string): boolean | null
  /** More words the grid and Trade filters find a printing by, such as a comic's cover artist. */
  filterText?(printing: Printing): string
  /** What a deck holds, after its value. Given every row in the deck. */
  deckInfo(cards: OwnedCard[]): InfoSection[]
  /** What the type sort is called, if not "Card type". */
  typeSortLabel?: string
  /** The group a row is under. Without it, a row is grouped by its kind. */
  typeGroup?(card: Typed): string
  /** The order of two groups. By name if left out. "Other" is always last. */
  compareTypeGroups?(a: string, b: string): number
  /** A second way to group, offered after the type sort, such as by a Pokémon's energy type. */
  kindSort?: {
    label: string
    group(card: Typed): string
    /** The order of two groups. "Other" is always last. */
    compareGroups(a: string, b: string): number
  }
  /** The order within a group, such as a species' dice by class and size. Ties go by name, as all do if left out. */
  compareInTypeGroup?(a: Printing, b: Printing): number
  /** A smaller heading within a group, such as a die's class, or '' for none. `compareInTypeGroup` keeps each together. */
  typeSubgroup?(printing: Printing): string
  text: GameText
}

/** One row of a sample deck, looked up by name in the card data. */
export interface Sample {
  name: string
  qty: number
  finish?: Finish
  condition?: Condition
  language?: string
  /** The main kind if left out. */
  kind?: Kind
}

/** What a game's `fake.ts` gives the pretend Google, which only `npm run dev:fake` uses. */
export interface FakeData {
  sheetName: string
  longSheetName: string
  /** The sheet the pretend file picker picks. */
  friendSheetName: string
  /** Deck tabs: the usual ones, with long names, and many of them. */
  decks: { usual: string[]; long: string[]; many: string[] }
  /** A note on a tab's first cell, by tab name. */
  notes: Record<string, string>
  /** Cards by tab name, for the tabs that exist. */
  samples: Record<string, Sample[]>
}
