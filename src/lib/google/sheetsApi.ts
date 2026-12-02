/**
 * Saves entries through the Google Sheets API, as the signed-in person. It does
 * what apps-script/Code.gs did, with the same sheet layout:
 *
 * - each deck is a tab, `Collection` is the default, and `Log` records every change;
 * - a row is matched by the hidden Key column, and an add to an existing row raises its quantity;
 * - an entry's id goes in `Log` in the same batch as its change. Google applies a batch
 *   all or nothing, so a retry that finds the id knows the change already happened.
 *
 * The queue sends one entry at a time, so nothing else writes between a read and its write.
 */
import { DEFAULT_DECK, MAX_DECK_NAME, validateDeckName } from '../decks.ts'
import { classifyReply } from '../sheets/transport.ts'
import type { DeckLister, DecksReply, EntryPayload, Reply, Transport } from '../sheets/transport.ts'
import type { PickedSheet } from './picker.ts'

const API = 'https://sheets.googleapis.com/v4/spreadsheets'
const LOG_SHEET = 'Log'
const BOOK_TTL_MS = 60_000
/** Ranges per request when checking tab headers, to keep the address short. */
const HEADER_CHUNK = 20

export const COLLECTION_COLUMNS = [
  'Name', 'Kind', 'Details', 'Set', 'Set Name', 'Collector #', 'Finish', 'Condition',
  'Language', 'Quantity', 'Price USD (each)', 'Scryfall ID', 'Scryfall URL', 'Image URL',
  'First Added', 'Last Updated', 'Key',
]
const LOG_COLUMNS = ['ID', 'Time', 'Operation', 'Entry', 'Key', 'Before', 'After', 'Status', 'Result']
/** 0-based column numbers. */
const COL = { quantity: 9, price: 10, updated: 15, key: 16 }
/** Columns that hold numbers or dates; the rest are text, so `+2 Mace` can't become a formula. */
const NUMBER_COLUMNS = [9, 10, 14, 15]

interface Tab {
  sheetId: number
  title: string
}

interface Book {
  title: string
  timeZone: string
  tabs: Tab[]
}

type Json = Record<string, unknown>

/** Thrown inside, and turned into a reply at the edge. */
class Failure extends Error {
  reply: Reply
  /** Google refused something that the cached tab list may explain. */
  stale: boolean
  constructor(reply: Reply, stale = false) {
    super('type' in reply && 'message' in reply ? reply.message : reply.type)
    this.reply = reply
    this.stale = stale
  }
}

export interface SheetsApiDeps {
  /** The access token, or null when there is none. */
  getToken: () => string | null
  /** Called when Google says the token is no good. */
  onUnauthorized?: () => void
  fetch?: typeof fetch
  now?: () => Date
}

export interface SheetsApi {
  transport: Transport
  listDecks: DeckLister
  /** A new spreadsheet with the Collection and Log tabs. Throws with a message you can show. */
  createSpreadsheet(title: string): Promise<PickedSheet>
}

const quote = (title: string) => `'${title.replace(/'/g, "''")}'`
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const findTab = (book: Book, title: string) =>
  book.tabs.find((t) => t.title === title) ?? book.tabs.find((t) => same(t.title, title))

/** A spreadsheet date: days since 1899-12-30, as the clock reads in the sheet's time zone. */
export function sheetSerial(date: Date, timeZone: string): number {
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    }).formatToParts(date)
  } catch {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    }).formatToParts(date)
  }
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value)
  const ms = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return ms / 86_400_000 + 25_569
}

const text = (value: string): Json => ({
  userEnteredValue: { stringValue: value },
  userEnteredFormat: { numberFormat: { type: 'TEXT' } },
})
const number = (value: number): Json => ({ userEnteredValue: { numberValue: value } })
const date = (serial: number): Json => ({
  userEnteredValue: { numberValue: serial },
  userEnteredFormat: { numberFormat: { type: 'DATE_TIME' } },
})
const CELL_FIELDS = 'userEnteredValue,userEnteredFormat.numberFormat'

