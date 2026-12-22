/**
 * The comics helper's search: which series a few typed words mean, and their issues, read from the
 * Grand Comics Database file on this Mac. The page can't hold all 2.6 million issues, so it asks
 * here for the series it needs. Each answer is a slice of the index, in the index's own shape.
 *
 * Node only. Must only use TypeScript syntax that Node can strip.
 */
import type { Printing, SetInfo } from '../../lib/data/types.ts'
import { barcodeDigits, barcodeTries } from './barcode.ts'
import { parseDateWord, splitDate, tidySearch } from './dates.ts'
import { ISSUE_SELECT, rawIssue } from './gcd.ts'
import type { Row } from './gcd.ts'
import { seriesCode, seriesInfo, transform } from './transform.ts'

/** The part of a SQLite database this reads, so a test can give it a small one. */
export interface Db {
  prepare(sql: string): { all(...params: (string | number)[]): unknown[] }
}

export interface Slice {
  sets: SetInfo[]
  printings: Printing[]
}

export interface SearchOptions {
  /** How many series one search brings. */
  maxSeries?: number
  /** Stops adding series to a search once this many issues are in. The first series always comes. */
  maxIssues?: number
}

interface Series {
  id: number
  name: string
  yearBegan: number | null
  issueCount: number
  /** The name in lowercase letters and digits, spaced. */
  norm: string
  words: string[]
}

/** Lowercase letters and digits, one space between words, with accents dropped. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/**
 * The words of a search that name a series: "fantastic four 2 october 2025" is "fantastic four". An
 * issue number, a month and a year say which issue, which the page works out.
 */
export function seriesWords(text: string): string[] {
  const tidy = tidySearch(text)
  const name = splitDate(tidy)?.name ?? tidy
  return normalize(name)
    .split(' ')
    .filter((word) => word && !/^\d+$/.test(word))
}

/**
 * The year a search ends with, and the issue number before it, as in "vampirella 8 2017". Null
 * without a year. The number is '' if there is none.
 */
export function yearAndNumber(text: string): { year: string; number: string } | null {
  const split = splitDate(tidySearch(text))
  const year = split?.date.split(' ').map((word) => parseDateWord(word)?.year).find(Boolean)
  if (!split || !year) return null
  const number = /\s#?(\d+)$/.exec(split.name)?.[1] ?? ''
  return { year, number }
}

