import { beforeEach, describe, expect, test, vi } from 'vitest'
import { FakeSheetsApi } from '../../test/fakeSheetsApi.ts'
import { payload } from '../../test/fixtures.ts'
import type { EntryPayload, Reply, TransferRequest } from '../sheets/transport.ts'
import type { TransferMove } from '../transfer.ts'
import { COLLECTION_COLUMNS, createSheetsApi, DECK_COLUMNS } from './sheetsApi.ts'
import { sheetInstant, sheetSerial } from './sheetTime.ts'

const BOOK = 'sheet-1'
const NAME = 0
const QTY = 9
const PRICE = 10
const ADDED = 14
const UPDATED = 15
const KEY = 16
const NOW = new Date('2026-11-29T05:20:49Z')

let fake: FakeSheetsApi
let token: string | null
let unauthorized: ReturnType<typeof vi.fn<() => void>>
let clock: Date
let n = 0

function make(options: { fetch?: typeof fetch } = {}) {
  return createSheetsApi({
    getToken: () => token,
    onUnauthorized: unauthorized,
    fetch: options.fetch ?? fake.fetch,
    now: () => clock,
  })
}
const signal = () => new AbortController().signal
const send = (
  api: ReturnType<typeof make>,
  entry: Partial<EntryPayload> = {},
  op: 'add' | 'adjust' = 'add',
  id = `id-${++n}`,
  retry = false,
  undoOf?: string,
) => api.transport({ id, op, entry: payload({ sheetId: BOOK, ...entry }), retry, undoOf }, signal())

beforeEach(() => {
  fake = new FakeSheetsApi()
  token = fake.token
  unauthorized = vi.fn<() => void>()
  clock = NOW
  fake.addBook(BOOK, 'Tim MTG Collection', [])
})

describe('a game without extra columns', () => {
  test('keeps the 17 columns, and every range ends at Q', async () => {
    expect(DECK_COLUMNS).toEqual(COLLECTION_COLUMNS)
    expect(COLLECTION_COLUMNS).toHaveLength(17)
    const api = make()
    await send(api, { quantity: 1 })
    await api.readDeck(BOOK, 'Collection', signal())
    expect(fake.tab(BOOK, 'Collection')!.rows[0]).toHaveLength(17)
    expect(fake.rows(BOOK)[0]).toHaveLength(17)
    // No wider than Google makes it, and nothing asked to widen it.
    expect(fake.tab(BOOK, 'Collection')!.columns).toBe(26)
    expect(fake.requests.some((r) => JSON.stringify(r.body).includes('appendDimension'))).toBe(false)
    const ranges = fake.requests.flatMap((r) => r.url.searchParams.getAll('ranges')).filter((r) => r.includes('!A1:') && !r.endsWith(':I1'))
    expect(ranges.length).toBeGreaterThan(0)
    expect(ranges.every((r) => /!A1:Q1?$/.test(r))).toBe(true)
  })
})

