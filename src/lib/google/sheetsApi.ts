/**
 * Saves entries through the Google Sheets API, as the signed-in person. The sheet's
 * layout:
 *
 * - each deck is a tab, `Collection` is the default, and `Log` records every change;
 * - a deck's description is the note on its tab's first header cell, and isn't logged;
 * - each add makes a row of its own, with its quantity, so First Added is true of every copy in it.
 *   Rows can share a Key, the hidden column that says which card it is; First Added tells them apart;
 * - an entry's id goes in `Log` in the same batch as its change. Google applies a batch
 *   all or nothing, so a retry that finds the id knows the change already happened.
 *
 * The queue sends one entry at a time, but the sheet has no lock, so two things are checked
 * after writing: that a changed or deleted row still held the card (someone may have sorted
 * the tab meanwhile), and, on a retry, that the entry wasn't applied twice.
 */
import { rowPlace } from '../codes.ts'
import { DEFAULT_DECK, MAX_DECK_NAME, validateDeckName } from '../decks.ts'
import { sheetInstant, sheetTime } from './sheetTime.ts'
import type { SheetTime } from './sheetTime.ts'
import type { Finish } from '../data/types.ts'
import type {
  DeckDescriptions,
  DeckLister,
  DeckReader,
  DeckRow,
  DecksReply,
  EntryPayload,
  MoveResult,
  Reply,
  SheetAction,
  Transferer,
  TransferReply,
  TransferRequest,
  Transport,
} from '../sheets/transport.ts'
import type { PickedSheet } from './picker.ts'
import { transferRequests } from './transferRequests.ts'
import type { WrittenRow } from './transferRequests.ts'
import {
  blank,
  CELL_FIELDS,
  cellAt,
  COL,
  DECK_COLUMNS,
  DECK_END,
  deckGrid,
  date,
  deleteRow,
  EXTRA_AT,
  EXTRA_COLUMNS,
  extraHeaderRequest,
  extrasState,
  hasColumns,
  headerRequests,
  isDeckHeader,
  LOG_COLUMNS,
  LOG_SHEET,
  number,
  NUMBER_COLUMNS,
  text,
  widenDeck,
} from './sheetLayout.ts'
import type { Json, Tab } from './sheetLayout.ts'
import { game } from '../../games/current.ts'
import { words } from '../words.ts'

export { COLLECTION_COLUMNS, DECK_COLUMNS } from './sheetLayout.ts'

const API = 'https://sheets.googleapis.com/v4/spreadsheets'
const BOOK_TTL_MS = 60_000
/** Ranges per request when checking tab headers, to keep the address short. */
const HEADER_CHUNK = 20

interface Book {
  title: string
  timeZone: string
  tabs: Tab[]
}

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
  /** Moves cards between two deck tabs, with one Log row per moved card. */
  transfer: Transferer
  listDecks: DeckLister
  readDeck: DeckReader
  descriptions: DeckDescriptions
  /** A new spreadsheet with the Collection and Log tabs. Throws with a message you can show. */
  createSpreadsheet(title: string): Promise<PickedSheet>
}

const ACTIONS: SheetAction[] = ['appended', 'merged', 'adjusted', 'deleted']

/** A finished save's result, as the Log tab keeps it: what was done, or why it was refused. */
function loggedReply(result: string): Reply {
  let data: { ok?: unknown; action?: unknown; quantity?: unknown; code?: unknown; message?: unknown } | null = null
  try {
    data = JSON.parse(result)
  } catch {
    // Unreadable, so it's checked by hand.
  }
  if (data?.ok === true && ACTIONS.includes(data.action as SheetAction)) {
    return { type: 'ok', action: data.action as SheetAction, quantity: Number(data.quantity) }
  }
  if (data?.ok === false && typeof data.code === 'string') {
    return { type: 'rejected', code: data.code, message: typeof data.message === 'string' ? data.message : data.code }
  }
  return { type: 'needs_check' }
}

