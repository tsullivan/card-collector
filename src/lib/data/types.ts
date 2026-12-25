/**
 * Shape of public/data/<game>/index.json. Shared by the build script and the app. A game
 * works out everything special about its cards at build time, so these fields are the same
 * for every game.
 */

/** Bump when the index shape changes: cached data is rebuilt and old indexes are rejected. */
export const SCHEMA_VERSION = 5

/** A finish's id, one of the game's `finishes`. */
export type Finish = string
/** A kind's id, one of the game's `kinds`. */
export type Kind = string

export interface ImagePair {
  normal: string
  large: string
}

/** One face of a printing, described in words. */
export interface CardFace {
  name: string
  typeLine: string
  /** Numbers at a glance, such as power and toughness "1/1". The filters match it whole. */
  stats: string
  /** Such as "White/Blue" or "Colorless". The filters match the start of each part. */
  colors: string
  text: string
}

export interface Printing {
  id: string
  name: string
  kind: Kind
  set: string
  num: string
  released: string
  /** The cover date as YYYY-MM, or YYYY when the month isn't known. Comics only. */
  published?: string
  /** The digits on the cover's barcode. Comics only. */
  barcode?: string
  lang: string
  /** The type line, e.g. "Legendary Creature — Human Wizard". Faces are joined with " // ". */
  type: string
  /** An alternate name printed on this printing, e.g. Snap as "Kushala Daora's Fury". */
  flavorName?: string
  /** The game's color codes: the front face's, for a double-faced card. Absent means colorless. */
  colors?: string[]
  finishes: Finish[]
  /** USD by finish. A finish without a price is left out. */
  prices: Record<Finish, string>
  /** One entry for the whole card, or one per face. May be empty. */
  images: ImagePair[]
  url: string
  /** Popularity rank. Lower is more popular. */
  rank?: number
  /** Marks of a special version, such as "Borderless". */
  badges?: string[]
  /** An ordinary version, which the printing grid highlights first. */
  regular?: true
  /** What the sheet's Details column says, when it isn't made from `faces`. */
  details?: string
  /** Faces worth describing under the picture (in Magic, a token's). */
  faces?: CardFace[]
  /** More rows for the entry details, such as the border. */
  facts?: [string, string][]
  /** Every side of a die: its words, and its picture or an empty string. */
  sides?: [words: string, picture: string][]
}

export interface SetInfo {
  code: string
  name: string
  type: string
  parent?: string
  icon?: string
}

export interface IndexFile {
  schemaVersion: number
  builtAt: string
  sourceUpdatedAt: string
  sets: SetInfo[]
  printings: Printing[]
}

export interface StatusFile {
  checkedAt: string
}