export function createSheetsApi(deps: SheetsApiDeps): SheetsApi {
  const doFetch = deps.fetch ?? ((input, init) => fetch(input, init))
  const now = deps.now ?? (() => new Date())
  const books = new Map<string, { book: Book; at: number }>()

  /** Where the problem is decides whether a retry could help, and whether a write may have happened. */
  function failure(status: number, body: Json | null, writing: boolean, fresh: boolean): Failure {
    const error = (body?.error ?? {}) as { message?: string; errors?: { reason?: string }[] }
    const message = error.message || `HTTP ${status}`
    // A request that Google refused before running can't have changed anything.
    const refused = { notWritten: true }
    if (status === 401) {
      deps.onUnauthorized?.()
      return new Failure({ type: 'bad_token' })
    }
    if (status === 403) {
      const reason = error.errors?.[0]?.reason ?? ''
      if (/ratelimit|quota/i.test(reason)) return new Failure({ type: 'temporary', message, ...refused })
      return new Failure({ type: 'rejected', code: 'no_access', message: NO_ACCESS })
    }
    if (status === 404) return new Failure({ type: 'rejected', code: 'no_access', message: NO_ACCESS })
    if (status === 429) return new Failure({ type: 'temporary', message: 'Google asked us to slow down', ...refused })
    if (status === 400) {
      // The tab list may be stale, such as a tab deleted since it was read.
      if (!fresh) return new Failure({ type: 'temporary', message, ...(writing ? {} : refused) }, true)
      return new Failure({ type: 'rejected', code: 'invalid', message })
    }
    if (status >= 500) return new Failure({ type: 'temporary', message: `HTTP ${status}`, ...(writing ? {} : refused) })
    return new Failure({ type: 'rejected', code: 'invalid', message })
  }

  async function call(
    method: 'GET' | 'POST',
    url: string,
    body: Json | null,
    signal: AbortSignal | undefined,
    options: { writing?: boolean; fresh?: boolean } = {},
  ): Promise<Json> {
    const token = deps.getToken()
    if (!token) throw new Failure({ type: 'bad_token' })
    const response = await doFetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal,
    })
    let json: Json | null = null
    try {
      json = (await response.json()) as Json
    } catch {
      // Not JSON, so judged by its status alone.
    }
    if (!response.ok) throw failure(response.status, json, !!options.writing, !!options.fresh)
    if (!json) throw new Failure({ type: 'temporary', message: 'Unexpected reply' })
    return json
  }

  async function getBook(
    sheetId: string,
    signal: AbortSignal | undefined,
    force = false,
  ): Promise<{ book: Book; fresh: boolean }> {
    const cached = books.get(sheetId)
    if (!force && cached && now().getTime() - cached.at < BOOK_TTL_MS) {
      return { book: cached.book, fresh: false }
    }
    const params = new URLSearchParams({
      fields: 'properties(title,timeZone),sheets(properties(sheetId,title))',
    })
    const json = await call('GET', `${API}/${encodeURIComponent(sheetId)}?${params}`, null, signal)
    const props = (json.properties ?? {}) as { title?: string; timeZone?: string }
    const sheets = (json.sheets ?? []) as { properties: Tab }[]
    const book: Book = {
      title: props.title ?? '',
      timeZone: props.timeZone || 'UTC',
      tabs: sheets.map((s) => ({ sheetId: s.properties.sheetId, title: s.properties.title })),
    }
    books.set(sheetId, { book, at: now().getTime() })
    return { book, fresh: true }
  }

  async function batchGet(
    sheetId: string,
    ranges: string[],
    major: 'ROWS' | 'COLUMNS',
    signal: AbortSignal | undefined,
    fresh: boolean,
  ): Promise<unknown[][][]> {
    const params = new URLSearchParams({ majorDimension: major, valueRenderOption: 'UNFORMATTED_VALUE' })
    for (const range of ranges) params.append('ranges', range)
    const json = await call(
      'GET',
      `${API}/${encodeURIComponent(sheetId)}/values:batchGet?${params}`,
      null,
      signal,
      { fresh },
    )
    const valueRanges = (json.valueRanges ?? []) as { values?: unknown[][] }[]
    return ranges.map((_, i) => valueRanges[i]?.values ?? [])
  }

  async function batchUpdate(
    sheetId: string,
    requests: Json[],
    signal: AbortSignal | undefined,
    fresh: boolean,
  ): Promise<Json[]> {
    const json = await call(
      'POST',
      `${API}/${encodeURIComponent(sheetId)}:batchUpdate`,
      { requests },
      signal,
      { writing: true, fresh },
    )
    return (json.replies ?? []) as Json[]
  }

  /** Makes the missing tabs. A tab made here is empty, and gets its header with its first row. */
  async function addTabs(
    sheetId: string,
    book: Book,
    titles: string[],
    signal: AbortSignal | undefined,
    fresh: boolean,
  ): Promise<void> {
    const replies = await batchUpdate(
      sheetId,
      titles.map((title) => ({ addSheet: { properties: { title } } })),
      signal,
      fresh,
    )
    replies.forEach((reply, i) => {
      const props = (reply.addSheet as { properties?: Tab } | undefined)?.properties
      if (props) book.tabs.push({ sheetId: props.sheetId, title: props.title })
      else throw new Failure({ type: 'temporary', message: `Couldn’t make the tab “${titles[i]}”` })
    })
  }

  const headerRequests = (tab: Tab, columns: string[], hiddenColumn: number | null): Json[] => [
    {
      updateCells: {
        range: { sheetId: tab.sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: columns.length },
        rows: [{ values: columns.map(text) }],
        fields: CELL_FIELDS,
      },
    },
    {
      updateSheetProperties: {
        properties: { sheetId: tab.sheetId, gridProperties: { frozenRowCount: 1 } },
        fields: 'gridProperties.frozenRowCount',
      },
    },
    ...(hiddenColumn === null
      ? []
      : [
          {
            updateDimensionProperties: {
              range: { sheetId: tab.sheetId, dimension: 'COLUMNS', startIndex: hiddenColumn, endIndex: hiddenColumn + 1 },
              properties: { hiddenByUser: true },
              fields: 'hiddenByUser',
            },
          },
        ]),
  ]

  const transport: Transport = async ({ id, op, entry }, signal) => {
    try {
      return await save(id, op, entry, signal)
    } catch (error) {
      if (error instanceof Failure) {
        // The next try reads the tab list again.
        if (error.stale) books.delete(entry.sheetId)
        return error.reply
      }
      if (error instanceof DOMException && error.name === 'AbortError') {
        return { type: 'temporary', message: 'Timed out' }
      }
      return { type: 'temporary', message: `Network error: ${(error as Error).message}` }
    }
  }

  async function save(
    id: string,
    op: 'add' | 'adjust',
    entry: EntryPayload,
    signal: AbortSignal,
  ): Promise<Reply> {
    if (!entry.sheetId) {
      return { type: 'rejected', code: 'no_sheet', message: 'This entry has no sheet. Fix the row by hand.' }
    }
    const sheetId = entry.sheetId
    let { book, fresh } = await getBook(sheetId, signal)

    let deck = findTab(book, entry.deck)
    let log = findTab(book, LOG_SHEET)
    const missing = [...(deck ? [] : [entry.deck]), ...(log ? [] : [LOG_SHEET])]
    if (missing.length) {
      await addTabs(sheetId, book, missing, signal, fresh)
      deck = findTab(book, entry.deck)
      log = findTab(book, LOG_SHEET)
    }
    if (!deck || !log) throw new Failure({ type: 'temporary', message: 'The tabs aren’t there yet' })

    const deckRef = quote(deck.title)
    const logRef = quote(log.title)
    const [a1, quantities, keys, logIds] = await batchGet(
      sheetId,
      [`${deckRef}!A1:A1`, `${deckRef}!J:J`, `${deckRef}!Q:Q`, `${logRef}!A:A`],
      'COLUMNS',
      signal,
      fresh,
    )
    const column = (values: unknown[][]) => values[0] ?? []
    const keyColumn = column(keys).map(String)
    const idColumn = column(logIds).map(String)

    // A retry of something that already went through gets the first reply again.
    const seen = idColumn.indexOf(id)
    if (seen > 0) {
      const [[done]] = await batchGet(sheetId, [`${logRef}!H${seen + 1}:I${seen + 1}`], 'ROWS', signal, fresh)
      const [status, result] = done ?? []
      if (status === 'done' && typeof result === 'string') return classifyReply(200, result)
      return { type: 'needs_check' }
    }

    const empty = !column(a1)[0] && keyColumn.length === 0 && column(quantities).length === 0
    const hasHeader = column(a1)[0] === COLLECTION_COLUMNS[0] && keyColumn[0] === COLLECTION_COLUMNS[COL.key]
    if (!empty && !hasHeader && deck.title !== DEFAULT_DECK) {
      return { type: 'rejected', code: 'not_a_deck', message: `The tab “${entry.deck}” isn’t a deck` }
    }

    const key = [entry.scryfallId, entry.finish, entry.condition, entry.language].join('|')
    const index = keyColumn.indexOf(key, 1)
    const row = index > 0 ? index + 1 : 0
    const before = row ? Number(column(quantities)[index]) || 0 : 0
    const clock = sheetSerial(now(), book.timeZone)
    const requests: Json[] = []
    if (empty) requests.push(...headerRequests(deck, COLLECTION_COLUMNS, COL.key))
    if (idColumn.length === 0) requests.push(...headerRequests(log, LOG_COLUMNS, null))

    let result: Json
    let after = before
    let reply: Reply
    if (op === 'adjust' && !row) {
      result = { ok: false, code: 'missing_row', retryable: false, message: 'There is no row to adjust' }
      reply = { type: 'rejected', code: 'missing_row', message: 'There is no row to adjust' }
    } else {
      after = Math.max(0, before + entry.quantity)
      const action = op === 'add' ? (before === 0 ? 'appended' : 'merged') : after === 0 ? 'deleted' : 'adjusted'
      result = { ok: true, action, quantity: after }
      reply = { type: 'ok', action, quantity: after }
      requests.push(...changeRequests(deck, row, entry, key, after, op, clock))
    }
    const { sheetId: _id, sheetName: _name, ...logged } = entry
    requests.push({
      appendCells: {
        sheetId: log.sheetId,
        rows: [
          {
            values: [
              text(id),
              date(clock),
              text(op),
              text(JSON.stringify(logged)),
              text(key),
              number(before),
              number(after),
              text('done'),
              text(JSON.stringify(result)),
            ],
          },
        ],
        fields: CELL_FIELDS,
      },
    })
    await batchUpdate(sheetId, requests, signal, fresh)
    return reply
  }

  /** The request(s) that make the row's quantity `after`, which may be a new row or no row. */
  function changeRequests(
    deck: Tab,
    row: number,
    entry: EntryPayload,
    key: string,
    after: number,
    op: 'add' | 'adjust',
    clock: number,
  ): Json[] {
    const cellAt = (column: number, cell: Json): Json => ({
      updateCells: {
        range: { sheetId: deck.sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: column, endColumnIndex: column + 1 },
        rows: [{ values: [cell] }],
        fields: CELL_FIELDS,
      },
    })
    if (after === 0) {
      return row
        ? [{ deleteDimension: { range: { sheetId: deck.sheetId, dimension: 'ROWS', startIndex: row - 1, endIndex: row } } }]
        : []
    }
    const price = entry.priceUsd === '' ? null : Number(entry.priceUsd)
    if (row) {
      return [
        cellAt(COL.quantity, number(after)),
        ...(op === 'add' && price !== null ? [cellAt(COL.price, number(price))] : []),
        cellAt(COL.updated, date(clock)),
      ]
    }
    const values = [
      entry.name, entry.kind, entry.details, entry.set, entry.setName, entry.collectorNumber,
      entry.finish, entry.condition, entry.language, after, price, entry.scryfallId,
      entry.scryfallUrl, entry.imageUrl, clock, clock, key,
    ].map((value, i): Json => {
      if (value === null) return {}
      if (NUMBER_COLUMNS.includes(i)) return i >= 14 ? date(value as number) : number(value as number)
      return text(String(value))
    })
    return [{ appendCells: { sheetId: deck.sheetId, rows: [{ values }], fields: CELL_FIELDS } }]
  }

  const listDecks: DeckLister = async (sheetId, signal) => {
    try {
      const { book } = await getBook(sheetId, signal, true)
      const names = book.tabs
        .map((t) => t.title)
        .filter((n) => n === n.trim() && n.length <= MAX_DECK_NAME && !validateDeckName(n, []))
        .filter((n) => !same(n, DEFAULT_DECK) && !same(n, LOG_SHEET))
      const headers: unknown[][] = []
      for (let i = 0; i < names.length; i += HEADER_CHUNK) {
        const chunk = names.slice(i, i + HEADER_CHUNK)
        const got = await batchGet(sheetId, chunk.map((n) => `${quote(n)}!A1:Q1`), 'ROWS', signal, true)
        headers.push(...got.map((rows) => rows[0] ?? []))
      }
      // Only tabs with the app's header row are decks, so other tabs are left alone.
      const decks = names.filter((_, i) => {
        const header = headers[i] ?? []
        return header[0] === COLLECTION_COLUMNS[0] && header[COL.key] === COLLECTION_COLUMNS[COL.key]
      })
      return { type: 'ok', decks: [DEFAULT_DECK, ...decks] }
    } catch (error) {
      return decksFailure(error)
    }
  }

  function decksFailure(error: unknown): DecksReply {
    if (error instanceof Failure) {
      if (error.reply.type === 'bad_token') return { type: 'bad_token' }
      return { type: 'temporary', message: error.message }
    }
    return { type: 'temporary', message: `Network error: ${(error as Error).message}` }
  }

  async function createSpreadsheet(title: string): Promise<PickedSheet> {
    try {
      const json = await call('POST', API, {
        properties: { title },
        sheets: [
          { properties: { title: DEFAULT_DECK, gridProperties: { frozenRowCount: 1 } } },
          { properties: { title: LOG_SHEET } },
        ],
      }, undefined)
      const id = json.spreadsheetId
      if (typeof id !== 'string') throw new Error('Google didn’t return the new sheet.')
      books.delete(id)
      return { id, name: title }
    } catch (error) {
      if (error instanceof Failure) {
        if (error.reply.type === 'bad_token') throw new Error('Your Google sign-in expired. Reconnect and try again.', { cause: error })
        throw new Error(error.message, { cause: error })
      }
      throw error
    }
  }

  return { transport, listDecks, createSpreadsheet }
}

const NO_ACCESS =
  'This app can’t open the sheet. It may be deleted, or not yet chosen in the sheet picker. Choose it again.'
