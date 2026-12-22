/**
 * Writes a small sample of comics to public/data/comics/index.json from a Grand Comics Database
 * SQLite file, so `npm run dev` and `npm run dev:fake` have something to search. The whole
 * database is too big for the page, so a later step builds a smarter index.
 *
 *   node scripts/comics-sample.ts [path to the GCD .db file] [series id…]
 *
 * Must only use TypeScript syntax that Node can strip.
 */
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { SCHEMA_VERSION } from '../src/lib/data/types.ts'
import type { IndexFile } from '../src/lib/data/types.ts'
import { seriesInfo, transform } from '../src/games/comics/transform.ts'
import type { RawIssue } from '../src/games/comics/transform.ts'

/** Fantastic Four (2023), Fantastic Four (2025), Queen in Black (2026). */
const SERIES = [192395, 225304, 239381]

const root = resolve(import.meta.dirname, '..')
const [pathArg, ...ids] = process.argv.slice(2)
const folder = join(homedir(), 'comics-data', 'gcd')
const file = pathArg ?? join(folder, (await readdir(folder)).filter((f) => f.endsWith('.db')).sort().at(-1) ?? 'none.db')
const series = ids.length ? ids.map(Number) : SERIES

const db = new DatabaseSync(file, { readOnly: true })
const issues: RawIssue[] = []
const query = db.prepare(
  `select i.id, i.series_id, s.name as series_name, s.year_began, i.number, i.publication_date, i.key_date,
          i.on_sale_date, i.page_count, i.barcode, i.variant_name, i.variant_of_id, ip.name as publisher
     from gcd_issue i
     join gcd_series s on s.id = i.series_id
     left join gcd_indicia_publisher ip on ip.id = i.indicia_publisher_id
    where i.deleted = 0 and i.series_id = ?`,
)
for (const id of series) {
  for (const r of query.all(id) as Record<string, string | number | null>[]) {
    issues.push({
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
    })
  }
}
if (!issues.length) throw new Error(`No issues found for series ${series.join(', ')} in ${file}`)

const sets = new Map(issues.map((i) => [seriesInfo(i).code, seriesInfo(i)]))
const now = new Date().toISOString()
const index: IndexFile = {
  schemaVersion: SCHEMA_VERSION,
  builtAt: now,
  sourceUpdatedAt: now,
  sets: [...sets.values()],
  printings: issues.map(transform),
}
const out = join(root, 'public', 'data', 'comics')
await mkdir(out, { recursive: true })
await writeFile(join(out, 'index.json'), JSON.stringify(index))
await writeFile(join(out, 'status.json'), JSON.stringify({ checkedAt: now }))
console.log(`comics: ${issues.length} issues from ${sets.size} series, written to public/data/comics/index.json`)
