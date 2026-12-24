/** The shared search and lookup, run with the Comics game in place of the default. */
import '../../test/comics.ts'
import { describe, expect, test } from 'vitest'
import { prepareCardData } from '../../lib/data/load.ts'
import { SCHEMA_VERSION } from '../../lib/data/types.ts'
import { ownedCards, filterOwned, searchForSet } from '../../lib/owned.ts'
import { parseQuantity, withQuantity } from '../../lib/parseQuery.ts'
import { filterPrintings, suggest } from '../../lib/suggestions.ts'
import { deckRow } from '../../test/fixtures.ts'
import { comic } from './fixtures.ts'
import { game } from './index.ts'
import { seriesInfo } from './transform.ts'

const ff2 = comic()
const ff2Momoko = comic({ id: 2764023, isVariant: true, variantName: 'Peach Momoko Cover' })
const ff4 = comic({ id: 2779260, number: '4 (730)', keyDate: '2025-12-00', onSaleDate: '2025-10-22' })
const old = comic({ id: 99, seriesId: 192395, yearBegan: 2023, number: '2 (695)', keyDate: '2023-02-00', onSaleDate: '2022-12-07' })
const queen = comic({ id: 2854498, seriesId: 239381, seriesName: 'Queen in Black', yearBegan: 2026, number: '1' })

const data = prepareCardData({
  schemaVersion: SCHEMA_VERSION,
  builtAt: '2026-12-21T00:00:00Z',
  sourceUpdatedAt: '2026-12-15T00:00:00Z',
  sets: [seriesInfo({ ...rawOf(ff2) }), seriesInfo({ ...rawOf(old) }), seriesInfo({ ...rawOf(queen) })],
  printings: [ff2, ff2Momoko, ff4, old, queen],
})

/** Just what `seriesInfo` reads, from a printing. */
function rawOf(p: ReturnType<typeof comic>) {
  const names: Record<string, [string, number]> = {
    s225304: ['Fantastic Four', 2025],
    s192395: ['Fantastic Four', 2023],
    s239381: ['Queen in Black', 2026],
  }
  const [seriesName, yearBegan] = names[p.set]!
  return { seriesId: Number(p.set.slice(1)), seriesName, yearBegan } as Parameters<typeof seriesInfo>[0]
}

describe('numbers', () => {
  test('ignore the count in brackets and leading zeros', () => {
    expect(game.numberKey('2 (728)')).toBe('2')
    expect(game.numberKey('002')).toBe('2')
    expect(game.numberKey('0')).toBe('0')
    expect(game.numberKey('300')).toBe('300')
  })

  test('are not read as a set and number', () => {
    expect(game.parseSetNumber('fantastic four 2')).toBeNull()
  })
})

describe('searching', () => {
  test('finds a comic by series and number, with every cover and series under it', () => {
    const { items } = suggest(data, 'fantastic four 2')
    const entry = items.find((s) => s.entry.name === 'Fantastic Four #2')?.entry
    expect(entry?.printings.map((p) => p.id).sort()).toEqual([old.id, ff2.id, ff2Momoko.id].sort())
  })

  test('does not offer another number', () => {
    const names = suggest(data, 'fantastic four 2').items.map((s) => s.entry.name)
    expect(names).not.toContain('Fantastic Four #4')
  })
})

