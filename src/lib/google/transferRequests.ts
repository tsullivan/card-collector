/**
 * Works out the one batch that carries out a transfer, from fresh reads of both deck tabs.
 * Every check comes first, so a refused transfer writes nothing. Each moved card gets its
 * own Log row, in the same batch, so the Log always matches the decks.
 */
import { rowPlace } from '../codes.ts'
import type { MoveResult, Reply, TransferRequest } from '../sheets/transport.ts'
import {
  cellAt,
  COL,
  CELL_FIELDS,
  DECK_COLUMNS,
  EXTRA_AT,
  date,
  deleteRow,
  number,
  NUMBER_COLUMNS,
  text,
} from './sheetLayout.ts'
import type { Json, Tab } from './sheetLayout.ts'
import { sheetInstant, sheetTimeAt } from './sheetTime.ts'
import type { SheetTime } from './sheetTime.ts'

/** A row the write changes or deletes, to check afterwards that it still held its card. */
export interface WrittenRow {
  tab: Tab
  /** 1-based. */
  row: number
  key: string
  deleted: boolean
  /** Rows holding the key in that tab before the write. */
  copies: number
}

export type TransferPlan =
  | { ok: true; requests: Json[]; results: MoveResult[]; written: WrittenRow[] }
  | { ok: false; reply: Extract<Reply, { type: 'rejected' }> }

export interface TransferInput {
  request: TransferRequest
  from: Tab
  to: Tab
  /** The tabs' rows as read, header first (`A1:Q`, by rows). */
  fromRows: unknown[][]
  toRows: unknown[][]
  log: Tab
  /** Now, for First Added on new rows and Last Updated. */
  clock: SheetTime
  /** The sheet's, for naming the zone of a date copied with its row. */
  timeZone: string
  /** Both tabs have the extra columns, so a copied row takes its details with it. */
  copyExtras?: boolean
  /** The source tab has the extra columns, so its Notes are read. */
  fromExtras?: boolean
  /** The destination has, or is given, the extra columns, so it can take Notes. */
  toHoldsNotes?: boolean
}

interface Found {
  /** 1-based row number. */
  row: number
  key: string
  cells: unknown[]
  quantity: number
  /** First Added, as the moment it names, or null. */
  added: number | null
}

/** The rows holding each key, in sheet order. */
function index(rows: unknown[][], timeZone: string): Map<string, Found[]> {
  const found = new Map<string, Found[]>()
  rows.forEach((cells, i) => {
    if (i === 0) return
    const key = cells[COL.key]
    if (typeof key !== 'string' || !key) return
    const added = cells[COL.added]
    const row = {
      row: i + 1,
      key,
      cells,
      quantity: Number(cells[COL.quantity]) || 0,
      added: typeof added === 'number' ? sheetInstant(added, timeZone) : null,
    }
    const seen = found.get(key)
    if (seen) seen.push(row)
    else found.set(key, [row])
  })
  return found
}

const copiesIn = (rows: Found[] = []) => rows.reduce((sum, r) => sum + r.quantity, 0)

const nameOf = (cells: unknown[], key: string) => {
  const name = cells[0]
  if (typeof name !== 'string' || !name) return key
  const set = String(cells[3] ?? '')
  return set ? `${name} (${rowPlace(set, String(cells[5] ?? ''), String(cells[4] ?? ''))})` : name
}

/** A new destination row: a copy of the source row, with its own quantity and time. */
function copyRow(source: unknown[], quantity: number, clock: SheetTime, timeZone: string, copyExtras: boolean): Json[] {
  return DECK_COLUMNS.map((_, i): Json => {
    if (i >= EXTRA_AT) {
      const extra = copyExtras ? source[i] : ''
      return extra === undefined || extra === null || extra === '' ? {} : text(String(extra))
    }
    if (i === COL.quantity) return number(quantity)
    if (i === COL.updated) return date(clock)
    const value = source[i] ?? ''
    if (NUMBER_COLUMNS.includes(i)) {
      if (typeof value !== 'number') return {}
      return i === COL.added ? date(sheetTimeAt(value, timeZone)) : number(value)
    }
    // Text, as an entry writes it, so `+2 Mace` can't become a formula.
    return text(String(value))
  })
}

const refuse = (code: string, message: string): TransferPlan => ({
  ok: false,
  reply: { type: 'rejected', code, message },
})