describe('saving', () => {
  test('makes the tabs, writes the header, and appends the row and its log entry', async () => {
    const api = make()
    expect(await send(api, { quantity: 2 })).toEqual({ type: 'ok', action: 'appended', quantity: 2 })

    const tab = fake.tab(BOOK, 'Collection')!
    expect(tab.rows[0]).toEqual(COLLECTION_COLUMNS)
    expect(tab.frozen).toBe(1)
    expect(tab.hidden).toEqual([KEY])
    const [row] = fake.rows(BOOK)
    expect(row.slice(0, 12)).toEqual([
      'Lightning Bolt', 'Card', '', 'm10', 'Magic 2010', '146', 'nonfoil', 'NM', 'en', 2, 2.08, 'abc',
    ])
    expect(row[KEY]).toBe('abc|nonfoil|NM|en')

    const log = fake.tab(BOOK, 'Log')!
    expect(log.rows[0]).toEqual(['ID', 'Time', 'Operation', 'Entry', 'Key', 'Before', 'After', 'Status', 'Result'])
    expect(log.frozen).toBe(1)
    const [entry] = fake.logRows(BOOK)
    expect(entry[2]).toBe('add')
    // The sheet itself isn't part of the logged entry.
    expect(JSON.parse(entry[3] as string)).not.toHaveProperty('sheetId')
    expect(entry.slice(5)).toEqual([0, 2, 'done', '{"ok":true,"action":"appended","quantity":2}'])
  })

  test('adding the same card again makes a row of its own, with its own quantity, price and date', async () => {
    const api = make()
    await send(api, { quantity: 1, priceUsd: '1.00' })
    clock = new Date(NOW.getTime() + 3600_000)
    // The reply counts the deck's copies, over both rows.
    expect(await send(api, { quantity: 3, priceUsd: '1.50' })).toEqual({
      type: 'ok', action: 'appended', quantity: 4,
    })
    const [first, second] = fake.rows(BOOK)
    expect(fake.rows(BOOK)).toHaveLength(2)
    expect([first[QTY], first[PRICE], second[QTY], second[PRICE]]).toEqual([1, 1, 3, 1.5])
    expect(second[KEY]).toBe(first[KEY])
    expect(first[UPDATED]).toBe(first[ADDED])
    expect(second[ADDED]).toBeCloseTo((first[ADDED] as number) + 1 / 24, 5)
    expect(fake.logRows(BOOK)[1].slice(5, 7)).toEqual([1, 4])
  })

  describe('undoing one of several adds of a card', () => {
    const undo = (api: ReturnType<typeof make>, undoOf: string, quantity = 1, id = `undo-${undoOf}`) =>
      send(api, { quantity: -quantity }, 'adjust', id, false, undoOf)
    const later = (hours: number) => (clock = new Date(NOW.getTime() + hours * 3600_000))
    const added = () => fake.rows(BOOK).map((r) => Math.round(((r[ADDED] as number) - sheetSerial(NOW, 'America/Phoenix')) * 24))

    test('takes away the row that add made, whichever it is', async () => {
      const api = make()
      for (const [i, id] of ['a', 'b', 'c'].entries()) {
        later(i)
        await send(api, {}, 'add', id)
      }
      later(5)
      expect(await undo(api, 'b')).toEqual({ type: 'ok', action: 'deleted', quantity: 2 })
      expect(added()).toEqual([0, 2])
      expect(await undo(api, 'a')).toEqual({ type: 'ok', action: 'deleted', quantity: 1 })
      expect(added()).toEqual([2])
    })

    test('of two made in the same second, takes the one with its quantity', async () => {
      const api = make()
      await send(api, { quantity: 3 }, 'add', 'a')
      await send(api, { quantity: 1 }, 'add', 'b')
      expect(await undo(api, 'b')).toMatchObject({ type: 'ok', quantity: 3 })
      expect(fake.rows(BOOK).map((r) => r[QTY])).toEqual([3])
    })

    test('leaves the card’s other rows alone when its own is gone', async () => {
      const api = make()
      await send(api, {}, 'add', 'a')
      later(1)
      await send(api, {}, 'add', 'b')
      fake.tab(BOOK, 'Collection')!.rows.pop()
      expect(await undo(api, 'b')).toMatchObject({ type: 'rejected', code: 'missing_row' })
      expect(added()).toEqual([0])
    })

    test('an add from when copies shared a row is taken from a row with enough', async () => {
      const api = make()
      await send(api, { quantity: 4 }, 'add', 'a')
      later(1)
      await send(api, { quantity: 2 }, 'add', 'old')
      // As the app used to do it.
      const rows = fake.tab(BOOK, 'Collection')!.rows
      rows.pop()
      rows[1][QTY] = 6
      fake.tab(BOOK, 'Log')!.rows[2][8] = '{"ok":true,"action":"merged","quantity":6}'
      expect(await undo(api, 'old', 2)).toEqual({ type: 'ok', action: 'adjusted', quantity: 4 })
      expect(fake.rows(BOOK).map((r) => r[QTY])).toEqual([4])
    })
  })

  test('a different finish, condition, language or deck is its own row', async () => {
    const api = make()
    await send(api)
    await send(api, { finish: 'foil' })
    await send(api, { condition: 'LP' })
    await send(api, { language: 'ja' })
    await send(api, { deck: 'Burn' })
    expect(fake.rows(BOOK)).toHaveLength(4)
    expect(fake.rows(BOOK, 'Burn')).toHaveLength(1)
    expect(fake.tab(BOOK, 'Burn')!.rows[0]).toEqual(COLLECTION_COLUMNS)
  })

  test('an undo subtracts, and the row goes at zero', async () => {
    const api = make()
    await send(api, { quantity: 3 })
    expect(await send(api, { quantity: -1 }, 'adjust')).toEqual({ type: 'ok', action: 'adjusted', quantity: 2 })
    expect(fake.rows(BOOK)[0][QTY]).toBe(2)
    expect(await send(api, { quantity: -2 }, 'adjust')).toEqual({ type: 'ok', action: 'deleted', quantity: 0 })
    expect(fake.rows(BOOK)).toHaveLength(0)
    expect(fake.logRows(BOOK)).toHaveLength(3)
  })

  test('an adjustment for a missing row is rejected, and the same id gets the same answer', async () => {
    const api = make()
    const first = await send(api, { quantity: -1 }, 'adjust', 'x')
    expect(first).toMatchObject({ type: 'rejected', code: 'missing_row' })
    expect(await send(api, { quantity: -1 }, 'adjust', 'x')).toEqual(first)
    expect(fake.logRows(BOOK)).toHaveLength(1)
  })

  test('a result the Log can’t show is checked by hand', async () => {
    const api = make()
    await send(api, { quantity: 2 }, 'add', 'garbled')
    fake.tab(BOOK, 'Log')!.rows[1][8] = '<html>'
    expect(await send(api, { quantity: 2 }, 'add', 'garbled')).toEqual({ type: 'needs_check' })
    expect(fake.rows(BOOK)[0][QTY]).toBe(2)
  })

  test("a repeated id isn't applied twice", async () => {
    const api = make()
    const first = await send(api, { quantity: 2 }, 'add', 'same')
    const again = await send(api, { quantity: 2 }, 'add', 'same')
    expect(again).toEqual(first)
    expect(fake.rows(BOOK)[0][QTY]).toBe(2)
    expect(fake.logRows(BOOK)).toHaveLength(1)
  })

  test('a lost reply is safe to retry', async () => {
    const api = make()
    await send(api, { quantity: 4 })
    fake.loseNextBatchReply = true
    const lost = await send(api, { quantity: 2 }, 'add', 'retry-me')
    expect(lost).toMatchObject({ type: 'temporary' })
    // It really was applied, and the retry finds that out.
    expect(fake.rows(BOOK).map((r) => r[QTY])).toEqual([4, 2])
    expect(await send(api, { quantity: 2 }, 'add', 'retry-me')).toEqual({
      type: 'ok', action: 'appended', quantity: 6,
    })
    expect(fake.rows(BOOK).map((r) => r[QTY])).toEqual([4, 2])
  })

  test('names that look like formulas stay text', async () => {
    const api = make()
    await send(api, { name: '+2 Mace', collectorNumber: '1' })
    const tab = fake.tab(BOOK, 'Collection')!
    expect(tab.rows[1][NAME]).toBe('+2 Mace')
    expect(tab.formats['1:0']).toBe('TEXT')
    expect(tab.rows[1][5]).toBe('1')
    // Numbers and dates keep their own formats.
    expect(tab.formats['1:9']).toBeUndefined()
    expect(tab.formats['1:14']).toBe('DATE_TIME')
  })

  test('a blank price leaves the cell empty, and an add leaves the other rows’ prices alone', async () => {
    const api = make()
    await send(api, { priceUsd: '' })
    expect(fake.rows(BOOK)[0][PRICE]).toBeNull()
    await send(api, { priceUsd: '3.00' })
    expect(fake.rows(BOOK).map((r) => r[PRICE])).toEqual([null, 3])
  })

  test('dates are written as the clock reads in the sheet’s time zone', async () => {
    await send(make())
    // 10:20:49 PM on 11/28/2026 in Phoenix, which is UTC−7 all year.
    expect(fake.rows(BOOK)[0][14]).toBeCloseTo(46354.931123, 5)
    expect(sheetSerial(NOW, 'America/Phoenix')).toBeCloseTo(46354.931123, 5)
    expect(sheetSerial(NOW, 'UTC')).toBeCloseTo(46355.222789, 5)
    // An unknown zone falls back to UTC rather than failing the save.
    expect(sheetSerial(NOW, 'Nowhere/Land')).toBeCloseTo(46355.222789, 5)
  })

  test.each([
    ['America/Phoenix', 'MST'],
    // What a sheet made by the app is set to.
    ['Etc/GMT', 'UTC'],
    ['Nowhere/Land', 'UTC'],
  ])('every time written to a %s sheet says %s', async (timeZone, zone) => {
    fake.addBook(BOOK, 'Test sheet', [], timeZone)
    const api = make()
    await send(api)
    await send(api)
    const pattern = `m/d/yyyy h:mm:ss "${zone}"`
    const deck = fake.tab(BOOK, 'Collection')!.patterns
    const log = fake.tab(BOOK, 'Log')!.patterns
    // First Added, Last Updated, and each Log row's Time.
    expect([deck['1:14'], deck['1:15'], log['1:1'], log['2:1']]).toEqual([pattern, pattern, pattern, pattern])
  })

  test('tab names match without regard to case, and quote marks are handled', async () => {
    fake.addBook('other', 'Other', ['Collection', 'Log', "Mom's Deck"])
    const api = make()
    const at = (entry: Partial<EntryPayload>) => send(api, { sheetId: 'other', ...entry })
    await at({ deck: "Mom's Deck" })
    await at({ deck: "mom's deck" })
    expect(fake.rows('other', "Mom's Deck")).toHaveLength(2)
    expect(fake.books.get('other')!.tabs.map((t) => t.title)).toEqual(['Collection', 'Log', "Mom's Deck"])
  })

  test('writes into an empty Collection tab made with the sheet, adding its header', async () => {
    const created = await make().createSpreadsheet('Henry MTG Collection')
    expect(created).toEqual({ id: 'new-1', name: 'Henry MTG Collection' })
    expect(fake.books.get(created.id)!.tabs.map((t) => t.title)).toEqual(['Collection', 'Log'])
    const reply = await make().transport(
      { id: 'henry-1', op: 'add', entry: payload({ sheetId: created.id }) },
      signal(),
    )
    expect(reply).toMatchObject({ type: 'ok', action: 'appended' })
    expect(fake.tab(created.id, 'Collection')!.rows[0]).toEqual(COLLECTION_COLUMNS)
    expect(fake.tab(created.id, 'Collection')!.hidden).toEqual([KEY])
    expect(fake.tab(created.id, 'Log')!.rows[0][0]).toBe('ID')
  })

  test('a Collection tab that holds something else is never written into', async () => {
    fake.addBook('other', 'Other')
    fake.put('other', 'Collection', [['Card', 'Owned'], ['Bolt', 1]])
    const reply = await send(make(), { sheetId: 'other' })
    expect(reply).toMatchObject({ type: 'rejected', code: 'not_a_deck', message: expect.stringContaining('Rename') })
    expect(fake.tab('other', 'Collection')!.rows).toEqual([['Card', 'Owned'], ['Bolt', 1]])
    expect(fake.logRows('other')).toHaveLength(0)
  })

  test('another game’s collection is never written into, read or listed', async () => {
    const theirs = COLLECTION_COLUMNS.map((name) => name.replace('Scryfall', 'TCGplayer'))
    fake.addBook('other', 'Other', ['Collection', 'Log', 'Charizard'])
    fake.put('other', 'Collection', [theirs])
    fake.put('other', 'Charizard', [theirs])
    expect(await send(make(), { sheetId: 'other' })).toMatchObject({ type: 'rejected', code: 'not_a_deck' })
    expect(fake.tab('other', 'Collection')!.rows).toEqual([theirs])
    expect(await make().readDeck('other', 'Charizard', signal())).toMatchObject({ type: 'not_a_deck' })
    expect(await make().listDecks('other', signal())).toEqual({ type: 'ok', decks: ['Collection'] })
  })

  test('a Log tab that holds something else holds the sheet’s entries, and is left alone', async () => {
    fake.addBook('other', 'Other')
    fake.put('other', 'Log', [['Date', 'Note'], ['Monday', 'Pauper night']])
    const reply = await send(make(), { sheetId: 'other' })
    expect(reply).toMatchObject({ type: 'blocked', message: expect.stringContaining('“Log” holds something else') })
    expect(fake.tab('other', 'Log')!.rows).toEqual([['Date', 'Note'], ['Monday', 'Pauper night']])
    expect(fake.rows('other')).toHaveLength(0)
  })

  test('a tab that holds something else is never written into', async () => {
    fake.addBook('other', 'Other', ['Collection', 'Log', 'Budget'])
    fake.put('other', 'Budget', [['Month', 'Spent'], ['Jan', 40]])
    const reply = await send(make(), { sheetId: 'other', deck: 'Budget' })
    expect(reply).toMatchObject({ type: 'rejected', code: 'not_a_deck' })
    expect(fake.tab('other', 'Budget')!.rows).toEqual([['Month', 'Spent'], ['Jan', 40]])
    expect(fake.logRows('other')).toHaveLength(0)
  })

  test('an entry without a sheet is rejected without contacting Google', async () => {
    const reply = await make().transport({ id: 'a', op: 'add', entry: payload({ sheetId: '' }) }, signal())
    expect(reply).toMatchObject({ type: 'rejected', code: 'no_sheet' })
    expect(fake.requests).toHaveLength(0)
  })

  test('each sheet is its own: the same card in two sheets', async () => {
    fake.addBook('henry', 'Henry MTG Collection', [])
    const api = make()
    await send(api, { quantity: 2 })
    await send(api, { sheetId: 'henry', quantity: 5 })
    expect(fake.rows(BOOK)[0][QTY]).toBe(2)
    expect(fake.rows('henry')[0][QTY]).toBe(5)
  })

  test('uses few requests: the tab list is reused, an add is a read and a write, a changed row adds a check', async () => {
    const api = make()
    await send(api)
    fake.requests.length = 0
    await send(api, { quantity: 2 })
    await send(api, { quantity: -1 }, 'adjust')
    expect(fake.requests.map((r) => `${r.method} ${r.url.pathname.split('/').pop()}`)).toEqual([
      'GET values:batchGet', 'POST ' + BOOK + ':batchUpdate',
      'GET values:batchGet', 'POST ' + BOOK + ':batchUpdate', 'GET values:batchGet',
    ])
  })
})

