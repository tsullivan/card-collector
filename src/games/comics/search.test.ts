import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { createSearch, normalize, seriesWords, yearAndNumber } from './search.ts'

function database(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec(`
    create table stddata_language (id integer primary key, code text);
    create table gcd_publisher (id integer primary key, name text);
    create table gcd_series (id integer primary key, name text, year_began integer, issue_count integer,
      language_id integer, publisher_id integer default 1, deleted integer default 0);
    create table gcd_issue (id integer primary key, series_id integer, number text, publication_date text,
      key_date text, on_sale_date text, page_count real, barcode text, variant_name text, variant_of_id integer,
      deleted integer default 0);
    insert into stddata_language values (1, 'en'), (2, 'fr');
    insert into gcd_publisher values (1, 'Marvel');
  `)
  const series = db.prepare('insert into gcd_series (id, name, year_began, issue_count, language_id, deleted) values (?, ?, ?, ?, ?, ?)')
  series.run(10, 'Fantastic Four', 1961, 3, 1, 0)
  series.run(11, 'Fantastic Four', 2025, 2, 1, 0)
  series.run(12, 'Fantastic Four Unlimited', 1993, 1, 1, 0)
  series.run(13, 'Les Quatre Fantastiques', 1970, 1, 2, 0)
  series.run(14, 'Fantastic Gone', 1990, 1, 1, 1)
  series.run(15, 'Spider-Man', 1990, 1, 1, 0)
  const issue = db.prepare(
    `insert into gcd_issue (id, series_id, number, publication_date, key_date, on_sale_date, variant_name, variant_of_id, deleted)
     values (?, ?, ?, 'October 2025', '2025-10-00', '2025-10-08', ?, ?, ?)`,
  )
  issue.run(100, 10, '1', '', null, 0)
  issue.run(101, 10, '2', '', null, 0)
  issue.run(102, 10, '3', '', null, 0)
  issue.run(110, 11, '1', '', null, 0)
  issue.run(111, 11, '1', 'Jusko Cover', 110, 0)
  issue.run(120, 12, '1', '', null, 0)
  issue.run(130, 13, '1', '', null, 0)
  issue.run(140, 14, '1', '', null, 0)
  issue.run(150, 15, '1', '', null, 0)
  issue.run(151, 10, '99', '', null, 1)
  return db
}

describe('seriesWords', () => {
  it('keeps the words that name a series', () => {
    expect(seriesWords('fantastic four 2')).toEqual(['fantastic', 'four'])
    expect(seriesWords('Fantastic Four #2 October 2025')).toEqual(['fantastic', 'four'])
    expect(seriesWords('queen in black')).toEqual(['queen', 'in', 'black'])
    expect(seriesWords('  2 ')).toEqual([])
  })
  it('drops accents and marks', () => {
    expect(normalize('Spider-Man: Réunion!')).toBe('spider man reunion')
  })
})

describe('yearAndNumber', () => {
  it('reads the year that ends a search, and the number before it', () => {
    expect(yearAndNumber('vampirella 8 2017')).toEqual({ year: '2017', number: '8' })
    expect(yearAndNumber('vampirella #8 november 2017')).toEqual({ year: '2017', number: '8' })
    expect(yearAndNumber('vampirella 11/2017')).toEqual({ year: '2017', number: '' })
    expect(yearAndNumber('vampirella 8')).toBeNull()
    expect(yearAndNumber('vampirella november')).toBeNull()
  })
})