const quote = (title: string) => `'${title.replace(/'/g, "''")}'`
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const findTab = (book: Book, title: string) =>
  book.tabs.find((t) => t.title === title) ?? book.tabs.find((t) => same(t.title, title))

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
      // Often fixable: choosing the sheet again, or sharing it again. So entries wait.
      return new Failure({ type: 'blocked', message: NO_ACCESS })
    }
    if (status === 404) return new Failure({ type: 'blocked', message: NO_ACCESS })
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
      fields: 'properties(title,timeZone),sheets(properties(sheetId,title,gridProperties(columnCount)))',
    })
    const json = await call('GET', `${API}/${encodeURIComponent(sheetId)}?${params}`, null, signal)
    const props = (json.properties ?? {}) as { title?: string; timeZone?: string }
    const sheets = (json.sheets ?? []) as { properties: Tab & { gridProperties?: { columnCount?: number } } }[]
    const book: Book = {
      title: props.title ?? '',
      timeZone: props.timeZone || 'UTC',
      tabs: sheets.map((s) => ({
        sheetId: s.properties.sheetId,
        title: s.properties.title,
        ...(s.properties.gridProperties?.columnCount ? { columns: s.properties.gridProperties.columnCount } : {}),
      })),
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
      // A deck's tab is made wide enough for the game's columns. Google's own is 26.
      titles.map((title) => {
        const grid = title === LOG_SHEET ? {} : deckGrid()
        return { addSheet: { properties: { title, ...(Object.keys(grid).length ? { gridProperties: grid } : {}) } } }
      }),
      signal,
      fresh,
    )
    replies.forEach((reply, i) => {
      const props = (reply.addSheet as { properties?: Tab & { gridProperties?: { columnCount?: number } } } | undefined)?.properties
      if (props) {
        const columns = props.gridProperties?.columnCount
        book.tabs.push({ sheetId: props.sheetId, title: props.title, ...(columns ? { columns } : {}) })
      }
      else throw new Failure({ type: 'temporary', message: `Couldn’t make the tab “${titles[i]}”` })
    })
  }

  /** Turns anything a write threw into a reply. */
  function caught(error: unknown, sheetId: string, progress: { writing: boolean }): Reply {
    if (error instanceof Failure) {
      // The next try reads the tab list again.
      if (error.stale) books.delete(sheetId)
      return error.reply
    }
    // No answer. Before the write, nothing can have changed. During it, the write
    // may still be running at Google, so the queue waits before trying again.
    const unknown = progress.writing ? { unanswered: true } : { notWritten: true }
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { type: 'temporary', message: 'Timed out', ...unknown }
    }
    return { type: 'temporary', message: `Network error: ${(error as Error).message}`, ...unknown }
  }

  const transport: Transport = async ({ id, op, entry, undoOf, retry }, signal) => {
    const progress = { writing: false }
    try {
      return await save(id, op, entry, undoOf, !!retry, signal, progress)
    } catch (error) {
      return caught(error, entry.sheetId, progress)
    }
  }

  const transfer: Transferer = async (request, signal) => {
    const progress = { writing: false }
    try {
      return await move(request, signal, progress)
    } catch (error) {
      const reply = caught(error, request.sheetId, progress)
      // A transfer never answers with an entry's `ok`.
      return reply.type === 'ok' ? { type: 'temporary', message: 'Unexpected reply' } : reply
    }
  }

  async function move(
    request: TransferRequest,
    signal: AbortSignal,
    progress: { writing: boolean },
  ): Promise<TransferReply> {
    const { id, sheetId } = request
    if (same(request.from, request.to)) {
      return { type: 'rejected', code: 'invalid', message: `The ${words().cards} are already in that ${words().deck}.` }
    }
    let { book, fresh } = await getBook(sheetId, signal)
    // A tab made since the list was read isn't in it yet.
    if (!fresh && !findTab(book, request.from)) ({ book, fresh } = await getBook(sheetId, signal, true))
    const from = findTab(book, request.from)
    if (!from) return { type: 'rejected', code: 'not_a_deck', message: `There is no ${words().deck} “${request.from}” in the sheet.` }
    let to = findTab(book, request.to)
    let log = findTab(book, LOG_SHEET)
    const missing = [...(to ? [] : [request.to]), ...(log ? [] : [LOG_SHEET])]
    if (missing.length) {
      await addTabs(sheetId, book, missing, signal, fresh)
      to = findTab(book, request.to)
      log = findTab(book, LOG_SHEET)
    }
    if (!to || !log) throw new Failure({ type: 'temporary', message: 'The tabs aren’t there yet' })

    const refs = new Map([from, to, log].map((t) => [t.sheetId, quote(t.title)]))
    const ref = (tab: Tab) => refs.get(tab.sheetId)!
    const [fromRows, toRows, logHead, logIdRows] = await batchGet(
      sheetId,
      [`${ref(from)}!A1:${DECK_END}`, `${ref(to)}!A1:${DECK_END}`, `${ref(log)}!A1:I1`, `${ref(log)}!A:A`],
      'ROWS',
      signal,
      fresh,
    )
    const ids = logIdRows.map((r) => String(r[0] ?? ''))
    const logHeader = logHead[0] ?? []
    if (!(blank(logHeader) && ids.length === 0) && !hasColumns(logHeader, LOG_COLUMNS, LOG_COLUMNS.length - 1)) {
      return { type: 'blocked', message: logTaken(log.title) }
    }

    // The whole transfer is one batch, so finding its first Log row means all of it happened.
    const first = ids.indexOf(`${id}#1`)
    if (first > 0) return await loggedTransfer(sheetId, ref(log), first + 1, request, signal, fresh)

    for (const [tab, rows] of [[from, fromRows], [to, toRows]] as const) {
      if (rows.length && !isDeckHeader(rows[0])) {
        return {
          type: 'rejected',
          code: 'not_a_deck',
          message: `The tab “${tab.title}” holds something else, so ${words().cards} aren’t moved into or out of it.`,
        }
      }
    }
    const clock = sheetTime(now(), book.timeZone)
    // The details travel with a card when both tabs have the columns, or the new one can be given them.
    const toExtras = toRows.length ? extrasState(toRows[0] ?? []) : EXTRA_COLUMNS.length ? 'ok' : 'none'
    const fromHas = extrasState(fromRows[0] ?? []) === 'ok'
    const copyExtras = fromHas && (toExtras === 'ok' || toExtras === 'blank')
    const widenTo = toExtras === 'ok' || toExtras === 'blank' ? widenDeck(to) : widenDeck({ ...to, columns: undefined })
    const plan = transferRequests({ request, from, to, fromRows, toRows, log, clock, timeZone: book.timeZone, copyExtras, fromExtras: fromHas, toHoldsNotes: toExtras === 'ok' || toExtras === 'blank' })
    if (!plan.ok) return plan.reply
    const requests = [
      ...widenTo.requests,
      ...(toRows.length ? [] : headerRequests(to, DECK_COLUMNS, COL.key)),
      ...(toRows.length && toExtras === 'blank' ? [extraHeaderRequest(to)] : []),
      ...(ids.length ? [] : headerRequests(log, LOG_COLUMNS, null)),
      ...plan.requests,
    ]
    progress.writing = true
    await batchUpdate(sheetId, requests, signal, fresh)
    widenTo.done()
    progress.writing = false
    const problem = await checkTransfer(sheetId, ref, log, plan.written, request, signal)
    return problem ?? { type: 'ok', moves: plan.results }
  }

  /** The reply a transfer got the first time, from its Log rows. */
  async function loggedTransfer(
    sheetId: string,
    logRef: string,
    firstRow: number,
    request: TransferRequest,
    signal: AbortSignal,
    fresh: boolean,
  ): Promise<TransferReply> {
    const last = firstRow + request.moves.length - 1
    const [rows] = await batchGet(sheetId, [`${logRef}!A${firstRow}:I${last}`], 'ROWS', signal, fresh)
    const results: MoveResult[] = []
    for (let i = 0; i < request.moves.length; i++) {
      const [logId, , , , key, , , status, result] = rows[i] ?? []
      if (logId !== `${request.id}#${i + 1}` || status !== 'done' || typeof result !== 'string') {
        return { type: 'needs_check', message: `This transfer’s Log rows aren’t as expected. Check both ${words().decks}.` }
      }
      try {
        const parsed = JSON.parse(result) as Pick<MoveResult, 'from' | 'to'>
        results.push({ logId, key: String(key), from: parsed.from, to: parsed.to })
      } catch {
        return { type: 'needs_check', message: `This transfer’s Log rows aren’t as expected. Check both ${words().decks}.` }
      }
    }
    return { type: 'ok', moves: results }
  }

  /**
   * Looks for signs that rows moved while the transfer was written, or that a retry wrote it
   * twice. Null when all is well, or when the check itself couldn't be made.
   */
  async function checkTransfer(
    sheetId: string,
    ref: (tab: Tab) => string,
    log: Tab,
    written: WrittenRow[],
    request: TransferRequest,
    signal: AbortSignal,
  ): Promise<TransferReply | null> {
    const tabs = [...new Map(written.map((w) => [w.tab.sheetId, w.tab])).values()]
    if (!tabs.length && !request.retry) return null
    let keysByTab: Map<number, string[]>
    let ids: string[]
    try {
      const got = await batchGet(
        sheetId,
        [...tabs.map((t) => `${ref(t)}!Q:Q`), `${ref(log)}!A:A`],
        'COLUMNS',
        signal,
        true,
      )
      keysByTab = new Map(tabs.map((t, i) => [t.sheetId, (got[i][0] ?? []).map(String)]))
      ids = (got[tabs.length][0] ?? []).map(String)
    } catch {
      return null
    }
    if (request.retry && ids.filter((i) => i === `${request.id}#1`).length > 1) {
      return {
        type: 'needs_check',
        message: `This transfer may have been made twice. Check “${request.from}” and “${request.to}”.`,
      }
    }
    const moved = written.filter((w) => {
      const keys = keysByTab.get(w.tab.sheetId) ?? []
      // Rows deleted above this one move it up.
      const above = written.filter((d) => d.deleted && d.tab.sheetId === w.tab.sheetId && d.row < w.row).length
      if (!w.deleted) return keys[w.row - 1 - above] !== w.key
      const gone = written.filter((d) => d.deleted && d.tab.sheetId === w.tab.sheetId && d.key === w.key).length
      return keys.filter((k, i) => i > 0 && k === w.key).length > w.copies - gone
    })
    if (!moved.length) return null
    const decks = [...new Set(moved.map((w) => `“${w.tab.title}”`))].join(' and ')
    return {
      type: 'needs_check',
      message: `Rows in ${decks} moved while this transfer was saving, so another ${words().card}’s row may have been changed. Check the moved ${words().cards} and the rows near them.`,
    }
  }

  async function save(
    id: string,
    op: 'add' | 'adjust',
    entry: EntryPayload,
    undoOf: string | undefined,
    retry: boolean,
    signal: AbortSignal,
    progress: { writing: boolean },
  ): Promise<Reply> {
    if (!entry.sheetId) {
      return { type: 'rejected', code: 'no_sheet', message: 'Not saved: this entry was queued before the update. Enter it again.' }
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
    const [deckHead, quantities, keys, logHead, logIds] = await batchGet(
      sheetId,
      [`${deckRef}!A1:${DECK_END}1`, `${deckRef}!J:J`, `${deckRef}!Q:Q`, `${logRef}!A1:I1`, `${logRef}!A:A`],
      'COLUMNS',
      signal,
      fresh,
    )
    const column = (values: unknown[][]) => values[0] ?? []
    // Read by column, so each column's first cell is the header.
    const headerRow = (values: unknown[][]) => values.map((c) => c[0] ?? '')
    const keyColumn = column(keys).map(String)
    const idColumn = column(logIds).map(String)

    // Ids and results are only trusted, and rows only added, in the app's own Log.
    const logHeader = headerRow(logHead)
    const logEmpty = blank(logHeader) && idColumn.length === 0
    if (!logEmpty && !hasColumns(logHeader, LOG_COLUMNS, LOG_COLUMNS.length - 1)) {
      return { type: 'blocked', message: logTaken(log.title) }
    }

    // A retry of something that already went through gets the first reply again.
    const seen = idColumn.indexOf(id)
    if (seen > 0) {
      const [[done]] = await batchGet(sheetId, [`${logRef}!H${seen + 1}:I${seen + 1}`], 'ROWS', signal, fresh)
      const [status, result] = done ?? []
      if (status === 'done' && typeof result === 'string') return loggedReply(result)
      return { type: 'needs_check' }
    }

    // Collection too: any spreadsheet can be chosen, and its Collection tab may be someone's own.
    const deckHeader = headerRow(deckHead)
    const empty = blank(deckHeader) && keyColumn.length === 0 && column(quantities).length === 0
    if (!empty && !isDeckHeader(deckHeader)) {
      return {
        type: 'rejected',
        code: 'not_a_deck',
        message: `The tab “${deck.title}” holds something else, so ${words().cards} aren’t written into it. Rename that tab, or choose another ${words().deck}.`,
      }
    }

    const key = [entry.cardId, entry.finish, entry.condition, entry.language].join('|')
    const rows = keyColumn.flatMap((k, i) =>
      i > 0 && k === key ? [{ row: i + 1, quantity: Number(column(quantities)[i]) || 0 }] : [],
    )
    // An add never touches a row that's there already.
    const target =
      op === 'adjust' && rows.length
        ? await rowToUndo(sheetId, deckRef, logRef, rows, -entry.quantity, undoOf ? idColumn.indexOf(undoOf) : -1, signal, fresh)
        : null
    const row = target?.row ?? 0
    // The deck's copies of the card, over all of its rows.
    const before = rows.reduce((sum, r) => sum + r.quantity, 0)
    const clock = sheetTime(now(), book.timeZone)
    const requests: Json[] = []
    if (empty) requests.push(...headerRequests(deck, DECK_COLUMNS, COL.key))
    // A tab from before the game had extra columns gets their headings, so new rows can fill them.
    const tabExtras = empty ? (EXTRA_COLUMNS.length ? 'ok' : 'none') : extrasState(deckHeader)
    if (tabExtras === 'blank') requests.push(extraHeaderRequest(deck))
    const withExtras = tabExtras === 'ok' || tabExtras === 'blank'
    // The tab's grid must reach the last column before anything is written there.
    const widen = withExtras ? widenDeck(deck) : widenDeck({ ...deck, columns: undefined })
    requests.unshift(...widen.requests)
    if (idColumn.length === 0) requests.push(...headerRequests(log, LOG_COLUMNS, null))

    let result: Json
    let after = before
    let rowAfter = 0
    let reply: Reply
    if (op === 'adjust' && !row) {
      const message = rows.length
        ? `The row this added isn’t in “${deck.title}” any more`
        : 'There is no row to adjust'
      result = { ok: false, code: 'missing_row', retryable: false, message }
      reply = { type: 'rejected', code: 'missing_row', message }
    } else {
      rowAfter = Math.max(0, (target?.quantity ?? 0) + entry.quantity)
      after = before - (target?.quantity ?? 0) + rowAfter
      const action = op === 'add' ? 'appended' : rowAfter === 0 ? 'deleted' : 'adjusted'
      result = { ok: true, action, quantity: after }
      reply = { type: 'ok', action, quantity: after }
      let extras: string[] | null = null
      if (withExtras && game.details && !row) {
        // Read once per comic, so adding a second copy elsewhere doesn't ask again. If the helper
        // can't answer, the row is saved without them: a missing helper mustn't hold up the queue.
        try {
          const found = await game.details.load(entry.cardId)
          extras = ['', ...game.details.columns.map((column) => found[column] ?? '')]
        } catch (error) {
          console.warn(`Saved ${entry.name} without its details: ${(error as Error).message}`)
        }
      }
      requests.push(...changeRequests(deck, row, entry, key, rowAfter, clock, extras))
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
    progress.writing = true
    await batchUpdate(sheetId, requests, signal, fresh)
    widen.done()
    progress.writing = false
    if (reply.type !== 'ok') return reply
    const written = { id, key, row, after: rowAfter, copies: rows.length, retry, entry, deck }
    return (await checkAfterWrite(sheetId, deckRef, logRef, written, signal)) ?? reply
  }

  /**
   * The row an undo takes its copies from: the one its add made, whose First Added is the add's
   * time in the Log. Null when that row is gone, such as to another deck: the card's other rows
   * are other copies, with dates of their own.
   */
  async function rowToUndo(
    sheetId: string,
    deckRef: string,
    logRef: string,
    rows: { row: number; quantity: number }[],
    quantity: number,
    /** The add's 0-based place in the Log, or -1. */
    logged: number,
    signal: AbortSignal,
    fresh: boolean,
  ): Promise<{ row: number; quantity: number } | null> {
    // An add from when copies shared a row, or one the Log lacks, can't say which row it was.
    const anyRow = rows.find((r) => r.quantity >= quantity) ?? rows[0]
    if (logged < 1) return anyRow
    const [log, added] = await batchGet(
      sheetId,
      [`${logRef}!A${logged + 1}:I${logged + 1}`, `${deckRef}!O:O`],
      'ROWS',
      signal,
      fresh,
    )
    const add = log[0] ?? []
    const reply = loggedReply(String(add[8] ?? ''))
    if (reply.type !== 'ok' || reply.action !== 'appended') return anyRow
    // Within half a second, as the cells hold fractions of a day.
    const made = rows.filter((r) => Math.abs(Number(added[r.row - 1]?.[0]) - Number(add[1])) < 0.5 / 86_400)
    return made.find((r) => r.quantity === quantity) ?? made[0] ?? null
  }

  /**
   * Looks for signs that the write didn't do what was meant. Null when all is well, or when
   * the check itself couldn't be made: the write went through, so that isn't worth a retry.
   */
  async function checkAfterWrite(
    sheetId: string,
    deckRef: string,
    logRef: string,
    w: {
      id: string
      key: string
      /** The row changed or deleted, or 0 for a new row. */
      row: number
      after: number
      /** Rows holding the card before the write, normally 1. */
      copies: number
      retry: boolean
      entry: EntryPayload
      deck: Tab
    },
    signal: AbortSignal,
  ): Promise<Reply | null> {
    // A new row doesn't depend on row numbers, and a first try can't have a twin.
    if (!w.row && !w.retry) return null
    let keys: string[]
    let ids: string[]
    try {
      const [keyValues, idValues] = await batchGet(sheetId, [`${deckRef}!Q:Q`, `${logRef}!A:A`], 'COLUMNS', signal, true)
      keys = (keyValues[0] ?? []).map(String)
      ids = (idValues[0] ?? []).map(String)
    } catch {
      return null
    }
    const card = `${w.entry.name} (${rowPlace(w.entry.set, w.entry.collectorNumber, w.entry.setName)})`
    if (w.retry && ids.filter((i) => i === w.id).length > 1) {
      return {
        type: 'needs_check',
        message: `This may have been saved twice. Check the quantity of ${card} in “${w.deck.title}”.`,
      }
    }
    if (w.row) {
      // Deleted: one fewer row should hold the card. Changed: the row should still hold it.
      const left = keys.filter((k, i) => i > 0 && k === w.key).length
      const moved = w.after === 0 ? left >= w.copies : keys[w.row - 1] !== w.key
      if (moved) {
        return {
          type: 'needs_check',
          message: `Rows in “${w.deck.title}” moved while this was saving, so another ${words().card}’s row may have been ${
            w.after === 0 ? 'deleted' : 'changed'
          }. Check ${card} and the rows near it.`,
        }
      }
    }
    return null
  }

  /** The request(s) that make a row's quantity `after`: a new row when `row` is 0, or no row at zero. */
  function changeRequests(
    deck: Tab,
    row: number,
    entry: EntryPayload,
    key: string,
    after: number,
    clock: SheetTime,
    /** The cells after the Key for a new row, if its tab has them. */
    extras: string[] | null = null,
  ): Json[] {
    if (after === 0) return row ? [deleteRow(deck, row)] : []
    if (row) {
      return [cellAt(deck, row, COL.quantity, number(after)), cellAt(deck, row, COL.updated, date(clock))]
    }
    const price = entry.priceUsd === '' ? null : Number(entry.priceUsd)
    const values = [
      entry.name, entry.kind, entry.details, entry.set, entry.setName, entry.collectorNumber,
      entry.finish, entry.condition, entry.language, after, price, entry.cardId,
      entry.cardUrl, entry.imageUrl, clock, clock, key, ...(extras ?? []),
    ].map((value, i): Json => {
      if (value === null || (i >= EXTRA_AT && value === '')) return {}
      if (typeof value === 'object') return date(value)
      if (NUMBER_COLUMNS.includes(i)) return number(value as number)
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
        const got = await batchGet(sheetId, chunk.map((n) => `${quote(n)}!A1:${DECK_END}1`), 'ROWS', signal, true)
        headers.push(...got.map((rows) => rows[0] ?? []))
      }
      // Only tabs with the app's header row are decks, so other tabs are left alone.
      const decks = names.filter((_, i) => isDeckHeader(headers[i] ?? []))
      return { type: 'ok', decks: [DEFAULT_DECK, ...decks] }
    } catch (error) {
      return decksFailure(error)
    }
  }

  const readDeck: DeckReader = async (sheetId, deck, signal) => {
    try {
      const { book } = await getBook(sheetId, signal, true)
      const tab = findTab(book, deck)
      // A new deck's tab is made with its first card or description.
      if (!tab) return { type: 'ok', deck, rows: [] }
      const [values] = await batchGet(sheetId, [`${quote(tab.title)}!A1:${DECK_END}`], 'ROWS', signal, true)
      if (values.length && !isDeckHeader(values[0])) {
        return {
          type: 'not_a_deck',
          message: `The tab “${tab.title}” holds something else, so it can’t be shown as a ${words().deck}.`,
        }
      }
      // Columns that aren't the app's, such as someone's own, aren't read as details.
      const withExtras = extrasState(values[0] ?? []) === 'ok'
      const rows = values
        .slice(1)
        .map((cells, i) => deckRow(cells, i + 2, book.timeZone, withExtras))
        .filter((row): row is DeckRow => row !== null)
      return { type: 'ok', deck: tab.title, rows }
    } catch (error) {
      return decksFailure(error)
    }
  }

  const descriptions: DeckDescriptions = {
    read: async (sheetId, deck, signal) => {
      try {
        // A fresh tab list, so that a rename or delete is seen.
        const { book } = await getBook(sheetId, signal, true)
        const tab = findTab(book, deck)
        // A new deck has no tab yet, so no description either.
        if (!tab) return { type: 'ok', description: '' }
        const params = new URLSearchParams({
          ranges: `${quote(tab.title)}!A1`,
          fields: 'sheets.data.rowData.values.note',
        })
        const json = await call('GET', `${API}/${encodeURIComponent(sheetId)}?${params}`, null, signal, { fresh: true })
        const sheets = json.sheets as { data?: { rowData?: { values?: { note?: string }[] }[] }[] }[] | undefined
        return { type: 'ok', description: sheets?.[0]?.data?.[0]?.rowData?.[0]?.values?.[0]?.note ?? '' }
      } catch (error) {
        return decksFailure(error)
      }
    },
    write: async (sheetId, deck, description, signal) => {
      try {
        const { book } = await getBook(sheetId, signal, true)
        let tab = findTab(book, deck)
        if (!tab) {
          // Nothing to remove, so no tab is made for it.
          if (!description) return { type: 'ok', description }
          await addTabs(sheetId, book, [deck], signal, true)
          tab = findTab(book, deck)
        }
        if (!tab) return { type: 'temporary', message: 'The tab isn’t there yet' }
        // As with cards, only a deck or an empty tab is written into.
        const [values] = await batchGet(sheetId, [`${quote(tab.title)}!A1:${DECK_END}`], 'ROWS', signal, true)
        if (values.length && !isDeckHeader(values[0])) {
          return { type: 'not_a_deck', message: `The tab “${tab.title}” holds something else, so it isn’t written to.` }
        }
        const note = {
          updateCells: {
            range: { sheetId: tab.sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1 },
            // A field named but left out is cleared.
            rows: [{ values: [description ? { note: description } : {}] }],
            // The note alone, so the header's text stays.
            fields: 'note',
          },
        }
        // An empty tab gets its header too, so that it's listed as a deck.
        const widen = values.length ? widenDeck({ ...tab, columns: undefined }) : widenDeck(tab)
        const header = values.length ? [] : headerRequests(tab, DECK_COLUMNS, COL.key)
        await batchUpdate(sheetId, [...widen.requests, ...header, note], signal, true)
        widen.done()
        return { type: 'ok', description }
      } catch (error) {
        return decksFailure(error)
      }
    },
  }

  function decksFailure(error: unknown): DecksReply & { type: 'temporary' | 'bad_token' } {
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
          { properties: { title: DEFAULT_DECK, gridProperties: { frozenRowCount: 1, ...deckGrid() } } },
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

  return { transport, transfer, listDecks, readDeck, descriptions, createSpreadsheet }
}

/** A deck tab's row, or null for a blank row or one with no cards or no Key. */
function deckRow(cells: unknown[], row: number, timeZone: string, withExtras: boolean): DeckRow | null {
  const text = (i: number) => (cells[i] === undefined || cells[i] === null ? '' : String(cells[i]))
  const numberAt = (i: number) => (typeof cells[i] === 'number' ? (cells[i] as number) : null)
  const quantity = Number(cells[COL.quantity]) || 0
  const key = text(COL.key)
  if (!key || quantity <= 0) return null
  const price = numberAt(COL.price)
  const added = numberAt(COL.added)
  const extras = withExtras ? Object.fromEntries(EXTRA_COLUMNS.map((name, i) => [name, text(EXTRA_AT + i)])) : null
  return {
    row,
    key,
    name: text(0),
    kind: text(1),
    details: text(2),
    set: text(3),
    setName: text(4),
    collectorNumber: text(5),
    finish: text(6) as Finish,
    condition: text(7),
    language: text(8),
    quantity,
    priceUsd: price === null ? text(COL.price) : String(price),
    cardId: text(11),
    cardUrl: text(12),
    imageUrl: text(13),
    firstAdded: added === null ? null : sheetInstant(added, timeZone),
    lastUpdated: numberAt(COL.updated),
    ...(extras ? { extras } : {}),
  }
}

const NO_ACCESS =
  'This app can’t open the sheet. It may have been deleted or unshared, or it needs choosing again from Google Drive.'
const logTaken = (title: string) =>
  `The tab “${title}” holds something else, so this app can’t record its changes there. Rename that tab, and the app will make its own Log.`