describe('changes made in the sheet while saving', () => {
  /** Swaps the first two cards, as sorting the tab might. */
  const sortTab = () => {
    const rows = fake.tab(BOOK, 'Collection')!.rows
    ;[rows[1], rows[2]] = [rows[2], rows[1]]
  }
  const name = (row: (string | number | null)[]) => row[NAME]

  test('a change that landed on another card’s row says what to check', async () => {
    const api = make()
    await send(api, { name: 'Moopsy', cardId: 'moopsy', quantity: 3 })
    await send(api, { name: 'Haunted Dead', cardId: 'haunted' })
    fake.beforeNextBatch = sortTab
    const reply = await send(api, { name: 'Moopsy', cardId: 'moopsy', quantity: -1 }, 'adjust')
    expect(reply).toMatchObject({ type: 'needs_check', message: expect.stringContaining('Check Moopsy') })
    expect(reply).toMatchObject({ message: expect.stringContaining('changed') })
    // Haunted Dead's row was changed instead, which is why it needs a look.
    expect(fake.rows(BOOK).map((r) => [name(r), r[QTY]])).toEqual([['Haunted Dead', 2], ['Moopsy', 3]])
  })

  test('a delete that landed on another card’s row says what to check', async () => {
    const api = make()
    await send(api, { name: 'Moopsy', cardId: 'moopsy' })
    await send(api, { name: 'Haunted Dead', cardId: 'haunted' })
    fake.beforeNextBatch = sortTab
    const reply = await send(api, { name: 'Moopsy', cardId: 'moopsy', quantity: -1 }, 'adjust')
    expect(reply).toMatchObject({ type: 'needs_check', message: expect.stringContaining('deleted') })
  })

  test('deleting one of two rows of the same card is no false alarm', async () => {
    const api = make()
    await send(api, { quantity: 1 })
    const rows = fake.tab(BOOK, 'Collection')!.rows
    rows.push([...rows[1]])
    expect(await send(api, { quantity: -1 }, 'adjust')).toMatchObject({ type: 'ok', action: 'deleted' })
    expect(fake.rows(BOOK)).toHaveLength(1)
  })

  test('a retry that finds its first attempt landed meanwhile says it may be saved twice', async () => {
    const api = make()
    await send(api, { quantity: 4 })
    fake.beforeNextBatch = () => {
      // The first attempt, applied late at Google.
      fake.tab(BOOK, 'Log')!.rows.push(['late', 'time', 'add', '{}', 'k', 4, 5, 'done', '{}'])
    }
    const reply = await send(api, { quantity: 1 }, 'add', 'late', true)
    expect(reply).toMatchObject({ type: 'needs_check', message: expect.stringContaining('saved twice') })
  })

  test('if the check can’t be made, the save still counts', async () => {
    await send(make(), { quantity: 4 })
    let reads = 0
    const checkFails = make({
      fetch: (input, init) => {
        if (String(input).includes('values:batchGet') && ++reads === 2) throw new TypeError('Failed to fetch')
        return fake.fetch(input, init)
      },
    })
    expect(await send(checkFails, { quantity: -1 }, 'adjust')).toEqual({ type: 'ok', action: 'adjusted', quantity: 3 })
    expect(reads).toBe(2)
  })
})

