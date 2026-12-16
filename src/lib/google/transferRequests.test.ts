import { describe, expect, test } from 'vitest'
import { COLLECTION_COLUMNS } from './sheetLayout.ts'
import { transferRequests } from './transferRequests.ts'
import type { TransferInput } from './transferRequests.ts'

const row = (id: string, quantity: number) => {
  const cells: unknown[] = COLLECTION_COLUMNS.map(() => '')
  cells[0] = id
  cells[9] = quantity
  cells[16] = `${id}|nonfoil|NM|en`
  return cells
}
const from = { sheetId: 1, title: 'Box' }
const to = { sheetId: 2, title: 'Hit List' }
const log = { sheetId: 3, title: 'Log' }

function input(moves: [string, number][], fromRows: unknown[][], toRows: unknown[][] = [COLLECTION_COLUMNS]): TransferInput {
  return {
    request: {
      id: 't',
      sheetId: 's',
      from: 'Box',
      to: 'Hit List',
      moves: moves.map(([id, quantity]) => ({
        from: 'Box',
        to: 'Hit List',
        key: `${id}|nonfoil|NM|en`,
        quantity,
        seen: Number(fromRows.find((r) => r[0] === id)?.[9] ?? 0),
      })),
    },
    from,
    to,
    fromRows,
    toRows,
    log,
    clock: { serial: 46000, zone: 'MST' },
    timeZone: 'America/Phoenix',
  }
}

const kinds = (requests: Record<string, unknown>[]) => requests.map((r) => Object.keys(r)[0])

describe('transfer requests', () => {
  test('cell changes, then new rows, then the Log, then deletes from the bottom up', () => {
    const plan = transferRequests(
      input(
        [['a', 1], ['b', 1], ['c', 1], ['d', 1]],
        [COLLECTION_COLUMNS, row('a', 1), row('b', 2), row('c', 1), row('d', 1)],
      ),
    )
    if (!plan.ok) throw new Error(plan.reply.message)
    expect(kinds(plan.requests)).toEqual([
      'updateCells', 'updateCells', // b's quantity and time
      'appendCells', // a, b, c and d are new in Hit List
      'appendCells', // four Log rows
      'deleteDimension', 'deleteDimension', 'deleteDimension',
    ])
    const deleted = plan.requests
      .filter((r) => 'deleteDimension' in r)
      .map((r) => (r.deleteDimension as { range: { startIndex: number } }).range.startIndex)
    expect(deleted).toEqual([4, 3, 1])
    const logRows = (plan.requests[3].appendCells as { sheetId: number; rows: unknown[] })
    expect([logRows.sheetId, logRows.rows.length]).toEqual([3, 4])
  })

  test('the first row with a key is the one moved from', () => {
    const plan = transferRequests(input([['a', 1]], [COLLECTION_COLUMNS, row('a', 3), row('a', 5)]))
    if (!plan.ok) throw new Error(plan.reply.message)
    expect(plan.written).toContainEqual({ tab: from, row: 2, key: 'a|nonfoil|NM|en', deleted: false, copies: 2 })
  })

  test('a refusal plans nothing', () => {
    expect(transferRequests(input([['a', 2]], [COLLECTION_COLUMNS, row('a', 1)]))).toMatchObject({
      ok: false,
      reply: { code: 'changed' },
    })
  })
})
