/**
 * Month and year in the search box, as in "fantastic four october 2025": by the cover date, which
 * is how a comic is described ("No 2, October 2025"). Also the grid's filter, which takes the same
 * words, "oct", "2025", "10/2025" or "2025-10".
 */
import type { Printing } from '../../lib/data/types.ts'

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

interface When {
  year?: string
  /** "01" to "12". */
  month?: string
}

const pad = (n: string) => n.padStart(2, '0')

/**
 * A search written the way a comic is described, "X-Men 2099 Vol. 1, No. 33, June, 1996", as the
 * words to search for: the volume, "No." and commas are left out.
 */
export function tidySearch(text: string): string {
  return text
    .replace(/\b(?:vol\.?|volume)\s*\d+\b/gi, ' ')
    .replace(/\b(?:no\.|no(?=\s*-?\d)|number(?=\s*-?\d)|issue(?=\s*-?\d))\s*#?/gi, ' ')
    .replace(/,/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** What one word says about a date, or null if it isn't about one. */
export function parseDateWord(word: string): When | null {
  const w = word.toLowerCase().replace(/[,.]$/, '')
  if (/^(19[3-9]\d|20\d\d|2100)$/.test(w)) return { year: w }
  // "sept" and "sep" and "september", but not "ma", which could be many things.
  if (/^[a-z]{3,9}$/.test(w)) {
    const at = MONTHS.findIndex((m) => m.startsWith(w))
    if (at >= 0) return { month: pad(String(at + 1)) }
  }
  const slash = /^(\d{1,2})\/((?:19[3-9]\d|20\d\d|2100))$/.exec(w)
  if (slash && Number(slash[1]) >= 1 && Number(slash[1]) <= 12) return { month: pad(slash[1]!), year: slash[2]! }
  const dash = /^((?:19[3-9]\d|20\d\d|2100))-(\d{1,2})$/.exec(w)
  if (dash && Number(dash[2]) >= 1 && Number(dash[2]) <= 12) return { month: pad(dash[2]!), year: dash[1]! }
  return null
}

/**
 * The name and the date that end it, such as "fantastic four 2" and "october 2025". Only a month,
 * a year, or a month then a year at the end counts, and something must be left for the name.
 */
export function splitDate(text: string): { name: string; date: string } | null {
  const words = text.trim().split(/\s+/)
  let at = words.length
  const seen = { month: false, year: false }
  while (at > 1) {
    const when = parseDateWord(words[at - 1]!)
    if (!when || (when.month && seen.month) || (when.year && seen.year)) break
    if (when.month) seen.month = true
    if (when.year) seen.year = true
    at--
  }
  return at < words.length ? { name: words.slice(0, at).join(' '), date: words.slice(at).join(' ') } : null
}

/** Whether the comic's cover date fits one word of a date, or null if the word is no date. */
export function matchesDate(p: Printing, word: string): boolean | null {
  const when = parseDateWord(word)
  if (!when) return null
  if (!p.published) return false
  const [year = '', month = ''] = p.published.split('-')
  return (!when.year || when.year === year) && (!when.month || when.month === month)
}