describe('failures', () => {
  const kinds = (reply: Reply) => reply.type
  test('no token means signed out, without a request', async () => {
    token = null
    expect(await send(make())).toEqual({ type: 'bad_token' })
    expect(fake.requests).toHaveLength(0)
  })

  test('a token Google refuses means signed out, and tells the sign-in', async () => {
    fake.token = 'something-else'
    expect(await send(make())).toEqual({ type: 'bad_token' })
    expect(unauthorized).toHaveBeenCalledTimes(1)
  })

  test.each([403, 404])('%s means this app can’t open the sheet: its entries wait', async (status) => {
    fake.failNext = [status]
    const reply = await send(make())
    expect(reply).toMatchObject({ type: 'blocked', message: expect.stringContaining('can’t open the sheet') })
  })

  test('a sheet Google doesn’t know holds its entries too', async () => {
    expect(await send(make(), { sheetId: 'nope' })).toMatchObject({ type: 'blocked' })
  })

  test('429 and 5xx are temporary; before the write they are known not to have written', async () => {
    fake.failNext = [429]
    expect(await send(make())).toMatchObject({ type: 'temporary', notWritten: true })
    fake.failNext = [503]
    expect(await send(make())).toMatchObject({ type: 'temporary', notWritten: true })
    expect(fake.rows(BOOK)).toHaveLength(0)
  })

  test('a 5xx on the write itself may have written', async () => {
    const api = make()
    await send(api)
    // The read passes, the write gets a 503.
    let calls = 0
    const flaky = createSheetsApi({
      getToken: () => token,
      now: () => clock,
      fetch: (input, init) => {
        const url = String(input)
        if (init?.method === 'POST' && url.endsWith(':batchUpdate') && ++calls === 1) {
          return Promise.resolve(new Response('{}', { status: 503 }))
        }
        return fake.fetch(input, init)
      },
    })
    const reply = await send(flaky, { quantity: 2 })
    expect(kinds(reply)).toBe('temporary')
    expect(reply).not.toHaveProperty('notWritten')
  })

  test('a rate-limit 403 is temporary, not a lost-access error', async () => {
    const limited: typeof fetch = async () =>
      new Response(JSON.stringify({ error: { code: 403, message: 'Quota', errors: [{ reason: 'rateLimitExceeded' }] } }), { status: 403 })
    expect(await send(make({ fetch: limited }))).toMatchObject({ type: 'temporary' })
  })

  test('network errors are temporary', async () => {
    const down: typeof fetch = async () => {
      throw new TypeError('Failed to fetch')
    }
    expect(await send(make({ fetch: down }))).toMatchObject({ type: 'temporary', message: 'Network error: Failed to fetch' })
  })

  test('an aborted request reads as a timeout, which wrote nothing if it was still reading', async () => {
    const aborted: typeof fetch = async () => {
      throw new DOMException('Aborted', 'AbortError')
    }
    expect(await send(make({ fetch: aborted }))).toEqual({ type: 'temporary', message: 'Timed out', notWritten: true })
  })

  test('no answer to the write means it may still be running', async () => {
    await send(make())
    const writeHangs = make({
      fetch: (input, init) => {
        if (init?.method === 'POST') throw new DOMException('Aborted', 'AbortError')
        return fake.fetch(input, init)
      },
    })
    expect(await send(writeHangs, { quantity: 2 })).toEqual({ type: 'temporary', message: 'Timed out', unanswered: true })
  })

  test('a tab deleted since the list was read is retried with a fresh list', async () => {
    const api = make()
    await send(api, { deck: 'Burn' })
    fake.books.get(BOOK)!.tabs = fake.books.get(BOOK)!.tabs.filter((t) => t.title !== 'Burn')
    // The cached tab list still has it, so reading it fails.
    expect(await send(api, { deck: 'Burn' })).toMatchObject({ type: 'temporary', notWritten: true })
    // The retry reads the list again, finds the tab gone, and makes it.
    expect(await send(api, { deck: 'Burn' })).toMatchObject({ type: 'ok', action: 'appended' })
    expect(fake.rows(BOOK, 'Burn')).toHaveLength(1)
  })

  test('a batch that fails changes nothing', async () => {
    const api = make()
    await send(api)
    const before = structuredClone(fake.books.get(BOOK))
    // Deleting a tab after the list was cached makes the write's sheet id invalid.
    fake.books.get(BOOK)!.tabs.find((t) => t.title === 'Log')!.sheetId = 99
    await send(api, { quantity: 2 })
    expect(fake.books.get(BOOK)!.tabs.find((t) => t.title === 'Collection')!.rows).toEqual(
      before!.tabs.find((t) => t.title === 'Collection')!.rows,
    )
  })
})

