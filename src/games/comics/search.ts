/**
 * The comics helper's search: which series a few typed words mean, and their issues, read from the
 * Grand Comics Database file on this Mac. The page can't hold all 2.6 million issues, so it asks
 * here for the series it needs. Each answer is a slice of the index, in the index's own shape.
 *
 * Node only. Must only use TypeScript syntax that Node can strip.
 */
import type { Printing, SetInfo } from '../../lib/data/types.ts'
import { splitDate } from './dates.ts'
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
  const name = splitDate(text)?.name ?? text
  return normalize(name)
    .split(' ')
    .filter((word) => word && !/^\d+$/.test(word))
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
    /** The series that every word of the text begins a word of, the best match and the biggest first. */
    search(text: string): Slice {
      const words = seriesWords(text)
      if (!words.length) return { sets: [], printings: [] }
      const whole = words.join(' ')
      const rank = (s: Series) => (s.norm === whole ? 0 : s.norm.startsWith(whole) ? 1 : 2)
      const found = series()
        .filter((s) => words.every((w) => s.words.some((sw) => sw.startsWith(w))))
        .sort((a, b) => rank(a) - rank(b) || b.issueCount - a.issueCount || a.id - b.id)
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