describe('searching with a date', () => {
  const march = comic({ id: 301, number: '3 (729)', keyDate: '2025-11-00' })
  const dated = prepareCardData({
    schemaVersion: SCHEMA_VERSION,
    builtAt: '2026-12-21T00:00:00Z',
    sourceUpdatedAt: '2026-12-15T00:00:00Z',
    sets: [...data.sets.values()],
    printings: [ff2, ff2Momoko, ff4, old, queen, march],
  })
  const names = (text: string) => suggest(dated, text).items.map((s) => s.entry.name)

  test('keeps the comics published then, and filters the grid to that date', () => {
    const { items } = suggest(dated, 'fantastic four october 2025')
    expect(items.map((s) => s.entry.name)).toEqual(['Fantastic Four #2'])
    expect(items[0]).toMatchObject({ type: 'name', filter: 'october 2025' })
    // October 2025 is the cover date of the 2025 series' #2, not the 2023 series'.
    expect(filterPrintings(items[0]!.entry.printings, 'october 2025', dated.sets).map((p) => p.id)).toEqual([
      ff2.id,
      ff2Momoko.id,
    ])
  })

  test('works with a number and with only a year', () => {
    expect(names('fantastic four 4 december 2025')).toEqual(['Fantastic Four #4'])
    expect(names('fantastic four 2025').sort()).toEqual(['Fantastic Four #2', 'Fantastic Four #3', 'Fantastic Four #4', 'Fantastic Four (2025)'])
    expect(names('fantastic four 2023')).toEqual(['Fantastic Four (2023)', 'Fantastic Four #2'])
  })

  test('offers the whole series first, with its year, for a name alone', () => {
    const [first] = suggest(dated, 'fantastic four').items
    expect(first).toMatchObject({ type: 'set', entry: { name: 'Fantastic Four (2025)' } })
  })

  test('leaves out comics from another month', () => {
    expect(names('fantastic four november')).toEqual(['Fantastic Four #3'])
  })

  test('reads the date as part of the name when nothing was published then', () => {
    const { items } = suggest(dated, 'fantastic four 2019')
    expect(items.every((s) => s.type === 'set' || s.filter === undefined)).toBe(true)
  })

  test('adds a month or year word to the grid filter by itself', () => {
    expect(filterPrintings([ff2, ff4, old], 'december', dated.sets).map((p) => p.id)).toEqual([ff4.id])
    expect(filterPrintings([ff2, ff4, old], '2023', dated.sets).map((p) => p.id)).toEqual([old.id])
    // The 2025 series' name says 2025, but a year in the filter is the cover date's.
    expect(filterPrintings([ff2, comic({ id: 7, keyDate: '2026-03-00' })], '2025', dated.sets).map((p) => p.id)).toEqual([ff2.id])
  })
})

describe('a year in a variant’s name', () => {
  test('is found by the grid filter, as well as the cover date', () => {
    const variant = comic({ id: 9, keyDate: '2025-10-00', isVariant: true, variantName: '1975 Homage Cover' })
    const ids = (filter: string) => filterPrintings([variant], filter, data.sets).map((p) => p.id)
    expect(ids('1975')).toEqual([variant.id])
    expect(ids('2025')).toEqual([variant.id])
    expect(ids('1980')).toEqual([])
  })
})

describe('picking a cover', () => {
  const jusko = comic({ id: 2808957, number: '7 (733)', isVariant: true, variantName: 'Joe Jusko Cover' })
  const young = comic({ id: 2808982, number: '7 (733)', isVariant: true, variantName: 'Skottie Young Cover' })
  const german = comic({ id: 2808983, number: '7 (733)', isVariant: true, variantName: 'Germán Peralta Cover' })
  const main = comic({ id: 2808282, number: '7 (733)' })
  const all = [main, jusko, young, german]
  const ids = (filter: string) => filterPrintings(all, filter, data.sets).map((p) => p.id)

  test('is found by the cover artist in the grid filter', () => {
    expect(ids('jusko')).toEqual([jusko.id])
    expect(ids('Skottie')).toEqual([young.id])
    expect(ids('joe jusko')).toEqual([jusko.id])
  })

  test('is found by the start of a name, without accents', () => {
    expect(ids('jus')).toEqual([jusko.id])
    expect(ids('german')).toEqual([german.id])
  })

  test('is not found by a word in the middle of another', () => {
    expect(ids('usko')).toEqual([])
  })

  test('still narrows with a number or date beside it', () => {
    expect(ids('jusko 7')).toEqual([jusko.id])
    expect(ids('cover 2026')).toEqual([])
  })

  test('is found in Trade by the same words', () => {
    const rows = ownedCards([deckRow({ name: jusko.name, set: jusko.set, collectorNumber: jusko.num, cardId: jusko.id })], prepareCardData({
      schemaVersion: SCHEMA_VERSION, builtAt: '', sourceUpdatedAt: '', sets: [...data.sets.values()], printings: [jusko, young],
    }))
    expect(rows[0]!.printing?.id).toBe(jusko.id)
    expect(filterOwned(rows, 'jusko', data.sets)).toHaveLength(1)
    expect(filterOwned(rows, 'skottie', data.sets)).toHaveLength(0)
  })
})

test('a box counts its publishers and decades', () => {
  const rows = ownedCards(
    [
      deckRow({ name: ff2.name, set: ff2.set, collectorNumber: ff2.num, cardId: ff2.id, quantity: 2 }),
      deckRow({ name: queen.name, set: queen.set, collectorNumber: queen.num, cardId: queen.id, quantity: 1 }),
      deckRow({ name: 'Mystery', set: 'sx', collectorNumber: '1', cardId: 'none', quantity: 1 }),
    ],
    data,
  )
  const [publishers, decades] = game.deckInfo(rows)
  expect(publishers).toMatchObject({
    title: 'Publishers',
    rows: [{ label: 'Marvel', cards: 3 }],
    note: '1 not in the comic data',
  })
  expect(decades).toMatchObject({ title: 'Decades', rows: [{ label: '2020s', cards: 3 }] })
})