describe('listing decks', () => {
  test('lists Collection first, then only tabs with the app’s header', async () => {
    fake.addBook('other', 'Other', ['Collection', 'Log', 'Burn', 'Budget', 'Empty', ' Padded '])
    fake.put('other', 'Burn', [COLLECTION_COLUMNS])
    fake.put('other', 'Budget', [['Month', 'Spent']])
    fake.put('other', 'Collection', [COLLECTION_COLUMNS])
    expect(await make().listDecks('other', signal())).toEqual({ type: 'ok', decks: ['Collection', 'Burn'] })
  })

  test('Collection is listed even if the sheet has no such tab', async () => {
    fake.addBook('other', 'Other', ['Log'])
    expect(await make().listDecks('other', signal())).toEqual({ type: 'ok', decks: ['Collection'] })
  })

  test('answers for a sheet that is signed out, gone, or unreachable', async () => {
    token = null
    expect(await make().listDecks(BOOK, signal())).toEqual({ type: 'bad_token' })
    token = fake.token
    expect(await make().listDecks('nope', signal())).toMatchObject({ type: 'temporary' })
    fake.failNext = [503]
    expect(await make().listDecks(BOOK, signal())).toMatchObject({ type: 'temporary', message: 'HTTP 503' })
  })

  test('looks at many tabs in a few requests', async () => {
    const names = Array.from({ length: 45 }, (_, i) => `Deck ${i}`)
    fake.addBook('many', 'Many', ['Log', ...names])
    for (const name of names) fake.put('many', name, [COLLECTION_COLUMNS])
    const reply = await make().listDecks('many', signal())
    expect(reply.type === 'ok' && reply.decks).toHaveLength(46)
    expect(fake.count('GET', /values:batchGet/)).toBe(3)
  })
})

describe('reading a deck', () => {
  const row = (name: string, quantity: number | string, key: string, extra: (string | number | null)[] = []) => [
    name, 'Card', '', 'm10', 'Magic 2010', '146', 'foil', 'LP', 'ja', quantity, 2.5, 'abc',
    'https://scryfall.com/card/m10/146', 'https://img/n.jpg', 46000.5, 46001.25, key, ...extra,
  ]

  test('lists the rows with cards, in sheet order, with their row numbers', async () => {
    fake.addBook('deck', 'Deck', ['Collection', 'Log', 'Burn'])
    fake.put('deck', 'Burn', [
      COLLECTION_COLUMNS,
      row('Lightning Bolt', 4, 'abc|foil|LP|ja'),
      [],
      row('Shock', 0, 'def|nonfoil|NM|en'),
      row('No key', 2, ''),
      row('Boltwave', 1, 'ghi|nonfoil|NM|en'),
    ])
    const reply = await make().readDeck('deck', 'burn', signal())
    expect(reply.type === 'ok' && reply.deck).toBe('Burn')
    expect(reply.type === 'ok' && reply.rows.map((r) => [r.row, r.name, r.quantity])).toEqual([
      [2, 'Lightning Bolt', 4],
      [6, 'Boltwave', 1],
    ])
    expect(reply.type === 'ok' && reply.rows[0]).toEqual({
      row: 2, key: 'abc|foil|LP|ja', name: 'Lightning Bolt', kind: 'Card', details: '', set: 'm10',
      setName: 'Magic 2010', collectorNumber: '146', finish: 'foil', condition: 'LP', language: 'ja',
      quantity: 4, priceUsd: '2.5', cardId: 'abc', cardUrl: 'https://scryfall.com/card/m10/146',
      imageUrl: 'https://img/n.jpg', firstAdded: Date.UTC(2025, 11, 9, 19), lastUpdated: 46001.25,
    })
  })

  test('a deck with no tab yet, or an empty tab, has no rows', async () => {
    fake.addBook('deck', 'Deck', ['Collection', 'Log'])
    expect(await make().readDeck('deck', 'New one', signal())).toEqual({ type: 'ok', deck: 'New one', rows: [] })
    expect(await make().readDeck('deck', 'Collection', signal())).toEqual({ type: 'ok', deck: 'Collection', rows: [] })
  })

  test('a tab with other data is not a deck', async () => {
    fake.addBook('deck', 'Deck', ['Collection', 'Budget'])
    fake.put('deck', 'Budget', [['Month', 'Spent'], ['May', 20]])
    expect(await make().readDeck('deck', 'Budget', signal())).toMatchObject({ type: 'not_a_deck' })
  })

  test('answers for a sheet that is signed out, gone, or unreachable', async () => {
    token = null
    expect(await make().readDeck(BOOK, 'Collection', signal())).toEqual({ type: 'bad_token' })
    token = fake.token
    expect(await make().readDeck('nope', 'Collection', signal())).toMatchObject({ type: 'temporary' })
    fake.failNext = [503]
    expect(await make().readDeck(BOOK, 'Collection', signal())).toMatchObject({ type: 'temporary', message: 'HTTP 503' })
  })

  test('only reads', async () => {
    fake.addBook('deck', 'Deck', ['Collection'])
    fake.put('deck', 'Collection', [COLLECTION_COLUMNS, row('Lightning Bolt', 4, 'abc|foil|LP|ja')])
    await make().readDeck('deck', 'Collection', signal())
    expect(fake.requests.every((r) => r.method === 'GET')).toBe(true)
  })
})

