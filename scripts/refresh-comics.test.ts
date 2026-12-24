import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { createSliceService } from '../src/games/comics/server.ts'
import { refreshComics } from './build-data.ts'

let dir: string
let warnings: string[]
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'comics-'))
  warnings = []
  mkdirSync(join(dir, 'gcd'))
  mkdirSync(join(dir, 'out'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** A GCD file with this many issues of series 10, and one of series 11. */
function gcdFile(name: string, issues: number): string {
  const path = join(dir, 'gcd', name)
  rmSync(path, { force: true })
  const db = new DatabaseSync(path)
  db.exec(`
    create table stddata_language (id integer primary key, code text);
    create table gcd_publisher (id integer primary key, name text);
    create table gcd_series (id integer primary key, name text, year_began integer, issue_count integer,
      language_id integer, publisher_id integer default 1, deleted integer default 0);
    create table gcd_issue (id integer primary key, series_id integer, number text, publication_date text,
      key_date text, on_sale_date text, page_count real, barcode text, variant_name text, variant_of_id integer,
      deleted integer default 0);
    insert into stddata_language values (1, 'en');
    insert into gcd_publisher values (1, 'Marvel');
    insert into gcd_series (id, name, year_began, issue_count, language_id) values (10, 'Fantastic Four', 1961, 9, 1), (11, 'Saga', 2012, 1, 1);
    insert into gcd_issue (id, series_id, number, key_date) values (900, 11, '1', '2012-03-00');
  `)
  for (let i = 1; i <= issues; i++) db.prepare('insert into gcd_issue (id, series_id, number, key_date) values (?, 10, ?, ?)').run(i, String(i), '1961-11-00')
  db.close()
  return path
}

const refresh = () =>
  refreshComics({ outDir: join(dir, 'out'), env: {}, folder: join(dir, 'gcd'), log: () => {}, warn: (m) => warnings.push(m) })
const index = () => JSON.parse(readFileSync(join(dir, 'out/index.json'), 'utf8'))

test('rebuilds the same series from the newest file, and dates the data by the file', async () => {
  writeFileSync(join(dir, 'out/index.json'), JSON.stringify({ sets: [{ code: 's10' }] }))
  gcdFile('2026-12-15.db', 1)
  expect(await refresh()).toBe(true)
  expect(index().printings).toHaveLength(1)
  gcdFile('2027-01-15.db', 3)
  expect(await refresh()).toBe(true)
  expect(index().printings).toHaveLength(3)
  expect(index().sets.map((s: { code: string }) => s.code)).toEqual(['s10'])
  expect(index().sourceUpdatedAt).toBe(new Date(2027, 0, 15).toISOString())
  expect(warnings).toEqual([])
})

test('with no file, or a broken one, warns and keeps the old index', async () => {
  const old = JSON.stringify({ sets: [{ code: 's10' }] })
  writeFileSync(join(dir, 'out/index.json'), old)
  expect(await refresh()).toBe(false)
  expect(warnings[0]).toContain('https://www.comics.org/download/')
  writeFileSync(join(dir, 'gcd/2026-12-15.db'), 'not a database')
  expect(await refresh()).toBe(false)
  expect(readFileSync(join(dir, 'out/index.json'), 'utf8')).toBe(old)
})

test('the helper reads a replaced file without a restart', async () => {
  const path = gcdFile('2026-12-15.db', 1)
  const slices = createSliceService({ GCD_DATABASE: path })
  const count = async () => {
    const reply = await slices.byCodes(['s10'])
    return reply.status === 200 ? reply.slice.printings.length : reply.error
  }
  expect(await count()).toBe(1)
  gcdFile('2026-12-15.db', 200)
  expect(await count()).toBe(200)
})
