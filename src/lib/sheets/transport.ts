/**
 * The reply types shared by every way of saving, plus the old Apps Script
 * transport, which is no longer used by the app. It goes when apps-script/ does.
 */
import type { Finish } from '../data/types.ts'
import type { TransferMove } from '../transfer.ts'

export type Op = 'add' | 'adjust'
export type SheetAction = 'appended' | 'merged' | 'adjusted' | 'deleted'

/** Everything the sheet and Recent Entries need. Never re-read from card data. */
export interface EntryPayload {
  cardId: string
  name: string
  /** The kind's label, such as "Card" or "Token". */
  kind: string
  details: string
  set: string
  setName: string
  collectorNumber: string
  finish: Finish
  condition: string
  language: string
  /** 1–99 for an add; negative for the adjustment that undoes it. */
  quantity: number
  /** USD each, or '' when unknown. */
  priceUsd: string
  cardUrl: string
  imageUrl: string
  /** The deck, which is the sheet tab the row goes in. */
  deck: string
  /** The Google spreadsheet this goes to. Empty for entries saved before sheets could be chosen. */
  sheetId: string
  /** The spreadsheet's name, for messages. */
  sheetName: string
}

export interface SendRequest {
  id: string
  op: Op
  entry: EntryPayload
  /** An earlier attempt got no answer, so it may have been applied. */
  retry?: boolean
}

export type Reply =
  | { type: 'ok'; action: SheetAction; quantity: number }
  /**
   * May or may not have been written, unless `notWritten`. Safe to resend.
   * `unanswered` means no reply came at all, so the request may still be running.
   */
  | { type: 'temporary'; message: string; nonJson?: boolean; notWritten?: boolean; unanswered?: boolean }
  /** Refused: nothing was written. */
  | { type: 'rejected'; code: string; message: string }
  /** The sheet may hold the change, and only a person can tell. */
  | { type: 'needs_check'; message?: string }
  | { type: 'bad_token' }
  /**
   * The entry's spreadsheet can't be used right now: this app can't open it (it may
   * need choosing again, or access was taken away), or its Log tab holds something
   * else. Nothing was written. Entries for that sheet wait until it's fixed.
   */
  | { type: 'blocked'; message: string }

export type Transport = (request: SendRequest, signal: AbortSignal) => Promise<Reply>

export type DecksReply =
  | { type: 'ok'; decks: string[] }
  /** The deployed script doesn't know about decks: it needs updating. */
  | { type: 'unsupported'; message: string }
  | { type: 'temporary'; message: string }
  | { type: 'bad_token' }

/** Asks a spreadsheet which deck tabs it has. */
export type DeckLister = (sheetId: string, signal: AbortSignal) => Promise<DecksReply>

/** One row of a deck tab, as the sheet holds it. */
export interface DeckRow {
  /** The sheet's row number, from 2. */
  row: number
  /** The hidden Key column: Scryfall ID, finish, condition and language. */
  key: string
  name: string
  kind: string
  details: string
  set: string
  setName: string
  collectorNumber: string
  finish: Finish
  condition: string
  language: string
  quantity: number
  /** USD each when last added, or '' when unknown. */
  priceUsd: string
  cardId: string
  cardUrl: string
  imageUrl: string
  /** Spreadsheet dates (days since 1899-12-30), or null if the cell is empty. */
  firstAdded: number | null
  lastUpdated: number | null
}

export type DeckRowsReply =
  /** `deck` is the tab's own spelling. A deck without a tab yet has no rows. */
  | { type: 'ok'; deck: string; rows: DeckRow[] }
  /** The tab holds something other than the app's columns. */
  | { type: 'not_a_deck'; message: string }
  | { type: 'temporary'; message: string }
  | { type: 'bad_token' }

/** Reads the cards in one deck tab. */
export type DeckReader = (sheetId: string, deck: string, signal: AbortSignal) => Promise<DeckRowsReply>

export type DescriptionReply =
  /** `description` is '' when the deck has none. */
  | { type: 'ok'; description: string }
  /** The tab holds something else. */
  | { type: 'not_a_deck'; message: string }
  | { type: 'temporary'; message: string }
  | { type: 'bad_token' }

/** A deck's hand-written description, kept in the sheet. */
export interface DeckDescriptions {
  read: (sheetId: string, deck: string, signal: AbortSignal) => Promise<DescriptionReply>
  /** An empty description removes it. */
  write: (sheetId: string, deck: string, description: string, signal: AbortSignal) => Promise<DescriptionReply>
}