export function createSearch(db: Db, options: SearchOptions = {}) {
  const maxSeries = options.maxSeries ?? 6
  const maxIssues = options.maxIssues ?? 4000
  let all: Series[] | null = null

  function series(): Series[] {
    all ??= (
      db
        .prepare(
          `select s.id, s.name, s.year_began, s.issue_count
             from gcd_series s join stddata_language l on l.id = s.language_id
            where s.deleted = 0 and l.code = 'en' and s.issue_count > 0`,
        )
        .all() as Row[]
    ).map((r) => {
      const name = String(r.name)
      const norm = normalize(name)
      return {
        id: Number(r.id),
        name,
        yearBegan: r.year_began === null ? null : Number(r.year_began),
        issueCount: Number(r.issue_count),
        norm,
        words: norm.split(' '),
      }
    })
    return all
  }

  /** Which of these series have an issue dated that year, with that number if one is given. */
  function datedIn(ids: number[], { year, number }: { year: string; number: string }): Set<number> {
    const found = new Set<number>()
    // In turns, as SQLite limits how many values one query takes.
    for (let i = 0; i < ids.length; i += 500) {
      const group = ids.slice(i, i + 500)
      const rows = db
        .prepare(
          `select distinct series_id from gcd_issue
            where deleted = 0 and series_id in (${group.map(() => '?').join(',')})
              and (substr(key_date, 1, 4) = ? or substr(on_sale_date, 1, 4) = ?)
              ${number ? "and (number = ? or number like ? || ' %')" : ''}`,
        )
        .all(...group, year, year, ...(number ? [number, number] : [])) as Row[]
      for (const row of rows) found.add(Number(row.series_id))
    }
    return found
  }

  /** The series with an issue of this barcode, the newest first. */
  function seriesOfBarcode(digits: string): number[] {
    for (const { start } of barcodeTries(digits)) {
      // The first half uses the barcode index (`+deleted` keeps SQLite from picking a worse one).
      // The second finds a code that isn't the first of several.
      const rows = db
        .prepare(
          `select s.id from gcd_series s join stddata_language l on l.id = s.language_id
            where s.deleted = 0 and l.code = 'en' and s.id in (
              select series_id from gcd_issue where +deleted = 0 and barcode >= ? and barcode < ?
              union
              select series_id from gcd_issue where +deleted = 0 and barcode like '%;%' and barcode like ?)
            order by s.year_began desc, s.id`,
        )
        // ':' is the character after '9'.
        .all(start, `${start}:`, `%; ${start}%`) as Row[]
      if (rows.length) return rows.map((r) => Number(r.id))
    }
    return []
  }

  /** Every issue and cover of these series. */
  function issuesOf(ids: number[]): Slice {
    if (!ids.length) return { sets: [], printings: [] }
    const rows = db
      .prepare(`${ISSUE_SELECT} where i.deleted = 0 and i.series_id in (${ids.map(() => '?').join(',')}) order by i.series_id, i.id`)
      .all(...ids) as Row[]
    const sets = new Map<string, SetInfo>()
    const printings = rows.map((row) => {
      const issue = rawIssue(row)
      sets.set(seriesCode(issue.seriesId), seriesInfo(issue))
      return transform(issue)
    })
    return { sets: [...sets.values()], printings }
  }

  return {
    /**
     * The series that every word of the text begins a word of, the best match and the biggest first.
     * With a year, those with such an issue that year come before all others. A barcode instead
     * brings the series that have it.
     */
    search(text: string): Slice {
      const barcode = barcodeDigits(text)
      if (barcode) return issuesOf(seriesOfBarcode(barcode).slice(0, maxSeries))
      const words = seriesWords(text)
      if (!words.length) return { sets: [], printings: [] }
      const whole = words.join(' ')
      const rank = (s: Series) => (s.norm === whole ? 0 : s.norm.startsWith(whole) ? 1 : 2)
      const found = series()
        .filter((s) => words.every((w) => s.words.some((sw) => sw.startsWith(w))))
        .sort((a, b) => rank(a) - rank(b) || b.issueCount - a.issueCount || a.id - b.id)
      const when = yearAndNumber(text)
      if (when) {
        const ids = found.map((s) => s.id)
        let dated = datedIn(ids, when)
        // The number may have been part of the title, as in "x-men 2099 1996".
        if (!dated.size && found.some((s) => s.words.includes(when.number))) dated = datedIn(ids, { ...when, number: '' })
        // Sorting keeps the order within each half.
        found.sort((a, b) => Number(dated.has(b.id)) - Number(dated.has(a.id)))
      }
      // A number can be part of a title, as in "X-Men 2099": series with it in their name come first.
      const numbers = normalize(tidySearch(text))
        .split(' ')
        .filter((word) => /^\d+$/.test(word))
      const inName = (s: Series) => numbers.filter((n) => s.words.includes(n)).length
      found.sort((a, b) => inName(b) - inName(a))
      const chosen: number[] = []
      let issues = 0
      for (const s of found.slice(0, maxSeries)) {
        if (chosen.length && issues + s.issueCount > maxIssues) break
        chosen.push(s.id)
        issues += s.issueCount
      }
      return issuesOf(chosen)
    },

    /** The series with these codes, as a sheet's rows name them. At most 50, and codes that aren't series are skipped. */
    byCodes(codes: string[]): Slice {
      const ids = [...new Set(codes)]
        .map((code) => /^s(\d{1,9})$/.exec(code)?.[1])
        .filter((id): id is string => !!id)
        .slice(0, 50)
        .map(Number)
      return issuesOf(ids)
    },
  }
}
