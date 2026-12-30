import { beforeEach, describe, expect, test, vi } from 'vitest'
import { SETTLE_MS } from './sheets/queue.ts'
import type { TransferReply, TransferRequest } from './sheets/transport.ts'
import { canRetry, canUndo, TRANSFERS_KEY, TransferHistory } from './transferHistory.ts'
import type { NewTransfer } from './transferHistory.ts'

const card = (name: string) => ({ name, set: 'm10', collectorNumber: '1', finish: 'nonfoil', condition: 'NM', language: 'en' })
const NEW: NewTransfer = {
  sheetId: 'sheet-1',
  sheetName: 'Tim MTG Collection',
  from: 'Box',
  to: 'Hit List',
  moves: [
    { from: 'Box', to: 'Hit List', key: 'bolt|nonfoil|NM|en', quantity: 3, seen: 4 },
    { from: 'Box', to: 'Hit List', key: 'shock|nonfoil|NM|en', quantity: 1, seen: 1 },
  ],
  cards: [card('Bolt'), card('Shock')],
}
const OK: TransferReply = { type: 'ok', moves: [] }

let memory: Map<string, string>
let now: number
let ids: number
let replies: TransferReply[]
let transfer: ReturnType<typeof vi.fn<(r: TransferRequest, s: AbortSignal) => Promise<TransferReply>>>

const storage = () => ({ getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v) })
const make = () => new TransferHistory({ storage: storage(), transfer, now: () => now, uuid: () => `t${++ids}` })
const stored = () => JSON.parse(memory.get(TRANSFERS_KEY)!).records

beforeEach(() => {
  memory = new Map()
  now = 1000
  ids = 0
  replies = []
  transfer = vi.fn(async () => replies.shift() ?? OK)
})

describe('sending a transfer', () => {
  test('saves it as sending before the request, then as done', async () => {
    const history = make()
    transfer.mockImplementationOnce(async () => {
      expect(stored()[0]).toMatchObject({ id: 't1', status: 'sending', attempts: 1 })
      return OK
    })
    expect(await history.send(NEW)).toEqual(OK)
    expect(transfer).toHaveBeenCalledWith(
      { id: 't1', sheetId: 'sheet-1', from: 'Box', to: 'Hit List', moves: NEW.moves, retry: false },
      expect.any(AbortSignal),
    )
    const [record] = history.getSnapshot().records
    expect(record).toMatchObject({ status: 'done', from: 'Box', to: 'Hit List' })
    expect(record.items.map((i) => [i.logId, i.name, i.quantity])).toEqual([
      ['t1#1', 'Bolt', 3],
      ['t1#2', 'Shock', 1],
    ])
  })

  test('a refused transfer isn’t kept: nothing happened', async () => {
    replies = [{ type: 'rejected', code: 'changed', message: 'Box now has 2' }]
    const history = make()
    expect(await history.send(NEW)).toMatchObject({ type: 'rejected' })
    expect(history.getSnapshot().records).toEqual([])
  })

  test('isn’t sent when it can’t be stored', async () => {
    const history = new TransferHistory({
      storage: { getItem: () => null, setItem: () => { throw new Error('full') } },
      transfer,
    })
    expect(await history.send(NEW)).toMatchObject({ type: 'rejected', code: 'storage' })
    expect(transfer).not.toHaveBeenCalled()
    expect(history.getSnapshot().storageError).toBe(true)
  })
})

describe('when the answer is unclear', () => {
  test('an unanswered transfer can be retried, with the same id, once Google has had time to finish', async () => {
    replies = [{ type: 'temporary', message: 'Timed out', unanswered: true }]
    const history = make()
    await history.send(NEW)
    const [record] = history.getSnapshot().records
    expect(record).toMatchObject({ status: 'unknown', maybeSent: true, error: 'Timed out' })
    expect(history.retry('t1')).toBeNull()
    now += SETTLE_MS
    expect(canRetry(history.getSnapshot().records[0], now)).toBe(true)
    expect(await history.retry('t1')).toEqual(OK)
    expect(transfer).toHaveBeenLastCalledWith(expect.objectContaining({ id: 't1', retry: true }), expect.any(AbortSignal))
    expect(history.getSnapshot().records[0].status).toBe('done')
  })

  test('a failure before writing can be retried at once, and isn’t marked as maybe sent', async () => {
    replies = [{ type: 'temporary', message: 'HTTP 503', notWritten: true }]
    const history = make()
    await history.send(NEW)
    expect(history.getSnapshot().records[0]).toMatchObject({ status: 'unknown', maybeSent: false })
    await history.retry('t1')
    expect(transfer).toHaveBeenLastCalledWith(expect.objectContaining({ retry: false }), expect.any(AbortSignal))
  })

  test('one that needs a check can’t be retried, only dismissed', async () => {
    replies = [{ type: 'needs_check', message: 'Rows moved' }]
    const history = make()
    await history.send(NEW)
    expect(history.retry('t1')).toBeNull()
    history.dismiss('t1')
    expect(history.getSnapshot().records[0]).toMatchObject({ status: 'unknown', needsCheck: true, dismissed: true })
  })

  test('one still sending when the page closed is unknown after a reload', async () => {
    transfer.mockImplementationOnce(() => new Promise(() => {}))
    void make().send(NEW)
    const reloaded = make()
    expect(reloaded.getSnapshot().records[0]).toMatchObject({
      status: 'unknown',
      maybeSent: true,
      retryAfter: 1000 + SETTLE_MS,
    })
  })
})

