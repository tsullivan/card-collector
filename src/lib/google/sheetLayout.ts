/** The sheet's layout and the cell values written into it, shared by every kind of write. */
import { game } from '../../games/current.ts'
import type { SheetTime } from './sheetTime.ts'

export type Json = Record<string, unknown>

export interface Tab {
  sheetId: number
  title: string
  /** How many columns the tab's grid has, when known. Google makes a new tab 26 wide. */
  columns?: number
}

export const LOG_SHEET = 'Log'

export const COLLECTION_COLUMNS = [
  'Name', 'Kind', 'Details', 'Set', 'Set Name', 'Collector #', 'Finish', 'Condition',
  'Language', 'Quantity', 'Price USD (each)', `${game.source.name} ID`, `${game.source.name} URL`, 'Image URL',
  'First Added', 'Last Updated', 'Key',
]
/**
 * Columns after the Key, for a game whose cards have more to say, such as a comic's credits: Notes
 * for the person to fill in, then what the game's `details` give. A game without any has none, and
 * its tabs are the 17 columns above and nothing else.
 */
export const EXTRA_COLUMNS: string[] = game.details ? ['Notes', ...game.details.columns] : []
/** What a deck tab's header row holds. */
export const DECK_COLUMNS = [...COLLECTION_COLUMNS, ...EXTRA_COLUMNS]
/** Where the extra columns begin: just after the Key. */
export const EXTRA_AT = COLLECTION_COLUMNS.length

/** A column's letters, from its 0-based number: 0 is A, 26 is AA. */
export function columnLetters(index: number): string {
  let letters = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters
  return letters
}
/** Columns in a tab Google makes without being asked. Writing past them is refused. */
export const DEFAULT_COLUMNS = 26

/** Properties for a new deck tab: wide enough for the game's columns, which Google doesn't make it. */
export const deckGrid = (): Json => (DECK_COLUMNS.length > DEFAULT_COLUMNS ? { columnCount: DECK_COLUMNS.length } : {})

/**
 * What it takes for a deck tab to hold the game's columns: more columns on its grid, if it has
 * fewer. Never fewer, as that would delete the person's own. Send `requests` first in the batch,
 * and call `done` once the batch is written, so the tab isn't widened twice.
 */
export function widenDeck(tab: Tab): { requests: Json[]; done: () => void } {
  const have = tab.columns
  if (have === undefined || have >= DECK_COLUMNS.length) return { requests: [], done: () => {} }
  return {
    requests: [{ appendDimension: { sheetId: tab.sheetId, dimension: 'COLUMNS', length: DECK_COLUMNS.length - have } }],
    done: () => {
      tab.columns = DECK_COLUMNS.length
    },
  }
}

/** The last column of a deck tab, for ranges such as `A1:Q`. */
export const DECK_END = columnLetters(DECK_COLUMNS.length - 1)

/**
 * What a deck tab's header says of the extra columns: `none` when the game has none, `ok` when
 * they're there, `blank` when the cells are empty (a tab from before the game had them), and `other`
 * when someone has put something else there, which is left alone.
 */
export type ExtrasState = 'none' | 'ok' | 'blank' | 'other'
export function extrasState(header: unknown[]): ExtrasState {
  if (!EXTRA_COLUMNS.length) return 'none'
  const cells = EXTRA_COLUMNS.map((_, i) => header[EXTRA_AT + i])
  if (cells.every((c, i) => c === EXTRA_COLUMNS[i])) return 'ok'
  return blank(cells) ? 'blank' : 'other'
}

/** Writes the extra headings into a tab that lacks them. */
export const extraHeaderRequest = (tab: Tab): Json => ({
  updateCells: {
    range: { sheetId: tab.sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: EXTRA_AT, endColumnIndex: EXTRA_AT + EXTRA_COLUMNS.length },
    rows: [{ values: EXTRA_COLUMNS.map(text) }],
    fields: CELL_FIELDS,
  },
})

export const LOG_COLUMNS = ['ID', 'Time', 'Operation', 'Entry', 'Key', 'Before', 'After', 'Status', 'Result']
/** 0-based column numbers. */
export const COL = { quantity: 9, price: 10, id: 11, added: 14, updated: 15, key: 16 }
/** Columns that hold numbers or dates; the rest are text, so `+2 Mace` can't become a formula. */
export const NUMBER_COLUMNS = [9, 10, 14, 15]

export const text = (value: string): Json => ({
  userEnteredValue: { stringValue: value },
  userEnteredFormat: { numberFormat: { type: 'TEXT' } },
})
export const number = (value: number): Json => ({ userEnteredValue: { numberValue: value } })
/** A date and time, shown with its zone, as in `12/16/2026 17:05:00 "UTC"`. */
export const date = ({ serial, zone }: SheetTime): Json => ({
  userEnteredValue: { numberValue: serial },
  userEnteredFormat: {
    numberFormat: { type: 'DATE_TIME', pattern: `m/d/yyyy h:mm:ss${zone ? ` "${zone}"` : ''}` },
  },
})
export const CELL_FIELDS = 'userEnteredValue,userEnteredFormat.numberFormat'

/** Whether a header row is the app's: its first column and the given one match. */
export function hasColumns(header: unknown[], columns: string[], other: number): boolean {
  return header[0] === columns[0] && header[other] === columns[other]
}

/**
 * Whether a header row is a deck tab's for this game. The card ID column is checked too, so that
 * one game's app never writes into another's sheet.
 */
export function isDeckHeader(header: unknown[]): boolean {
  return hasColumns(header, COLLECTION_COLUMNS, COL.key) && header[COL.id] === COLLECTION_COLUMNS[COL.id]
}

export const blank = (cells: unknown[]) => cells.every((c) => c === '' || c === null || c === undefined)

/** Writes a tab's header row, freezes it, and hides one column if asked. */
export const headerRequests = (tab: Tab, columns: string[], hiddenColumn: number | null): Json[] => [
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

/** Sets one cell of a row (1-based row number). */
export const cellAt = (tab: Tab, row: number, column: number, cell: Json): Json => ({
  updateCells: {
    range: { sheetId: tab.sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: column, endColumnIndex: column + 1 },
    rows: [{ values: [cell] }],
    fields: CELL_FIELDS,
  },
})

/** Deletes one row (1-based row number). */
export const deleteRow = (tab: Tab, row: number): Json => ({
  deleteDimension: { range: { sheetId: tab.sheetId, dimension: 'ROWS', startIndex: row - 1, endIndex: row } },
})
