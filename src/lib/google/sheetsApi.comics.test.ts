import '../../test/comics.ts'
import { beforeEach, afterEach, describe, expect, test, vi } from 'vitest'
import { game } from '../../games/current.ts'
import { FakeSheetsApi } from '../../test/fakeSheetsApi.ts'
import { payload } from '../../test/fixtures.ts'
import type { EntryPayload, TransferRequest } from '../sheets/transport.ts'
import { COLLECTION_COLUMNS, createSheetsApi, DECK_COLUMNS } from './sheetsApi.ts'
import { EXTRA_AT, EXTRA_COLUMNS } from './sheetLayout.ts'

const BOOK = 'comics-1'
const NOW = new Date('2026-12-22T05:20:49Z')
const KEY = 16

let fake: FakeSheetsApi
const original = game.details!
let load: ReturnType<typeof vi.fn<(id: string) => Promise<Record<string, string>>>>

const details = (id: string): Record<string, string> => ({
  ...Object.fromEntries(original.columns.map((c) => [c, ''])),
  Writers: `Writer of ${id}`,
  Characters: 'Venom; Spider-Man',
})

beforeEach(() => {
  fake = new FakeSheetsApi()
  fake.addBook(BOOK, 'Tim Comic Collection', ['Old Box'])
  load = vi.fn(async (id: string) => details(id))
  game.details = { columns: original.columns, load }
})
afterEach(() => {
  game.details = original
})

const make = () =>
  createSheetsApi({ getToken: () => fake.token, onUnauthorized: () => {}, fetch: fake.fetch, now: () => NOW })
const signal = () => new AbortController().signal
let n = 0
const send = (api: ReturnType<typeof make>, entry: Partial<EntryPayload> = {}) =>
  api.transport(
    { id: `id-${++n}`, op: 'add', entry: payload({ sheetId: BOOK, cardId: '100', name: 'Venom #1', set: 's1', collectorNumber: '1', finish: 'normal', ...entry }) },
    signal(),
  )