describe('search', () => {
  it('keeps a number that is part of a title, and reads "Vol. 1, No. 33"', () => {
    const db = database()
    db.exec(`
      insert into gcd_series (id, name, year_began, issue_count, language_id) values (17, 'Fantastic Four 2099', 1996, 1, 1);
      insert into gcd_issue (id, series_id, number, key_date, on_sale_date) values (170, 17, '3', '1996-03-00', '1996-01-10');
    `)
    const search = createSearch(db, { maxSeries: 1 })
    for (const text of ['fantastic four 2099 3', 'fantastic four 2099 1996', 'Fantastic Four 2099 Vol. 1, No. 3, March, 1996']) {
      expect(search.search(text).sets.map((s) => s.code)).toEqual(['s17'])
    }
  })

  it('brings a small series first when it has the issue of that year', () => {
    const db = database()
    db.exec(`
      insert into gcd_series (id, name, year_began, issue_count, language_id) values (16, 'Fantastic Four', 2017, 1, 1);
      insert into gcd_issue (id, series_id, number, key_date, on_sale_date) values (160, 16, '8 (10)', '2017-00-00', '2017-11-29');
    `)
    const search = createSearch(db, { maxSeries: 1 })
    expect(search.search('fantastic four 8').sets.map((s) => s.code)).toEqual(['s10'])
    expect(search.search('fantastic four 8 2017').sets.map((s) => s.code)).toEqual(['s16'])
    expect(search.search('fantastic four 2017').sets.map((s) => s.code)).toEqual(['s16'])
    // No series has that number that year, so the usual order stands.
    expect(search.search('fantastic four 9 2017').sets.map((s) => s.code)).toEqual(['s10'])
  })

  const find = (text: string) => createSearch(database()).search(text)

  it('brings every issue and cover of the series the words name, best match first', () => {
    const slice = find('fantastic four')
    // The two with exactly that name, the bigger first, then the one that only begins with it.
    expect(slice.sets.map((s) => s.code)).toEqual(['s10', 's11', 's12'])
    expect(slice.sets[0]!.name).toBe('Fantastic Four (1961)')
    expect(slice.printings[0]!.type).toBe('Marvel')
    expect(slice.printings.map((p) => p.id)).toEqual(['100', '101', '102', '110', '111', '120'])
    expect(slice.printings.find((p) => p.id === '111')).toMatchObject({ details: 'Jusko Cover', set: 's11' })
  })

  it('leaves out other languages, deleted series and deleted issues', () => {
    const ids = find('fantastic').printings.map((p) => p.id)
    expect(ids).not.toContain('130')
    expect(ids).not.toContain('140')
    expect(ids).not.toContain('151')
  })

  it('ignores the number and the date after the name', () => {
    expect(find('fantastic four 2 october 2025').printings).toHaveLength(6)
  })

  it('matches the start of each word, in any order', () => {
    expect(find('four fan').sets.map((s) => s.code)).toContain('s10')
    expect(find('spid').sets.map((s) => s.code)).toEqual(['s15'])
    expect(find('nothing here').printings).toEqual([])
    expect(find('2').printings).toEqual([])
  })

  it('stops at the series and issue limits, but always brings the first series', () => {
    const db = database()
    expect(createSearch(db, { maxSeries: 1 }).search('fantastic four').sets.map((s) => s.code)).toEqual(['s10'])
    expect(createSearch(db, { maxIssues: 4 }).search('fantastic four').sets.map((s) => s.code)).toEqual(['s10'])
    expect(createSearch(db, { maxIssues: 1 }).search('fantastic four').sets.map((s) => s.code)).toEqual(['s10'])
  })
})

describe('byCodes', () => {
  it('brings the series a sheet names, and skips anything else', () => {
    const slice = createSearch(database()).byCodes(['s15', 's11', 'x1', 's1; drop table gcd_issue', 'MH3', 's15'])
    expect(slice.sets.map((s) => s.code).sort()).toEqual(['s11', 's15'])
    expect(slice.printings.map((p) => p.id).sort()).toEqual(['110', '111', '150'])
    expect(createSearch(database()).byCodes([])).toEqual({ sets: [], printings: [] })
  })

  it('brings at most 50 series', () => {
    const codes = Array.from({ length: 80 }, (_, i) => `s${i + 1}`)
    const asked: unknown[][] = []
    const db = { prepare: () => ({ all: (...p: unknown[]) => (asked.push(p), []) }) }
    createSearch(db).byCodes(codes)
    expect(asked[0]).toHaveLength(50)
  })
})

describe('search by barcode', () => {
  const coded = () => {
    const db = database()
    db.exec(`
      update gcd_issue set barcode = '76194134172900111' where id = 110;
      update gcd_issue set barcode = '9781569312629; 782009032830' where id = 120;
    `)
    return createSearch(db)
  }
  const codes = (text: string) => coded().search(text).sets.map((s) => s.code)

  it('brings the series with that barcode', () => {
    expect(codes('7 61941 34172 9')).toEqual(['s11'])
    expect(codes('7 61941 34172 9 00111')).toEqual(['s11'])
    // A scanner's extra 0, and a number beside the UPC that the database doesn't have.
    expect(codes('0761941341729')).toEqual(['s11'])
    expect(codes('761941341729 09911')).toEqual(['s11'])
    expect(codes('978-1-56931-262-9')).toEqual(['s12'])
    expect(codes('782009032830')).toEqual(['s12'])
    expect(codes('111111111111')).toEqual([])
  })
})
