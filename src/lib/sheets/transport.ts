/** What the app asks of a sheet, and what it gets back. */
import type { Finish } from '../data/types.ts'
import type { TransferMove } from '../transfer.ts'

export type Op = 'add' | 'adjust'
/** `merged` is only in Logs and queues from when an add could join a row that was there already. */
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
  /** On an adjust: the id of the add it undoes, which says which row to take from. */
  undoOf?: string
  /** An earlier attempt got no answer, so it may have been applied. */
  retry?: boolean
}

export type Reply =
  /** `quantity` is how many of the card the deck now has, over all of its rows. */
  | { type: 'ok'; action: SheetAction; quantity: number }
  /**
   * May or may not have been written, unless `notWritten`. Safe to resend.
   * `unanswered` means no reply came at all, so the request may still be running.
   */
  | { type: 'temporary'; message: string; notWritten?: boolean; unanswered?: boolean }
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
  | { type: 'temporary'; message: string }
  | { type: 'bad_token' }

/** Asks a spreadsheet which deck tabs it has. */
export type DeckLister = (sheetId: string, signal: AbortSignal) => Promise<DecksReply>

/** One row of a deck tab, as the sheet holds it. */
export interface DeckRow {
  /** The sheet's row number, from 2. */
  row: number
  /** The hidden Key column: Scryfall ID, finish, condition and language. Rows can share one. */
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
  /** The moment the card was first added, in ms since 1970, or null if the cell is empty. */
  firstAdded: number | null
  lastUpdated: number | null
  /** The extra columns after the Key, by heading, for a game that has them. Notes is one. */
  extras?: Record<string, string>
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

/** One moved card: its Log id, and how many of it both decks had before and after. */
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
