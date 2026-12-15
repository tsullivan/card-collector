/** Shape of public/data/index.json. Shared by the build script and the app. */

/** Bump when the index shape changes: cached data is rebuilt and old indexes are rejected. */
export const SCHEMA_VERSION = 4
/**
 * Bump when eligibility rules change. The build script then skips the
 * "at least 90% of the previous counts" check once.
 */
export const FILTER_VERSION = 1

export type Finish = 'nonfoil' | 'foil' | 'etched'
export type Kind = 'card' | 'token'

export interface ImagePair {
  normal: string
  large: string
}

export interface Prices {
  usd?: string
  usd_foil?: string
  usd_etched?: string
}

export interface TokenFace {
  name: string
  typeLine: string
  power?: string
  toughness?: string
  /** W, U, B, R, G. Empty means colorless. */
  colors: string[]
  text: string
}

export interface Printing {
  id: string
  name: string
  kind: Kind
  set: string
  num: string
  released: string
  lang: string
  layout: string
  /** The type line, e.g. "Legendary Creature — Human Wizard". Faces are joined with " // ". */
  type: string
  /** An alternate name printed on this printing, e.g. Snap as "Kushala Daora's Fury". */
  flavorName?: string
  /** W, U, B, R, G: the front face's, for a double-faced card. Absent means colorless. */
  colors?: string[]
  finishes: Finish[]
  prices: Prices
  /** One entry for the whole card, or one per face. May be empty. */
  images: ImagePair[]
  url: string
  /** EDHREC popularity rank. Lower is more popular. */
  rank?: number
  border: string
  effects?: string[]
  fullArt?: true
  promo?: true
  /** Tokens only. */
  faces?: TokenFace[]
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