describe('deck descriptions', () => {
  const header = COLLECTION_COLUMNS
  beforeEach(() => {
    fake.addBook('deck', 'Deck sheet', ['Burn', 'Tim’s deck', "Henry's deck"])
    fake.put('deck', 'Burn', [header])
  })

  test('is empty until written, then read back, replaced and removed', async () => {
    const { descriptions } = make()
    expect(await descriptions.read('deck', 'burn', signal())).toEqual({ type: 'ok', description: '' })

    const first = 'Black-Red Removal · Standard.\nFinish with big threats.'
    expect(await descriptions.write('deck', 'Burn', first, signal())).toEqual({ type: 'ok', description: first })
    expect(fake.note('deck', 'Burn')).toBe(first)
    expect(await descriptions.read('deck', 'Burn', signal())).toEqual({ type: 'ok', description: first })

    await descriptions.write('deck', 'Burn', 'Shorter', signal())
    expect(fake.note('deck', 'Burn')).toBe('Shorter')
    await descriptions.write('deck', 'Burn', '', signal())
    expect(fake.note('deck', 'Burn')).toBeUndefined()
    // Only the note changed: the header is as it was.
    expect(fake.tab('deck', 'Burn')!.rows).toEqual([header])
  })

  test('quotes a tab name with an apostrophe', async () => {
    const { descriptions } = make()
    await descriptions.write('deck', "Henry's deck", 'Night Shift', signal())
    expect(await descriptions.read('deck', "Henry's deck", signal())).toEqual({ type: 'ok', description: 'Night Shift' })
  })

  test('a new deck reads as empty, and its first description makes its tab', async () => {
    const { descriptions, listDecks } = make()
    expect(await descriptions.read('deck', 'New one', signal())).toEqual({ type: 'ok', description: '' })
    // Removing nothing makes nothing.
    await descriptions.write('deck', 'New one', '', signal())
    expect(fake.tab('deck', 'New one')).toBeUndefined()

    expect(await descriptions.write('deck', 'New one', 'Ramp', signal())).toEqual({ type: 'ok', description: 'Ramp' })
    const tab = fake.tab('deck', 'New one')!
    expect(tab.rows).toEqual([header])
    expect(tab.hidden).toEqual([KEY])
    expect(fake.note('deck', 'New one')).toBe('Ramp')
    expect(await listDecks('deck', signal())).toEqual({ type: 'ok', decks: ['Collection', 'Burn', 'New one'] })
  })

  test('a tab holding something else is left alone', async () => {
    fake.put('deck', 'Burn', [['My budget']])
    expect(await make().descriptions.write('deck', 'Burn', 'Text', signal())).toMatchObject({ type: 'not_a_deck' })
    expect(fake.note('deck', 'Burn')).toBeUndefined()
  })

  test('an ended sign-in is reported and nothing is written', async () => {
    const { descriptions } = make()
    token = null
    expect(await descriptions.read('deck', 'Burn', signal())).toEqual({ type: 'bad_token' })
    expect(await descriptions.write('deck', 'Burn', 'Text', signal())).toEqual({ type: 'bad_token' })
    expect(fake.note('deck', 'Burn')).toBeUndefined()
  })
})

describe('creating a sheet', () => {
  test('makes a spreadsheet with the Collection and Log tabs', async () => {
    const sheet = await make().createSpreadsheet('Family cards')
    expect(fake.books.get(sheet.id)).toMatchObject({ title: 'Family cards' })
    expect(fake.books.get(sheet.id)!.tabs.map((t) => t.title)).toEqual(['Collection', 'Log'])
  })

  test('says why it failed', async () => {
    token = null
    await expect(make().createSpreadsheet('x')).rejects.toThrow(/sign-in expired/)
    token = fake.token
    fake.failNext = [403]
    await expect(make().createSpreadsheet('x')).rejects.toThrow(/can’t open/)
  })
})