describe('undoing one card', () => {
  test('moves just that card back, and marks only it undone', async () => {
    const history = make()
    await history.send(NEW)
    expect(await history.undo('t1', 't1#2')).toEqual(OK)
    expect(transfer).toHaveBeenLastCalledWith(
      {
        id: 't2',
        sheetId: 'sheet-1',
        from: 'Hit List',
        to: 'Box',
        moves: [{ from: 'Hit List', to: 'Box', key: 'shock|nonfoil|NM|en', quantity: 1, seen: 1 }],
        undoOf: 't1#2',
        retry: false,
      },
      expect.any(AbortSignal),
    )
    const [record] = history.getSnapshot().records
    expect(record.items.map((i) => i.undo?.status ?? null)).toEqual([null, 'done'])
    expect(canUndo(record, record.items[1])).toBe(false)
    expect(history.undo('t1', 't1#2')).toBeNull()
  })

  test('names the row by its First Added', async () => {
    const history = make()
    await history.send({ ...NEW, moves: NEW.moves.map((m, i) => ({ ...m, row: i + 2, added: 5000 + i })) })
    await history.undo('t1', 't1#2')
    expect(transfer.mock.calls.at(-1)![0].moves).toEqual([
      { from: 'Hit List', to: 'Box', key: 'shock|nonfoil|NM|en', quantity: 1, added: 5001, seen: 1 },
    ])
  })

  test('undos asked for together are sent one after another', async () => {
    const history = make()
    await history.send(NEW)
    let answer!: (reply: TransferReply) => void
    transfer.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const both = [history.undo('t1', 't1#1'), history.undo('t1', 't1#2')]
    expect(history.getSnapshot().records[0].items.map((i) => i.undo?.status)).toEqual(['sending', 'sending'])
    expect(transfer).toHaveBeenCalledTimes(2)
    answer(OK)
    expect(await Promise.all(both)).toEqual([OK, OK])
    expect(transfer).toHaveBeenCalledTimes(3)
  })

  test('only a transfer that went through can be undone', async () => {
    replies = [{ type: 'temporary', message: 'Timed out', unanswered: true }]
    const history = make()
    await history.send(NEW)
    expect(history.undo('t1', 't1#1')).toBeNull()
  })

  test('a refused undo can be tried again; an unanswered one is retried with its own id', async () => {
    const history = make()
    await history.send(NEW)
    replies = [{ type: 'rejected', code: 'changed', message: 'Hit List now has 0' }]
    await history.undo('t1', 't1#1')
    const [record] = history.getSnapshot().records
    expect(record.items[0].undo).toMatchObject({ status: 'refused', error: 'Hit List now has 0' })
    expect(canUndo(record, record.items[0])).toBe(true)

    replies = [{ type: 'temporary', message: 'Timed out', unanswered: true }]
    await history.undo('t1', 't1#1')
    now += SETTLE_MS
    await history.retryUndo('t1', 't1#1')
    expect(transfer.mock.calls.at(-1)![0]).toMatchObject({ id: 't3', retry: true, undoOf: 't1#1' })
    expect(history.getSnapshot().records[0].items[0].undo).toMatchObject({ status: 'done' })
  })
})

test('keeps the latest 50 finished transfers', async () => {
  const history = make()
  for (let i = 0; i < 52; i++) await history.send(NEW)
  const records = history.getSnapshot().records
  expect(records).toHaveLength(50)
  expect(records[0].id).toBe('t3')
})