describe('the Trade filter and a row’s details', () => {
  const row = (extras?: Record<string, string>) =>
    ownedCards([deckRow({ name: ff2.name, set: ff2.set, collectorNumber: ff2.num, cardId: ff2.id, ...(extras ? { extras } : {}) })], data)
  const extras = {
    Notes: 'signed by hand',
    Writers: 'David Michelinie',
    Pencillers: 'Todd McFarlane',
    Characters: 'Venom; Spider-Man',
    Synopsis: 'Eddie Brock finds a costume.',
  }
  const found = (filter: string, cards = row(extras)) => filterOwned(cards, filter, data.sets).length

  test('finds a comic by a writer, an artist or a character', () => {
    expect(found('michelinie')).toBe(1)
    expect(found('todd mcfarlane')).toBe(1)
    expect(found('venom')).toBe(1)
    expect(found('spider')).toBe(1)
    expect(found('michelinie venom')).toBe(1)
  })

  test('needs every word, and the start of a word', () => {
    expect(found('michelinie claremont')).toBe(0)
    expect(found('chelinie')).toBe(0)
  })

  test('does not look in the story or the notes', () => {
    expect(found('brock')).toBe(0)
    expect(found('signed')).toBe(0)
  })

  test('finds nothing by a detail the row lacks', () => {
    expect(found('michelinie', row())).toBe(0)
  })
})

test('the type sort is by title and year, with "Other" for none', () => {
  const group = (setName?: string) => game.typeGroup!({ kind: 'comic', printing: null, setName })
  expect(game.typeSortLabel).toBe('Title')
  expect(group('Saga (2012)')).toBe('Saga (2012)')
  expect(group('')).toBe('Other')
  expect(group()).toBe('Other')
})

test('titles go in order without "The" or punctuation, then by year', () => {
  const sorted = [
    'Batman: The Long Halloween Special (2021)',
    'The Batman (2016)',
    "Batman '89: Echoes (2024)",
    'Batman (1940)',
    'Batman Black & White (2021)',
    'Batman / Teenage Mutant Ninja Turtles III (2019)',
  ].sort(game.compareTypeGroups!)
  expect(sorted).toEqual([
    'Batman (1940)',
    'The Batman (2016)',
    'Batman / Teenage Mutant Ninja Turtles III (2019)',
    "Batman '89: Echoes (2024)",
    'Batman Black & White (2021)',
    'Batman: The Long Halloween Special (2021)',
  ])
})

describe('barcode in the search box', () => {
  const first = comic({ id: 1, seriesId: 500, barcode: '76194134172900111', number: '1' })
  const variant = comic({ id: 2, seriesId: 500, barcode: '76194134172900121', number: '1', isVariant: true })
  const second = comic({ id: 3, seriesId: 500, barcode: '76194134172900211', number: '2' })
  const coded = prepareCardData({ schemaVersion: SCHEMA_VERSION, builtAt: '', sourceUpdatedAt: '', sets: [{ code: 's500', name: 'Batgirl (2016)', type: 'series' }], printings: [first, variant, second] })

  test('a full barcode offers its issue, and a UPC alone offers the series', () => {
    expect(suggest(coded, '7 61941 34172 9 00121').items.map((s) => s.key)).toEqual(['id|2'])
    expect(suggest(coded, '7 61941 34172 9 001').items.map((s) => s.key)).toEqual(['id|1', 'id|2'])
    expect(suggest(coded, '7 61941 34172 9').items.map((s) => s.key)).toEqual(['set|s500'])
    expect(suggest(coded, '111111111111').items).toEqual([])
  })

  test('a quantity before a name that starts with a number is read back', () => {
    expect(withQuantity(2, 'batman')).toBe('2 batman')
    expect(parseQuantity(withQuantity(2, '52 (2006)'))).toEqual({ qty: 2, text: '52 (2006)' })
  })

  test('a series named with a number is searched for by its whole name', () => {
    const sets = new Map([['s52', { code: 's52', name: '52 (2006)', type: 'series' }]])
    const { query, pick } = searchForSet({ ...ff2, set: 's52' }, sets)!
    expect(pick).toBe('set|s52')
    expect(parseQuantity(query)).toEqual({ qty: 1, text: '52 (2006)' })
  })

  test('the leading digit of a barcode is no quantity', () => {
    for (const typed of ['7 ', '7 6', '7 61941 34172 9']) expect(parseQuantity(typed)).toEqual({ qty: null, text: typed })
    expect(parseQuantity('3 batman')).toEqual({ qty: 3, text: 'batman' })
    expect(parseQuantity('3x ')).toEqual({ qty: 3, text: '' })
  })
})