describe('a game with extra columns', () => {
  test('has Notes and then the game’s columns after the Key', () => {
    expect(EXTRA_COLUMNS).toEqual(['Notes', ...original.columns])
    expect(DECK_COLUMNS).toEqual([...COLLECTION_COLUMNS, ...EXTRA_COLUMNS])
    expect(DECK_COLUMNS[KEY]).toBe('Key')
  })

  test('a new row is written with its details, and Notes left empty for the person', async () => {
    expect(await send(make())).toMatchObject({ type: 'ok', action: 'appended' })
    expect(fake.tab(BOOK, 'Collection')!.rows[0]).toEqual(DECK_COLUMNS)
    // Google makes a tab 26 wide, so the app asks for one wide enough.
    expect(DECK_COLUMNS.length).toBeGreaterThan(26)
    expect(fake.tab(BOOK, 'Collection')!.columns).toBe(DECK_COLUMNS.length)
    const [row] = fake.rows(BOOK)
    expect(row[KEY]).toBe('100|normal|NM|en')
    expect(row[EXTRA_AT]).toBeFalsy()
    expect(row[EXTRA_AT + 1 + original.columns.indexOf('Writers')]).toBe('Writer of 100')
    expect(row[EXTRA_AT + 1 + original.columns.indexOf('Characters')]).toBe('Venom; Spider-Man')
    expect(load).toHaveBeenCalledWith('100')
  })

  test('another copy of the same comic has a row of its own, with the details too', async () => {
    const api = make()
    await send(api)
    expect(await send(api)).toMatchObject({ action: 'appended', quantity: 2 })
    const writers = EXTRA_AT + 1 + original.columns.indexOf('Writers')
    expect(fake.rows(BOOK).map((r) => r[writers])).toEqual(['Writer of 100', 'Writer of 100'])
  })

  test('a comic the helper cannot read is still saved, without its details', async () => {
    load.mockRejectedValueOnce(new Error('No Grand Comics Database file.'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const api = make()
    expect(await send(api)).toMatchObject({ type: 'ok', action: 'appended', quantity: 1 })
    expect(warn).toHaveBeenCalledWith('Saved Venom #1 without its details: No Grand Comics Database file.')
    warn.mockRestore()
    const [row] = fake.rows(BOOK)
    expect(row[KEY]).toBe('100|normal|NM|en')
    expect(row.slice(EXTRA_AT).every((c) => !c)).toBe(true)
    expect(fake.logRows(BOOK)).toHaveLength(1)
  })

  test('a tab from before the extra columns gets their headings, and keeps its rows', async () => {
    fake.addBook('old', 'Old', ['Collection', 'Log'])
    const key = '7|normal|NM|en'
    fake.put('old', 'Collection', [
      [...COLLECTION_COLUMNS],
      ['Old #1', 'Comic', '', 's1', 'Series', '1', 'normal', 'NM', 'en', 1, null, '7', '', '', 46000, 46000, key],
    ])
    expect(await make().transport({ id: 'o1', op: 'add', entry: payload({ sheetId: 'old', cardId: '8', set: 's1', finish: 'normal' }) }, signal())).toMatchObject({ action: 'appended' })
    expect(fake.tab('old', 'Collection')!.rows[0]).toEqual(DECK_COLUMNS)
    // Its grid was 26 wide, and is widened once, by what it lacks.
    expect(fake.tab('old', 'Collection')!.columns).toBe(DECK_COLUMNS.length)
    const rows = fake.rows('old')
    expect(rows[0][EXTRA_AT + 1]).toBeFalsy()
    expect(rows[1][EXTRA_AT + 1 + original.columns.indexOf('Writers')]).toBe('Writer of 8')
  })

  test('a tab that is already wide is not widened again, and one with more columns keeps them', async () => {
    fake.addBook('wide', 'Wide', ['Collection', 'Log'])
    fake.tab('wide', 'Collection')!.columns = 40
    await make().transport({ id: 'w1', op: 'add', entry: payload({ sheetId: 'wide', cardId: '5', set: 's1', finish: 'normal' }) }, signal())
    await make().transport({ id: 'w2', op: 'add', entry: payload({ sheetId: 'wide', cardId: '6', set: 's1', finish: 'normal' }) }, signal())
    expect(fake.tab('wide', 'Collection')!.columns).toBe(40)
    expect(fake.rows('wide')).toHaveLength(2)
  })

  test('a tab is widened by the first add only', async () => {
    const api = make()
    fake.addBook('old2', 'Old2', ['Collection', 'Log'])
    await api.transport({ id: 'a1', op: 'add', entry: payload({ sheetId: 'old2', cardId: '5', set: 's1', finish: 'normal' }) }, signal())
    await api.transport({ id: 'a2', op: 'add', entry: payload({ sheetId: 'old2', cardId: '6', set: 's1', finish: 'normal' }) }, signal())
    expect(fake.tab('old2', 'Collection')!.columns).toBe(DECK_COLUMNS.length)
    expect(fake.requests.filter((r) => JSON.stringify(r.body).includes('appendDimension'))).toHaveLength(1)
  })

  test('someone’s own column where the extras go is left alone, and no details are written', async () => {
    fake.addBook('mine', 'Mine', ['Collection', 'Log'])
    fake.put('mine', 'Collection', [[...COLLECTION_COLUMNS, 'My own notes']])
    expect(await make().transport({ id: 'm1', op: 'add', entry: payload({ sheetId: 'mine', cardId: '9', set: 's1', finish: 'normal' }) }, signal())).toMatchObject({ action: 'appended' })
    expect(fake.tab('mine', 'Collection')!.rows[0]).toEqual([...COLLECTION_COLUMNS, 'My own notes'])
    expect(fake.rows('mine')[0][EXTRA_AT]).toBeFalsy()
    expect(load).not.toHaveBeenCalled()
  })

  test('reads each row’s details and notes back, by heading', async () => {
    const api = make()
    await send(api)
    fake.rows(BOOK)[0][EXTRA_AT] = 'signed'
    const reply = await api.readDeck(BOOK, 'Collection', signal())
    expect(reply.type).toBe('ok')
    if (reply.type !== 'ok') return
    expect(reply.rows[0]!.extras).toMatchObject({ Notes: 'signed', Writers: 'Writer of 100', Characters: 'Venom; Spider-Man' })
  })

  describe('moving to another deck', () => {
    const move = (to: string) =>
      make().transfer(
        { id: 't1', sheetId: BOOK, from: 'Collection', to, moves: [{ from: 'Collection', to, key: '100|normal|NM|en', quantity: 1, seen: 1 }] } satisfies TransferRequest,
        signal(),
      )

    test('takes the details and notes with the row', async () => {
      await send(make())
      fake.rows(BOOK)[0][EXTRA_AT] = 'signed'
      expect(await move('Short Box')).toMatchObject({ type: 'ok' })
      expect(fake.tab(BOOK, 'Short Box')!.rows[0]).toEqual(DECK_COLUMNS)
      expect(fake.tab(BOOK, 'Short Box')!.columns).toBe(DECK_COLUMNS.length)
      const [row] = fake.rows(BOOK, 'Short Box')
      expect(row[EXTRA_AT]).toBe('signed')
      expect(row[EXTRA_AT + 1 + original.columns.indexOf('Writers')]).toBe('Writer of 100')
    })

    const NOTES = EXTRA_AT
    const notesIn = (tab: string) => fake.rows(BOOK, tab).map((r) => r[NOTES])

    test('adds the Notes of a row moved away whole to the row it joins', async () => {
      await send(make())
      fake.rows(BOOK)[0][NOTES] = 'signed CGC 9.8'
      await move('Short Box') // Short Box now holds it, with the Notes
      fake.tab(BOOK, 'Collection')!.rows.splice(1)
      await send(make()) // a new copy in Collection, with its own Notes
      fake.rows(BOOK)[0][NOTES] = 'bagged'
      expect(
        await make().transfer(
          { id: 't2', sheetId: BOOK, from: 'Short Box', to: 'Collection', moves: [{ from: 'Short Box', to: 'Collection', key: '100|normal|NM|en', quantity: 1, seen: 1 }] },
          signal(),
        ),
      ).toMatchObject({ type: 'ok' })
      expect(fake.rows(BOOK, 'Short Box')).toHaveLength(0)
      expect(notesIn('Collection')).toEqual(['bagged\nsigned CGC 9.8'])
    })

    test('leaves the Notes on the row when only some of it moves, and copies them to the new row', async () => {
      await send(make(), { quantity: 2 })
      fake.rows(BOOK)[0][NOTES] = 'signed'
      await move('Short Box')
      expect(notesIn('Collection')).toEqual(['signed'])
      expect(notesIn('Short Box')).toEqual(['signed'])
    })

    test('does not repeat Notes the destination already has', async () => {
      await send(make())
      fake.rows(BOOK)[0][NOTES] = 'signed'
      await move('Short Box')
      await send(make())
      fake.rows(BOOK)[0][NOTES] = 'signed'
      await make().transfer(
        { id: 't3', sheetId: BOOK, from: 'Short Box', to: 'Collection', moves: [{ from: 'Short Box', to: 'Collection', key: '100|normal|NM|en', quantity: 1, seen: 1 }] },
        signal(),
      )
      expect(notesIn('Collection')).toEqual(['signed'])
    })

    test('refuses to delete a row’s Notes when the destination has nowhere to keep them', async () => {
      await send(make())
      fake.rows(BOOK)[0][NOTES] = 'signed'
      fake.put(BOOK, 'Old Box', [[...COLLECTION_COLUMNS, 'My own notes']])
      const reply = await move('Old Box')
      expect(reply).toMatchObject({ type: 'rejected', code: 'notes_lost' })
      expect(fake.rows(BOOK)).toHaveLength(1)
      expect(fake.rows(BOOK, 'Old Box')).toHaveLength(0)
    })

    test('gives an older deck its headings first', async () => {
      await send(make())
      fake.put(BOOK, 'Old Box', [[...COLLECTION_COLUMNS]])
      expect(await move('Old Box')).toMatchObject({ type: 'ok' })
      expect(fake.tab(BOOK, 'Old Box')!.rows[0]).toEqual(DECK_COLUMNS)
      expect(fake.tab(BOOK, 'Old Box')!.columns).toBe(DECK_COLUMNS.length)
      expect(fake.rows(BOOK, 'Old Box')[0][EXTRA_AT + 1 + original.columns.indexOf('Writers')]).toBe('Writer of 100')
    })
  })
})
