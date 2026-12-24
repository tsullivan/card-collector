/**
 * Writes the comics index, public/data/comics/index.json, from a Grand Comics Database SQLite file
 * (see https://www.comics.org/download/). Every issue, and every variant cover, of the chosen
 * series is a printing. `npm run data` runs it for the series the index already has.
 *
 *   node scripts/comics-index.ts [options] [path to the GCD .db file]
 *
 *   --publishers "Marvel,DC,Image"   English-language series by these publishers, by GCD's name.
 *                                    The default is the list in PUBLISHERS below.
 *   --english                        Every English-language series, of any publisher.
 *   --series 225304,192395           Only these series, by GCD id. Wins over the other two.
 *   --out <folder>                   Where index.json and status.json go. The default is public/data/comics.
 *
 * With no path, the newest .db in ~/comics-data/gcd is used.
 *
 * The whole file is about 2.6 million issues, and the page loads the index whole, so the size of
 * what this writes is printed: keep it to what the page can load.
 *
 * Must only use TypeScript syntax that Node can strip.
 */
import { createWriteStream } from 'node:fs'
import { mkdir, readdir, rename, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { DatabaseSync } from 'node:sqlite'
import { databaseDate } from '../src/games/comics/database.ts'
import { SCHEMA_VERSION } from '../src/lib/data/types.ts'
import type { SetInfo } from '../src/lib/data/types.ts'
import { ISSUE_SELECT, rawIssue } from '../src/games/comics/gcd.ts'
import type { Row } from '../src/games/comics/gcd.ts'
import { seriesInfo, transform } from '../src/games/comics/transform.ts'

/** The default scope: GCD's names for the publishers most likely to be in a collection. */
export const PUBLISHERS = ['Marvel', 'DC', 'Image', 'Dark Horse', 'IDW', 'Boom! Studios', 'Dynamite Entertainment']

const root = resolve(import.meta.dirname, '..')
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    publishers: { type: 'string' },
    english: { type: 'boolean' },
    series: { type: 'string' },
    out: { type: 'string' },
  },
})
const folder = join(homedir(), 'comics-data', 'gcd')
const file =
  positionals[0] ?? join(folder, (await readdir(folder)).filter((f) => f.endsWith('.db')).sort().at(-1) ?? 'none.db')
const out = resolve(values.out ?? join(root, 'public', 'data', 'comics'))
const seriesIds = (values.series ?? '').split(',').map((s) => s.trim()).filter(Boolean).map(Number)
if (seriesIds.some((n) => !Number.isInteger(n) || n <= 0)) throw new Error(`--series wants GCD ids, such as 225304,192395`)
const publishers = values.publishers ? values.publishers.split(',').map((s) => s.trim()).filter(Boolean) : PUBLISHERS

const db = new DatabaseSync(file, { readOnly: true })

let scope: string
let where: string
let params: (string | number)[]
if (seriesIds.length) {
  scope = `series ${seriesIds.join(', ')}`
  where = `i.series_id in (${seriesIds.map(() => '?').join(',')})`
  params = seriesIds
} else if (values.english) {
  scope = 'every English-language series'
  where = `l.code = 'en'`
  params = []
} else {
  scope = `English-language series by ${publishers.join(', ')}`
  const found = db
    .prepare(`select id, name from gcd_publisher where name in (${publishers.map(() => '?').join(',')})`)
    .all(...publishers) as { id: number; name: string }[]
  const missing = publishers.filter((name) => !found.some((p) => p.name === name))
  if (missing.length) throw new Error(`GCD has no publisher called ${missing.join(', ')}.`)
  where = `l.code = 'en' and s.publisher_id in (${found.map(() => '?').join(',')})`
  params = found.map((p) => p.id)
}

const query = db.prepare(`${ISSUE_SELECT}
    where i.deleted = 0 and ${where}
    order by i.series_id, i.id`)

const sets = new Map<string, SetInfo>()
const now = new Date().toISOString()
const sourceUpdatedAt = (await databaseDate(file)).toISOString()
await mkdir(out, { recursive: true })
const path = join(out, 'index.json')
// Written beside it and moved into place when whole, so a run that stops leaves the old index.
const partial = `${path}.partial`
const stream = createWriteStream(partial)
const write = (text: string) =>
  stream.write(text) ? Promise.resolve() : new Promise<void>((done) => stream.once('drain', () => done()))

// The sets come first in the file, but they're only known once every issue is read, so the file
// is written as printings, then sets, which the loader accepts in any key order.
await write(`{"schemaVersion":${SCHEMA_VERSION},"builtAt":${JSON.stringify(now)},"sourceUpdatedAt":${JSON.stringify(sourceUpdatedAt)},"printings":[`)
let count = 0
for (const r of query.iterate(...params) as Iterable<Row>) {
  const issue = rawIssue(r)
  const info = seriesInfo(issue)
  if (!sets.has(info.code)) sets.set(info.code, info)
  const printing = transform(issue)
  await write(`${count ? ',' : ''}${JSON.stringify(printing)}`)
  count++
}
if (!count) throw new Error(`No issues found for ${scope} in ${file}`)
await write(`],"sets":${JSON.stringify([...sets.values()])}}`)
await new Promise<void>((done, fail) => stream.end((error?: Error | null) => (error ? fail(error) : done())))
await rename(partial, path)
await writeFile(join(out, 'status.json'), JSON.stringify({ checkedAt: now }))

const bytes = (await stat(path)).size
console.log(`comics: ${count} issues from ${sets.size} series (${scope}), ${(bytes / 1e6).toFixed(1)} MB at ${path}`)