/** Moves cards from one deck tab to another, in one all-or-nothing write. */
export interface TransferRequest {
  /** Reused on a retry. Each moved card's Log row is `<id>#<n>`, counting from 1. */
  id: string
  sheetId: string
  from: string
  to: string
  moves: TransferMove[]
  /** On an undo: the Log id of the moved card it moves back. */
  undoOf?: string
  /** An earlier attempt got no answer, so it may have been applied. */
  retry?: boolean
}

/** One moved card: its Log id, and both rows' quantities before and after. */
export interface MoveResult {
  logId: string
  key: string
  from: { before: number; after: number }
  to: { before: number; after: number }
}

/**
 * A refusal is `rejected`, and nothing was written: `missing_row`, `changed` (a row has
 * fewer cards than when the move was planned) or `not_a_deck`.
 */
export type TransferReply = { type: 'ok'; moves: MoveResult[] } | Exclude<Reply, { type: 'ok' }>

export type Transferer = (request: TransferRequest, signal: AbortSignal) => Promise<TransferReply>

const ACTIONS: SheetAction[] = ['appended', 'merged', 'adjusted', 'deleted']

/** Apps Script can't set status codes, so its errors are classified by `code`. */
export function classifyReply(status: number, body: string): Reply {
  if (status < 200 || status >= 300) return { type: 'temporary', message: `HTTP ${status}` }
  let data: {
    ok?: unknown
    action?: unknown
    quantity?: unknown
    code?: unknown
    retryable?: unknown
    message?: unknown
  }
  try {
    data = JSON.parse(body)
  } catch {
    return { type: 'temporary', message: 'The reply was not JSON', nonJson: true }
  }
  if (data?.ok === true && ACTIONS.includes(data.action as SheetAction)) {
    return { type: 'ok', action: data.action as SheetAction, quantity: Number(data.quantity) }
  }
  if (data?.ok === false && typeof data.code === 'string') {
    if (data.code === 'bad_token') return { type: 'bad_token' }
    if (data.code === 'needs_check') return { type: 'needs_check' }
    const message = typeof data.message === 'string' ? data.message : data.code
    if (data.retryable === true) {
      // `busy` means the lock was never taken, so nothing happened.
      return { type: 'temporary', message, notWritten: data.code === 'busy' }
    }
    return { type: 'rejected', code: data.code, message }
  }
  return { type: 'temporary', message: 'Unexpected reply' }
}

export function classifyDecksReply(status: number, body: string): DecksReply {
  if (status < 200 || status >= 300) return { type: 'temporary', message: `HTTP ${status}` }
  let data: { ok?: unknown; decks?: unknown }
  try {
    data = JSON.parse(body)
  } catch {
    return { type: 'temporary', message: 'The reply was not JSON' }
  }
  if (
    data?.ok === true &&
    Array.isArray(data.decks) &&
    data.decks.every((d) => typeof d === 'string')
  ) {
    return { type: 'ok', decks: data.decks as string[] }
  }
  // Classified like any other reply, so only a definite refusal counts as an old script.
  const reply = classifyReply(status, body)
  if (reply.type === 'bad_token') return reply
  if (reply.type === 'rejected') return { type: 'unsupported', message: reply.message }
  return { type: 'temporary', message: reply.type === 'temporary' ? reply.message : 'Unexpected reply' }
}

/** POSTs a body to the web app and returns the reply's status and text. */
async function post(
  url: string,
  body: unknown,
  doFetch: typeof fetch,
  signal: AbortSignal,
): Promise<{ status: number; text: string } | { error: string }> {
  try {
    const response = await doFetch(url, {
      method: 'POST',
      // A "simple" content type avoids a CORS pre-check, which Apps Script can't answer.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      signal,
    })
    return { status: response.status, text: await response.text() }
  } catch (error) {
    return { error: signal.aborted ? 'Timed out' : `Network error: ${(error as Error).message}` }
  }
}

/** Code.gs knows the card's ID and URL by their Scryfall names. */
export function scriptEntry({ cardId, cardUrl, ...entry }: EntryPayload) {
  return { ...entry, scryfallId: cardId, scryfallUrl: cardUrl }
}

export function createTransport(url: string, token: string, doFetch: typeof fetch): Transport {
  return async ({ id, op, entry }, signal) => {
    const result = await post(url, { token, id, op, entry: scriptEntry(entry) }, doFetch, signal)
    if ('error' in result) return { type: 'temporary', message: result.error, unanswered: true }
    return classifyReply(result.status, result.text)
  }
}

/** The old Apps Script lister. It has one sheet, so it ignores the id. */
export function createDeckLister(url: string, token: string, doFetch: typeof fetch): DeckLister {
  return async (_sheetId, signal) => {
    const result = await post(url, { token, op: 'decks' }, doFetch, signal)
    if ('error' in result) return { type: 'temporary', message: result.error }
    return classifyDecksReply(result.status, result.text)
  }
}
