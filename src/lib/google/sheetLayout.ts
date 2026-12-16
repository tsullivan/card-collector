/** The sheet's layout and the cell values written into it, shared by every kind of write. */
import { game } from '../../games/current.ts'
import type { SheetTime } from './sheetTime.ts'

export type Json = Record<string, unknown>

export interface Tab {
  sheetId: number
  title: string
}

export const LOG_SHEET = 'Log'

export const COLLECTION_COLUMNS = [
  'Name', 'Kind', 'Details', 'Set', 'Set Name', 'Collector #', 'Finish', 'Condition',
  'Language', 'Quantity', 'Price USD (each)', `${game.source.name} ID`, `${game.source.name} URL`, 'Image URL',
  'First Added', 'Last Updated', 'Key',
]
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
