/** Display and default rules for one printing. */
import { compareNumbers } from './data/lookup.ts'
import { matchesPreferred } from './data/sets.ts'
import type { SetMap } from './data/sets.ts'
import type { Finish, ImagePair, Printing } from './data/types.ts'

export const CONDITIONS = ['NM', 'LP', 'MP', 'HP', 'DMG'] as const
export type Condition = (typeof CONDITIONS)[number]

export const LANGUAGES = ['en', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'ko', 'ru', 'zhs', 'zht', 'ph']

export const FINISH_LABELS: Record<Finish, string> = {
  nonfoil: 'Nonfoil',
  foil: 'Foil',
  etched: 'Etched',
}
const FINISH_ORDER: Finish[] = ['nonfoil', 'foil', 'etched']

export function imagesFor(printing: Printing): ImagePair[] {
  return printing.images
}

/** The price snapshot for a finish, or '' when there isn't one. */
export function priceFor(printing: Printing, finish: Finish): string {
  return printing.prices[finish] ?? ''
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
  return printing.badges ?? []
}

/** The sheet's Details column: each face's numbers and colors, such as token power/toughness. */
export function detailsText(printing: Printing): string {
  return (printing.faces ?? [])
    .map((face) => [face.stats, face.colors].filter(Boolean).join(' '))
    .join(' // ')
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
