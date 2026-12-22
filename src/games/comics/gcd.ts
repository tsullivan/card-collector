/**
 * Reading issues out of a Grand Comics Database SQLite file, for the index script and the search
 * helper. Node only. Must only use TypeScript syntax that Node can strip.
 */
import type { RawIssue } from './transform.ts'

/** Every issue's columns that `rawIssue` reads. Add a `where` and `order by`. */
export const ISSUE_SELECT = `select i.id, i.series_id, s.name as series_name, s.year_began, i.number, i.publication_date,
          i.key_date, i.on_sale_date, i.page_count, i.barcode, i.variant_name, i.variant_of_id, ip.name as publisher
     from gcd_issue i
     join gcd_series s on s.id = i.series_id
     join stddata_language l on l.id = s.language_id
     left join gcd_indicia_publisher ip on ip.id = i.indicia_publisher_id`

export type Row = Record<string, string | number | null>

export function rawIssue(r: Row): RawIssue {
  return {
    id: Number(r.id),
    seriesId: Number(r.series_id),
    seriesName: String(r.series_name),
    yearBegan: r.year_began === null ? null : Number(r.year_began),
    number: String(r.number ?? ''),
    publicationDate: String(r.publication_date ?? ''),
    keyDate: String(r.key_date ?? ''),
    onSaleDate: String(r.on_sale_date ?? ''),
    pageCount: r.page_count === null ? null : Math.round(Number(r.page_count)),
    barcode: String(r.barcode ?? ''),
    variantName: String(r.variant_name ?? ''),
    isVariant: r.variant_of_id !== null,
    publisher: String(r.publisher ?? ''),
  }
}
