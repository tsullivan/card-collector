/** Display and default rules for one printing. */
import { compareNumbers } from './data/lookup.ts'
import { matchesPreferred, parentCode } from './data/sets.ts'
import type { SetMap } from './data/sets.ts'
import type { Finish, ImagePair, Printing, TokenFace } from './data/types.ts'

export const CONDITIONS = ['NM', 'LP', 'MP', 'HP', 'DMG'] as const
export type Condition = (typeof CONDITIONS)[number]

export const LANGUAGES = ['en', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'ko', 'ru', 'zhs', 'zht', 'ph']

export const FINISH_LABELS: Record<Finish, string> = {
  nonfoil: 'Nonfoil',
  foil: 'Foil',
  etched: 'Etched',
}
const FINISH_ORDER: Finish[] = ['nonfoil', 'foil', 'etched']
const PRICE_KEYS = { nonfoil: 'usd', foil: 'usd_foil', etched: 'usd_etched' } as const

export function imagesFor(printing: Printing): ImagePair[] {
  return printing.images
}

/** The price snapshot for a finish, or '' when there isn't one. */
export function priceFor(printing: Printing, finish: Finish): string {
  return printing.prices[PRICE_KEYS[finish]] ?? ''
}

/** The printing's finishes in cycling order. */
export function finishesOf(printing: Printing): Finish[] {
  return FINISH_ORDER.filter((f) => printing.finishes.includes(f))
}

export function defaultFinish(printing: Printing): Finish {
  return finishesOf(printing)[0] ?? 'nonfoil'
}

export function nextFinish(printing: Printing, current: Finish): Finish {
  const finishes = finishesOf(printing)
  return finishes[(finishes.indexOf(current) + 1) % finishes.length] ?? current
}

/** A non-English data language wins over the saved preference. */
export function defaultLanguage(printing: Printing, preference: string): string {
  return printing.lang !== 'en' ? printing.lang : preference
}

export function languageChoices(printing: Printing): string[] {
  return LANGUAGES.includes(printing.lang) ? LANGUAGES : [...LANGUAGES, printing.lang]
}

export function variantBadges(printing: Printing): string[] {
  const badges: string[] = []
  const finishes = finishesOf(printing)
  if (finishes.length === 1 && finishes[0] === 'foil') badges.push('Foil only')
  if (finishes.includes('etched') || printing.effects?.includes('etched')) badges.push('Etched')
  if (printing.border === 'borderless') badges.push('Borderless')
  if (printing.effects?.includes('showcase')) badges.push('Showcase')
  if (printing.effects?.includes('extendedart')) badges.push('Extended art')
  if (printing.fullArt) badges.push('Full art')
  if (printing.promo) badges.push('Promo')
  return badges
}

const COLOR_NAMES: Record<string, string> = {
  W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green',
}

export function colorNames(colors: string[]): string {
  return colors.length ? colors.map((c) => COLOR_NAMES[c] ?? c).join('/') : 'Colorless'
}

export function powerToughness(face: TokenFace): string {
  return face.power !== undefined && face.toughness !== undefined
    ? `${face.power}/${face.toughness}`
    : ''
}

export interface TokenDetail {
  name: string
  typeLine: string
  pt: string
  colors: string
  text: string
}

export function tokenDetails(printing: Printing): TokenDetail[] {
  return (printing.faces ?? []).map((face) => ({
    name: face.name,
    typeLine: face.typeLine,
    pt: powerToughness(face),
    colors: colorNames(face.colors),
    text: face.text,
  }))
}

/** The sheet's Details column: token power/toughness and colors, per face. */
export function detailsText(printing: Printing): string {
  return tokenDetails(printing)
    .map((d) => [d.pt, d.colors].filter(Boolean).join(' '))
    .join(' // ')
}

const REGULAR_SET_TYPES = new Set(['core', 'expansion', 'masters', 'draft_innovation', 'commander'])
const SPECIAL_EFFECTS = ['showcase', 'extendedart', 'inverted', 'etched']

export function isRegular(printing: Printing, sets: SetMap): boolean {
  const code =
    printing.kind === 'token' ? (parentCode(printing.set, sets) ?? printing.set) : printing.set
  return (
    REGULAR_SET_TYPES.has(sets.get(code)?.type ?? '') &&
    printing.set !== 'plst' &&
    (printing.border === 'black' || printing.border === 'white') &&
    !printing.promo &&
    !printing.fullArt &&
    !printing.effects?.some((e) => SPECIAL_EFFECTS.includes(e))
  )
}

export interface HighlightOptions {
  /** The printing a set + number lookup found. */
  hitId?: string
  preferred?: string | null
}

/** Which printing the grid highlights first. `sorted` is in grid order. */
export function initialHighlight(
  sorted: Printing[],
  sets: SetMap,
  { hitId, preferred }: HighlightOptions = {},
): number {
  if (hitId) {
    const index = sorted.findIndex((p) => p.id === hitId)
    if (index >= 0) return index
  }
  if (preferred) {
    const matches = sorted.filter((p) => matchesPreferred(p, preferred, sets))
    if (matches.length) {
      const regular = matches.filter((p) => isRegular(p, sets))
      const pool = regular.length ? regular : matches
      const best = pool.reduce((a, b) => (compareNumbers(b.num, a.num) < 0 ? b : a))
      return sorted.indexOf(best)
    }
  }
  return Math.max(0, sorted.findIndex((p) => isRegular(p, sets)))
}
