/** Display and default rules for one printing. */
import { game } from '../games/current.ts'
import { compareNumbers } from './data/lookup.ts'
import { matchesPreferred } from './data/sets.ts'
import type { SetMap } from './data/sets.ts'
import type { Finish, ImagePair, Printing } from './data/types.ts'

export const CONDITIONS = ['NM', 'LP', 'MP', 'HP', 'DMG'] as const
export type Condition = (typeof CONDITIONS)[number]

export const LANGUAGES = game.languages.map((l) => l.code)

export function finishLabel(finish: Finish): string {
  return game.finishes.find((f) => f.id === finish)?.label ?? finish
}

export function imagesFor(printing: Printing): ImagePair[] {
  return printing.images
}

/** The price snapshot for a finish, or '' when there isn't one. */
export function priceFor(printing: Printing, finish: Finish): string {
  return printing.prices[finish] ?? ''
}

/** The printing's finishes in cycling order. */
export function finishesOf(printing: Printing): Finish[] {
  return game.finishes.map((f) => f.id).filter((f) => printing.finishes.includes(f))
}

export function defaultFinish(printing: Printing): Finish {
  return finishesOf(printing)[0] ?? game.finishes[0]!.id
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
  return printing.badges ?? []
}

/** Each face's numbers and colors, such as token power/toughness. */
export function facesText(printing: Printing): string {
  return (printing.faces ?? [])
    .map((face) => [face.stats, face.colors].filter(Boolean).join(' '))
    .join(' // ')
}

/** The sheet's Details column. */
export function detailsText(printing: Printing): string {
  return printing.details ?? facesText(printing)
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
      const regular = matches.filter((p) => p.regular)
      const pool = regular.length ? regular : matches
      const best = pool.reduce((a, b) => (compareNumbers(b.num, a.num) < 0 ? b : a))
      return sorted.indexOf(best)
    }
  }
  return Math.max(0, sorted.findIndex((p) => p.regular))
}
