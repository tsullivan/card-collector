/**
 * A Grand Comics Database issue, as a printing. Each issue is a printing, and so is each variant
 * cover, which GCD lists as an issue of its own. Pure, so the build script and the tests share it.
 *
 * Must only use TypeScript syntax that Node can strip.
 */
import type { Printing, SetInfo } from '../../lib/data/types.ts'

/** The columns of an issue that this reads, with its series and publisher. */
export interface RawIssue {
  id: number
  seriesId: number
  seriesName: string
  /** The year the series began. */
  yearBegan: number | null
  /** As printed, such as "300" or Marvel's "2 (728)". */
  number: string
  /** Such as "March 2012" or "aprile 1949". */
  publicationDate: string
  /** "2012-03-00": a zero stands for a part that isn't known. */
  keyDate: string
  /** The same shape, and often only a year. */
  onSaleDate: string
  pageCount: number | null
  barcode: string
  /** The cover's own description, such as "Peach Momoko Cover". Empty for the main issue. */
  variantName: string
  isVariant: boolean
  /** The series' publisher, such as "Marvel", not the company named in the issue's fine print. */
  publisher: string
}

/** Its code in the app, which also names it in the sheet. */
export const seriesCode = (seriesId: number): string => `s${seriesId}`

/** Pictures come by way of the local helper, as GCD's own links are signed and expire. */
const coverImages = (id: number): Printing['images'] => [{ normal: `/comics-api/cover/${id}`, large: `/comics-api/cover/${id}` }]

export const issueUrl = (id: number): string => `https://www.comics.org/issue/${id}/`

/**
 * The date as YYYY-MM-DD: the most exact of the on-sale date and the cover date, with an unknown
 * month or day as the first. Empty if neither has a year.
 */
export function releaseDate(onSale: string, key: string): string {
  const parts = [onSale, key].map((date) => {
    const [year = '', month = '', day = ''] = date.split('-')
    return {
      year: /^(?!0000)\d{4}$/.test(year) ? year : '',
      month: /^(0[1-9]|1[0-2])$/.test(month) ? month : '',
      day: /^(0[1-9]|[12]\d|3[01])$/.test(day) ? day : '',
    }
  })
  const best =
    parts.find((p) => p.year && p.month && p.day) ?? parts.find((p) => p.year && p.month) ?? parts.find((p) => p.year)
  return best ? [best.year, best.month || '01', best.day || '01'].join('-') : ''
}

/** The cover date as YYYY-MM, or YYYY, or '' if there is no year. */
export function coverMonth(key: string): string {
  const [year = '', month = ''] = key.split('-')
  if (!/^(?!0000)\d{4}$/.test(year)) return ''
  return /^(0[1-9]|1[0-2])$/.test(month) ? `${year}-${month}` : year
}

/** The number said aloud: Marvel's "2 (728)" is issue 2. */
export const shortNumber = (number: string): string => number.replace(/\s*\(.*$/, '').trim()

export function seriesInfo(issue: RawIssue): SetInfo {
  return {
    code: seriesCode(issue.seriesId),
    name: issue.yearBegan ? `${issue.seriesName} (${issue.yearBegan})` : issue.seriesName,
    type: 'series',
  }
}

export function transform(issue: RawIssue): Printing {
  const facts: [string, string][] = []
  if (issue.publicationDate) facts.push(['Cover date', issue.publicationDate])
  if (/^\d{4}-\d{2}-\d{2}$/.test(issue.onSaleDate)) facts.push(['On sale', issue.onSaleDate])
  if (issue.pageCount) facts.push(['Pages', String(issue.pageCount)])
  if (issue.barcode) facts.push(['Barcode', issue.barcode])
  if (issue.number !== shortNumber(issue.number)) facts.push(['Printed number', issue.number])

  const out: Printing = {
    id: String(issue.id),
    name: `${issue.seriesName} #${shortNumber(issue.number)}`,
    kind: 'comic',
    set: seriesCode(issue.seriesId),
    num: issue.number,
    released: releaseDate(issue.onSaleDate, issue.keyDate),
    lang: 'en',
    type: issue.publisher,
    finishes: ['normal'],
    prices: {},
    images: coverImages(issue.id),
    url: issueUrl(issue.id),
    facts,
  }
  const published = coverMonth(issue.keyDate)
  if (published) out.published = published
  if (issue.barcode) out.barcode = issue.barcode
  if (issue.isVariant) {
    out.badges = [issue.variantName || 'Variant']
    // Covers share a name, series and number, so the sheet's row says which this is.
    out.details = issue.variantName || 'Variant'
  } else {
    out.regular = true
  }
  return out
}