describe('transferring', () => {
  const MOVES = 'moves'
  const card = (name: string, id: string, quantity: number, num = '1') => [
    name, 'Card', '', 'm10', 'Magic 2010', num, 'nonfoil', 'NM', 'en', quantity, 1.5, id,
    `https://scryfall.com/card/m10/${num}`, `https://img/${id}.jpg`, 46000, 46001, `${id}|nonfoil|NM|en`,
  ]
  const key = (id: string) => `${id}|nonfoil|NM|en`
  const transfer = (
    moves: Omit<TransferMove, 'from' | 'to'>[],
    extra: Partial<TransferRequest> = {},
    api = make(),
  ) =>
    api.transfer(
      {
        id: 't1',
        sheetId: MOVES,
        from: 'Box',
        to: 'Hit List',
        moves: moves.map((m) => ({ from: 'Box', to: 'Hit List', ...m })),
        ...extra,
      },
      signal(),
    )
  const quantities = (tab: string) => Object.fromEntries(fake.rows(MOVES, tab).map((r) => [r[0], r[QTY]]))

  beforeEach(() => {
    fake.addBook(MOVES, 'Tim MTG Collection', ['Box', 'Hit List', 'Log'])
    fake.put(MOVES, 'Box', [
      COLLECTION_COLUMNS,
      card('Bolt', 'bolt', 4, '146'),
      card('Shock', 'shock', 1, '50'),
      card('Opt', 'opt', 3, '60'),
    ])
    fake.put(MOVES, 'Hit List', [COLLECTION_COLUMNS, card('Shock', 'shock', 2, '50')])
  })

  test('moves cards in one batch: adds to a row with the same date, copies a new one, deletes an emptied one', async () => {
    expect(
      await transfer([
        { key: key('bolt'), quantity: 3, seen: 4 },
        { key: key('shock'), quantity: 1, seen: 1 },
      ]),
    ).toEqual({
      type: 'ok',
      moves: [
        { logId: 't1#1', key: key('bolt'), from: { before: 4, after: 1 }, to: { before: 0, after: 3 } },
        { logId: 't1#2', key: key('shock'), from: { before: 1, after: 0 }, to: { before: 2, after: 3 } },
      ],
    })
    expect(fake.count('POST', /:batchUpdate$/)).toBe(1)
    expect(quantities('Box')).toEqual({ Bolt: 1, Opt: 3 })
    expect(quantities('Hit List')).toEqual({ Shock: 3, Bolt: 3 })
    // The new row is a copy of the source row, with its own quantity and time.
    const bolt = fake.rows(MOVES, 'Hit List')[1]
    expect(bolt.slice(0, 9)).toEqual(['Bolt', 'Card', '', 'm10', 'Magic 2010', '146', 'nonfoil', 'NM', 'en'])
    expect([bolt[PRICE], bolt[14], bolt[KEY]]).toEqual([1.5, 46000, key('bolt')])
    expect(bolt[UPDATED]).toBeCloseTo(sheetSerial(NOW, 'America/Phoenix'))
  })

  describe('a card with several rows', () => {
    const dated = (quantity: number, added: number) => {
      const cells = card('Bolt', 'bolt', quantity, '146')
      cells[ADDED] = added
      return cells
    }
    const instant = (serial: number) => sheetInstant(serial, 'America/Phoenix')
    const rowsIn = (tab: string) => fake.rows(MOVES, tab).map((r) => [r[QTY], r[ADDED]])
    beforeEach(() => {
      fake.put(MOVES, 'Box', [COLLECTION_COLUMNS, dated(1, 46000), dated(1, 46010), dated(3, 46020)])
      fake.put(MOVES, 'Hit List', [COLLECTION_COLUMNS, dated(1, 45000)])
    })

    test('moves the row that was picked, which keeps its date beside the deck’s own copies', async () => {
      expect(await transfer([{ key: key('bolt'), quantity: 1, seen: 1, row: 3, added: instant(46010) }])).toEqual({
        type: 'ok',
        // Both decks' copies of the card, over all of its rows.
        moves: [{ logId: 't1#1', key: key('bolt'), from: { before: 5, after: 4 }, to: { before: 1, after: 2 } }],
      })
      expect(rowsIn('Box')).toEqual([[1, 46000], [3, 46020]])
      expect(rowsIn('Hit List')).toEqual([[1, 45000], [1, 46010]])
    })

    test('finds the row by its date after rows above it are gone', async () => {
      fake.tab(MOVES, 'Box')!.rows.splice(1, 1)
      expect(await transfer([{ key: key('bolt'), quantity: 1, seen: 1, row: 3, added: instant(46010) }])).toMatchObject({ type: 'ok' })
      expect(rowsIn('Box')).toEqual([[3, 46020]])
    })

    test('refuses when the picked row is gone, though the card has others', async () => {
      expect(await transfer([{ key: key('bolt'), quantity: 1, seen: 1, row: 3, added: instant(46015) }])).toMatchObject({
        type: 'rejected', code: 'missing_row',
      })
    })

    test('moves several of its rows at once, each to a row of its own', async () => {
      expect(
        await transfer([
          { key: key('bolt'), quantity: 1, seen: 1, row: 2, added: instant(46000) },
          { key: key('bolt'), quantity: 1, seen: 1, row: 3, added: instant(46010) },
          { key: key('bolt'), quantity: 2, seen: 3, row: 4, added: instant(46020) },
        ]),
      ).toMatchObject({ type: 'ok', moves: [{}, {}, { from: { before: 3, after: 1 }, to: { before: 3, after: 5 } }] })
      expect(rowsIn('Box')).toEqual([[1, 46020]])
      expect(rowsIn('Hit List')).toEqual([[1, 45000], [1, 46000], [1, 46010], [2, 46020]])
    })

    test('two rows with one date are both moved', async () => {
      fake.put(MOVES, 'Box', [COLLECTION_COLUMNS, dated(1, 46000), dated(1, 46000)])
      const both = [2, 3].map((row) => ({ key: key('bolt'), quantity: 1, seen: 1, row, added: instant(46000) }))
      expect(await transfer(both)).toMatchObject({ type: 'ok' })
      expect(rowsIn('Box')).toEqual([])
      expect(rowsIn('Hit List')).toEqual([[1, 45000], [1, 46000], [1, 46000]])
    })

    test('moving some copies back puts them in the row they came from', async () => {
      const api = make()
      const move = { key: key('bolt'), quantity: 2, added: instant(46020) }
      await transfer([{ ...move, seen: 3, row: 4 }], {}, api)
      expect(rowsIn('Hit List')).toEqual([[1, 45000], [2, 46020]])
      expect(await transfer([{ ...move, seen: 2 }], { id: 't2', from: 'Hit List', to: 'Box' }, api)).toMatchObject({ type: 'ok' })
      expect(rowsIn('Box')).toEqual([[1, 46000], [1, 46010], [3, 46020]])
      expect(rowsIn('Hit List')).toEqual([[1, 45000]])
    })
  })

  test('a copied row’s dates are each named for what the zone was then', async () => {
    fake.books.get(MOVES)!.timeZone = 'America/New_York'
    const bolt = card('Bolt', 'bolt', 2, '146')
    bolt[14] = sheetSerial(new Date('2026-07-15T12:00:00Z'), 'America/New_York')
    fake.put(MOVES, 'Box', [COLLECTION_COLUMNS, bolt])
    await transfer([{ key: key('bolt'), quantity: 1, seen: 2 }])
    // Added in summer and moved in winter. It's Hit List's third row.
    const { patterns } = fake.tab(MOVES, 'Hit List')!
    expect([patterns['2:14'], patterns['2:15']]).toEqual(['m/d/yyyy h:mm:ss "EDT"', 'm/d/yyyy h:mm:ss "EST"'])
  })

  test('writes one Log row per moved card, with the source deck’s quantities', async () => {
    await transfer([
      { key: key('bolt'), quantity: 3, seen: 4 },
      { key: key('opt'), quantity: 1, seen: 3 },
    ])
    const log = fake.logRows(MOVES)
    expect(log).toHaveLength(2)
    expect(log.map((r) => [r[0], r[2], r[4], r[5], r[6], r[7]])).toEqual([
      ['t1#1', 'transfer', key('bolt'), 4, 1, 'done'],
      ['t1#2', 'transfer', key('opt'), 3, 2, 'done'],
    ])
    expect(JSON.parse(log[0][3] as string)).toEqual({
      from: 'Box', to: 'Hit List', quantity: 3, name: 'Bolt', set: 'm10', collectorNumber: '146',
      finish: 'nonfoil', condition: 'NM', language: 'en',
    })
    expect(JSON.parse(log[0][8] as string)).toEqual({
      ok: true, action: 'transferred', from: { before: 4, after: 1 }, to: { before: 0, after: 3 },
    })
  })

  test('an undo says which move it undoes', async () => {
    await transfer([{ key: key('bolt'), quantity: 1, seen: 4 }], { id: 'u1', undoOf: 't0#2' })
    expect(JSON.parse(fake.logRows(MOVES)[0][3] as string)).toMatchObject({ undoOf: 't0#2' })
  })

  test('several moves of one card add up', async () => {
    const reply = await transfer([
      { key: key('bolt'), quantity: 1, seen: 4 },
      { key: key('bolt'), quantity: 2, seen: 4 },
    ])
    expect(reply).toMatchObject({
      moves: [
        { from: { before: 4, after: 3 }, to: { before: 0, after: 1 } },
        { from: { before: 3, after: 1 }, to: { before: 1, after: 3 } },
      ],
    })
    expect(quantities('Box')).toMatchObject({ Bolt: 1 })
    expect(quantities('Hit List')).toMatchObject({ Bolt: 3 })
  })

  test('deleting rows above an updated one isn’t mistaken for a moved row', async () => {
    expect(
      await transfer([
        { key: key('bolt'), quantity: 4, seen: 4 },
        { key: key('opt'), quantity: 1, seen: 3 },
      ]),
    ).toMatchObject({ type: 'ok' })
    expect(quantities('Box')).toEqual({ Shock: 1, Opt: 2 })
  })

  test.each([
    ['fewer cards than the dialog showed', { key: key('bolt'), quantity: 1, seen: 5 }, 'changed', /now has 4 of Bolt \(M10 #146\), not 5/],
    ['more than the row has', { key: key('bolt'), quantity: 5, seen: 4 }, 'changed', /now has 4/],
    ['a row that isn’t there', { key: key('nope'), quantity: 1, seen: 1 }, 'missing_row', /has no row/],
  ])('refuses %s, and writes nothing', async (_, move, code, message) => {
    expect(await transfer([move])).toEqual({ type: 'rejected', code, message: expect.stringMatching(message) })
    expect(fake.count('POST', /:batchUpdate$/)).toBe(0)
  })

  test('refuses a source deck that isn’t there, or a tab that isn’t a deck', async () => {
    expect(await transfer([{ key: key('bolt'), quantity: 1, seen: 4 }], { from: 'Gone' })).toMatchObject({
      type: 'rejected', code: 'not_a_deck',
    })
    fake.put(MOVES, 'Hit List', [['Month', 'Spent']])
    expect(await transfer([{ key: key('bolt'), quantity: 1, seen: 4 }])).toMatchObject({
      type: 'rejected', code: 'not_a_deck',
    })
    expect(fake.count('POST', /:batchUpdate$/)).toBe(0)
  })

  test('a deck with no tab yet gets one, with the header', async () => {
    const reply = await transfer([{ key: key('bolt'), quantity: 1, seen: 4 }], { to: 'Collection' })
    expect(reply).toMatchObject({ type: 'ok' })
    expect(fake.tab(MOVES, 'Collection')!.rows[0]).toEqual(COLLECTION_COLUMNS)
    expect(quantities('Collection')).toEqual({ Bolt: 1 })
  })

  test('a retry after a lost reply returns the first result and moves nothing twice', async () => {
    const api = make()
    fake.loseNextBatchReply = true
    expect(await transfer([{ key: key('bolt'), quantity: 3, seen: 4 }], {}, api)).toMatchObject({
      type: 'temporary', unanswered: true,
    })
    expect(await transfer([{ key: key('bolt'), quantity: 3, seen: 4 }], { retry: true }, api)).toEqual({
      type: 'ok',
      moves: [{ logId: 't1#1', key: key('bolt'), from: { before: 4, after: 1 }, to: { before: 0, after: 3 } }],
    })
    expect(quantities('Box')).toMatchObject({ Bolt: 1 })
    expect(fake.logRows(MOVES)).toHaveLength(1)
  })

  test('rows sorted while the transfer saves need a check', async () => {
    fake.beforeNextBatch = () => {
      const tab = fake.tab(MOVES, 'Box')!
      tab.rows = [tab.rows[0], ...tab.rows.slice(1).reverse()]
    }
    expect(await transfer([{ key: key('bolt'), quantity: 1, seen: 4 }])).toMatchObject({
      type: 'needs_check', message: expect.stringMatching(/Rows in “Box” moved/),
    })
  })

  test('a failure before writing says nothing was written', async () => {
    fake.failNext = [503]
    expect(await transfer([{ key: key('bolt'), quantity: 1, seen: 4 }])).toMatchObject({
      type: 'temporary', notWritten: true,
    })
  })
})
