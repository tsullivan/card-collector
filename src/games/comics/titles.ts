/** The order of series headings, such as "Saga (2012)", the same as the printed checklist's. */
import { compareNames } from '../../lib/data/lookup.ts'

/** Without the year, a leading "The" or punctuation. */
const titleKey = (label: string): string =>
  label
    .toLowerCase()
    .replace(/ \(\d{4}\)$/, '')
    .replace(/^the /, '')
    .replace(/[^a-z0-9 ]/g, '')

/** By title, then year. The last comparison keeps apart two that differ only in what is left out. */
export function compareTitles(a: string, b: string): number {
  const year = (label: string) => /\((\d{4})\)$/.exec(label)?.[1] ?? ''
  return compareNames(titleKey(a), titleKey(b)) || year(a).localeCompare(year(b)) || a.localeCompare(b)
}