export function transferRequests(input: TransferInput): TransferPlan {
  const { request, from, to, fromRows, toRows, log, clock, timeZone, copyExtras = false, fromExtras = false, toHoldsNotes = false } = input
  const { id, moves, undoOf } = request
  const sources = index(fromRows, timeZone)
  const targets = index(toRows, timeZone)

  // Everything is checked before anything is planned.
  /** How many are left in each source row, by row number. */
  const left = new Map<number, number>()
  const leftIn = (r: Found) => left.get(r.row) ?? r.quantity
  const chosen: Found[] = []
  for (const move of moves) {
    // The date says which of a card's rows is meant, and the row number which of two with one date.
    const rows = (sources.get(move.key) ?? []).filter((r) => move.added === undefined || r.added === move.added)
    const source =
      rows.find((r) => r.row === move.row) ??
      rows.find((r) => r.quantity >= move.seen && leftIn(r) >= move.quantity) ??
      rows[0]
    if (!source) {
      return refuse('missing_row', `“${from.title}” has no row for ${move.key}. Refresh and try again.`)
    }
    if (source.quantity < move.seen || leftIn(source) < move.quantity) {
      const name = nameOf(source.cells, move.key)
      return refuse(
        'changed',
        `“${from.title}” now has ${source.quantity} of ${name}, not ${move.seen}. Refresh and try again.`,
      )
    }
    left.set(source.row, leftIn(source) - move.quantity)
    chosen.push(source)
  }
  const moved = [...new Set(chosen)]

  // A row that is moved away whole is deleted, and its Notes would go with it. They go to the
  // destination's row, so there must be a Notes column to take them.
  const notesOf = (cells: unknown[]) => (fromExtras ? String(cells[EXTRA_AT] ?? '').trim() : '')
  for (const source of moved) {
    if (leftIn(source) === 0 && notesOf(source.cells) && !toHoldsNotes) {
      return refuse(
        'notes_lost',
        `Moving all of ${nameOf(source.cells, source.key)} would delete its Notes, and “${to.title}” has no Notes column to keep them in. Copy the Notes first, or move fewer.`,
      )
    }
  }

  // Each deck's copies as each move leaves them, so several moves of one card add up.
  const fromNow = new Map<string, number>()
  const toNow = new Map<string, number>()
  const results: MoveResult[] = []
  const logRows: Json[] = []
  moves.forEach((move, i) => {
    const source = chosen[i]
    const fromBefore = fromNow.get(move.key) ?? copiesIn(sources.get(move.key))
    const toBefore = toNow.get(move.key) ?? copiesIn(targets.get(move.key))
    const result: MoveResult = {
      logId: `${id}#${i + 1}`,
      key: move.key,
      from: { before: fromBefore, after: fromBefore - move.quantity },
      to: { before: toBefore, after: toBefore + move.quantity },
    }
    fromNow.set(move.key, result.from.after)
    toNow.set(move.key, result.to.after)
    results.push(result)
    const cells = source.cells
    const entry = {
      from: from.title,
      to: to.title,
      quantity: move.quantity,
      name: String(cells[0] ?? ''),
      set: String(cells[3] ?? ''),
      collectorNumber: String(cells[5] ?? ''),
      finish: String(cells[6] ?? ''),
      condition: String(cells[7] ?? ''),
      language: String(cells[8] ?? ''),
      ...(undoOf ? { undoOf } : {}),
    }
    const logged = { ok: true, action: 'transferred', from: result.from, to: result.to }
    logRows.push({
      values: [
        text(result.logId),
        date(clock),
        text('transfer'),
        text(JSON.stringify(entry)),
        text(move.key),
        number(result.from.before),
        number(result.from.after),
        text('done'),
        text(JSON.stringify(logged)),
      ],
    })
  })

  // Cell changes first, then new rows, then the Log, then deletes from the bottom up, so no
  // request's row number is shifted by an earlier one.
  const updates: Json[] = []
  const appends: Json[] = []
  const deletes: { row: number; request: Json }[] = []
  const written: WrittenRow[] = []
  // Copies only join a row with the same First Added, such as when an undo puts them back, so
  // every row's date stays true.
  const joined = new Map<Found, { quantity: number; notes: string[] }>()
  for (const source of moved) {
    const { row, key, cells } = source
    const after = leftIn(source)
    const quantity = source.quantity - after
    const target = targets.get(key)?.find((t) => t.added === source.added)
    if (target) {
      const kept = String(target.cells[EXTRA_AT] ?? '').trim()
      const join = joined.get(target) ?? { quantity: target.quantity, notes: kept ? [kept] : [] }
      join.quantity += quantity
      // The source row is gone once its last copy has moved, so its Notes join the destination's.
      const notes = notesOf(cells)
      if (notes && after === 0 && !join.notes.some((n) => n.includes(notes))) join.notes.push(notes)
      joined.set(target, join)
    } else {
      appends.push({ values: copyRow(cells, quantity, clock, timeZone, copyExtras) })
    }
    if (after === 0) {
      deletes.push({ row, request: deleteRow(from, row) })
    } else {
      updates.push(cellAt(from, row, COL.quantity, number(after)), cellAt(from, row, COL.updated, date(clock)))
    }
    written.push({ tab: from, row, key, deleted: after === 0, copies: sources.get(key)!.length })
  }
  for (const [{ row, key, cells }, { quantity, notes }] of joined) {
    updates.push(cellAt(to, row, COL.quantity, number(quantity)), cellAt(to, row, COL.updated, date(clock)))
    const allNotes = notes.join('\n')
    if (toHoldsNotes && allNotes !== String(cells[EXTRA_AT] ?? '').trim()) updates.push(cellAt(to, row, EXTRA_AT, text(allNotes)))
    written.push({ tab: to, row, key, deleted: false, copies: targets.get(key)!.length })
  }
  deletes.sort((a, b) => b.row - a.row)

  const requests: Json[] = [
    ...updates,
    ...(appends.length ? [{ appendCells: { sheetId: to.sheetId, rows: appends, fields: CELL_FIELDS } }] : []),
    { appendCells: { sheetId: log.sheetId, rows: logRows, fields: CELL_FIELDS } },
    ...deletes.map((d) => d.request),
  ]
  return { ok: true, requests, results, written }
}
