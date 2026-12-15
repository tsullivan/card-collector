import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { loadCodeGs } from '../../test/fakeAppsScript.ts'
import { payload } from '../../test/fixtures.ts'
import { statusText } from '../entryText.ts'
import { faultyFetch, parseFaults } from '../devFaults.ts'
import { holdSingleTab } from '../singleTab.ts'
import { HISTORY_LIMIT, MAX_ATTEMPTS, recentEntries, SETTLE_MS, SheetQueue, STORAGE_KEY } from './queue.ts'
import type { QueueItem } from './queue.ts'
import { classifyDecksReply, classifyReply, createDeckLister, createTransport, scriptEntry } from './transport.ts'
import type { DeckLister, DecksReply, Reply, SendRequest, Transport } from './transport.ts'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function memoryStorage(initial?: string) {
  const data = new Map<string, string>(initial ? [[STORAGE_KEY, initial]] : [])
  return {
    broken: false,
    getItem: (key: string) => data.get(key) ?? null,
    setItem(key: string, value: string) {
      if (this.broken) throw new Error('QuotaExceededError')
      data.set(key, value)
    },
  }
}

const OK: Reply = { type: 'ok', action: 'appended', quantity: 1 }
const TEMP: Reply = { type: 'temporary', message: 'HTTP 503' }

/** Replies are used in order; the last one repeats. 'hang' never answers. */
function scripted(...replies: (Reply | 'hang')[]) {
  const sent: SendRequest[] = []
  const signals: AbortSignal[] = []
  const transport: Transport = (request, signal) => {
    sent.push(structuredClone(request))
    signals.push(signal)
    const reply = replies.length > 1 ? replies.shift()! : replies[0]
    return reply === 'hang' ? new Promise(() => {}) : Promise.resolve(reply)
  }
  return { transport, sent, signals, replies }
}

let ids = 0
function makeQueue(transport: Transport | null, storage = memoryStorage()) {
  return new SheetQueue({ storage, transport, random: () => 1, uuid: () => `q${++ids}` })
}
const run = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const items = (q: SheetQueue) => q.getSnapshot().items
const entry = (q: SheetQueue, i = 0) => recentEntries(items(q))[i]
/** Long enough for every retry. */
const EXHAUST = 5 * 60_000

describe('queue', () => {
  test('sends in order, one at a time', async () => {
    const s = scripted(OK)
    const q = makeQueue(s.transport)
    q.start()
    q.add(payload({ name: 'a' }))
    q.add(payload({ name: 'b' }))
    await run()
    expect(s.sent.map((r) => r.entry.name)).toEqual(['a', 'b'])
    expect(items(q).map((i) => i.status)).toEqual(['saved', 'saved'])
    expect(q.hasUnsaved()).toBe(false)
  })

  test('saves the attempt before sending', async () => {
    const storage = memoryStorage()
    const seen: QueueItem[] = []
    const q = makeQueue(async () => {
      seen.push(JSON.parse(storage.getItem(STORAGE_KEY)!).items[0])
      return OK
    }, storage)
    q.start()
    q.add(payload())
    await run()
    expect(seen[0]).toMatchObject({ status: 'sending', attempts: 1 })
  })

  test('survives a reload, including an item that was sending', async () => {
    const storage = memoryStorage()
    const first = scripted('hang')
    const q = makeQueue(first.transport, storage)
    q.start()
    q.add(payload())
    q.add(payload({ name: 'second' }))
    await run()
    expect(items(q)[0].status).toBe('sending')
    q.stop()

    const second = scripted(OK)
    const reloaded = makeQueue(second.transport, storage)
    expect(items(reloaded)[0]).toMatchObject({ status: 'pending', attempts: 1, maybeSent: true })
    reloaded.start()
    // The unanswered request may still be running at Google, so it isn't sent again yet.
    await run(SETTLE_MS - 1)
    expect(second.sent).toHaveLength(0)
    await run(1)
    expect(second.sent[0]).toMatchObject({ id: first.sent[0].id, retry: true })
    expect(items(reloaded).map((i) => i.status)).toEqual(['saved', 'saved'])
  })

  test('retries temporary failures with the same id and backoff', async () => {
    const s = scripted(TEMP, TEMP, OK)
    const q = makeQueue(s.transport)
    q.start()
    q.add(payload())
    await run()
    expect(s.sent).toHaveLength(1)
    await run(999)
    expect(s.sent).toHaveLength(1)
    await run(1)
    expect(s.sent).toHaveLength(2)
    await run(2000)
    expect(new Set(s.sent.map((r) => r.id)).size).toBe(1)
    expect(items(q)[0].status).toBe('saved')
  })

  test("adding more entries doesn't cut a backoff short, but coming online does", async () => {
    const s = scripted(TEMP)
    const q = makeQueue(s.transport)
    q.start()
    q.add(payload())
    await run()
    q.add(payload())
    q.add(payload())
    await run()
    expect(s.sent).toHaveLength(1)
    q.wake()
    await run()
    expect(s.sent).toHaveLength(2)
  })

  test('marks rejected entries failed and carries on', async () => {
    const s = scripted({ type: 'rejected', code: 'invalid', message: 'Bad finish' }, OK)
    const q = makeQueue(s.transport)
    q.start()
    q.add(payload())
    q.add(payload())
    await run()
    expect(items(q).map((i) => i.status)).toEqual(['failed', 'saved'])
    expect(s.sent).toHaveLength(2)
  })

  test('marks exhausted retries unknown, and retries them with the same id', async () => {
    const s = scripted(TEMP)
    const q = makeQueue(s.transport)
    q.start()
    q.add(payload())
    await run(EXHAUST)
    expect(s.sent).toHaveLength(MAX_ATTEMPTS)
    expect(items(q)[0].status).toBe('unknown')
    expect(q.hasUnsaved()).toBe(true)

    s.replies[0] = OK
    q.retry(entry(q).retryId!)
    await run()
    expect(s.sent.at(-1)!.id).toBe(s.sent[0].id)
    expect(items(q)[0].status).toBe('saved')
  })

  test('times out a hung request', async () => {
    const s = scripted('hang', OK)
    const q = makeQueue(s.transport)
    q.start()
    q.add(payload())
    await run(29_999)
    expect(s.signals[0].aborted).toBe(false)
    await run(1)
    expect(s.signals[0].aborted).toBe(true)
    // Google may still apply it, so the retry waits until it would have finished.
    await run(SETTLE_MS - 30_000 - 1)
    expect(s.sent).toHaveLength(1)
    await run(1)
    expect(s.sent[1]).toMatchObject({ id: s.sent[0].id, retry: true })
    expect(items(q)[0].status).toBe('saved')
  })

  test('waits after a request that got no answer, even when coming online', async () => {
    const s = scripted({ type: 'temporary', message: 'Network error', unanswered: true }, OK)
    const q = makeQueue(s.transport)
    q.start()
    q.add(payload())
    await run()
    q.wake()
    await run(SETTLE_MS - 1)
    expect(s.sent).toHaveLength(1)
    await run(1)
    expect(s.sent).toHaveLength(2)
    expect(s.sent.map((r) => r.retry)).toEqual([false, true])
  })

  test('resends at once after a failure that wrote nothing', async () => {
    const s = scripted({ type: 'temporary', message: 'Network error', notWritten: true }, OK)
    const q = makeQueue(s.transport)
    q.start()
    q.add(payload())
    await run()
    q.wake()
    await run()
    expect(s.sent.map((r) => r.retry)).toEqual([false, false])
    expect(items(q)[0].status).toBe('saved')
  })

  test('a reply that needs checking explains what to check', async () => {
    const q = makeQueue(scripted({ type: 'needs_check', message: 'Check Moopsy' }).transport)
    q.start()
    q.add(payload())
    await run()
    expect(items(q)[0]).toMatchObject({ status: 'unknown', needsCheck: true, error: 'Check Moopsy' })
  })

  test('suggests checking the deployment after repeated non-JSON replies', async () => {
    const s = scripted({ type: 'temporary', message: 'html', nonJson: true })
    const q = makeQueue(s.transport)
    q.start()
    q.add(payload())
    await run(10_000)
    expect(q.getSnapshot().nonJsonReplies).toBe(true)
  })

  describe('undo', () => {
    test('never sent: removed without contacting the sheet', async () => {
      const s = scripted(OK)
      const q = makeQueue(s.transport)
      q.add(payload())
      expect(q.undo(items(q)[0].id)).toBe(true)
      q.start()
      await run()
      expect(s.sent).toHaveLength(0)
      expect(entry(q).undo).toBe('undone')
      expect(q.hasUnsaved()).toBe(false)
    })

    test('failed: removed locally', async () => {
      const s = scripted({ type: 'rejected', code: 'invalid', message: 'no' })
      const q = makeQueue(s.transport)
      q.start()
      q.add(payload())
      await run()
      q.undo(items(q)[0].id)
      await run()
      expect(s.sent).toHaveLength(1)
      expect(entry(q).undo).toBe('undone')
    })

    test('saved: queues an adjustment with a new id', async () => {
      const s = scripted(OK)
      const q = makeQueue(s.transport)
      q.start()
      q.add(payload({ quantity: 3 }))
      await run()
      s.replies[0] = 'hang'
      q.undo(items(q)[0].id)
      await run()
      expect(s.sent[1]).toMatchObject({ op: 'adjust', entry: { quantity: -3 } })
      expect(s.sent[1].id).not.toBe(s.sent[0].id)
      expect(entry(q).undo).toBe('undoing')
      s.replies[0] = OK
      await run(SETTLE_MS)
      expect(entry(q).undo).toBe('undone')
    })

    test.each(['sending', 'retrying', 'unknown'] as const)(
      '%s: confirms the same id, then subtracts',
      async (state) => {
        const s = scripted(state === 'sending' ? 'hang' : TEMP)
        const q = makeQueue(s.transport)
        q.start()
        q.add(payload())
        await run(state === 'unknown' ? EXHAUST : 0)
        const id = items(q)[0].id
        expect(q.undo(id)).toBe(true)
        expect(items(q)[0].undoRequested).toBe(true)
        expect(entry(q).undo).toBe('undoing')
        expect(q.undo(id)).toBe(false)
        s.replies[0] = OK
        await run(EXHAUST)
        const adds = s.sent.filter((r) => r.op === 'add')
        expect(new Set(adds.map((r) => r.id))).toEqual(new Set([id]))
        expect(s.sent.at(-1)!.op).toBe('adjust')
        expect(entry(q).undo).toBe('undone')
      },
    )

    test('an entry can only be undone once', async () => {
      const s = scripted(OK)
      const q = makeQueue(s.transport)
      q.start()
      q.add(payload())
      await run()
      expect(q.undoLast()).not.toBeNull()
      await run()
      expect(q.undoLast()).toBeNull()
      expect(s.sent).toHaveLength(2)
    })

    test('reports an unconfirmed, failed or hand-fix undo', async () => {
      const s = scripted(OK)
      const q = makeQueue(s.transport)
      q.start()
      q.add(payload())
      await run()
      s.replies[0] = TEMP
      q.undo(items(q)[0].id)
      await run(EXHAUST)
      expect(entry(q).undo).toBe('undo_unconfirmed')
      expect(entry(q).retryId).toBe(items(q)[1].id)
      s.replies[0] = { type: 'rejected', code: 'missing_row', message: 'gone' }
      q.retry(entry(q).retryId!)
      await run()
      expect(entry(q).undo).toBe('undo_failed')
      expect(entry(q).canUndo).toBe(false)
    })

    test('needing a manual check overrides undo: no retry and no subtraction', async () => {
      const s = scripted(TEMP, { type: 'needs_check' })
      const q = makeQueue(s.transport)
      q.start()
      q.add(payload())
      await run()
      q.undo(items(q)[0].id)
      await run(EXHAUST)
      expect(s.sent).toHaveLength(2)
      expect(items(q)).toHaveLength(1)
      expect(entry(q)).toMatchObject({ undo: 'undo_failed', retryId: null, canUndo: false })
      expect(q.hasUnsaved()).toBe(true)
      q.dismiss(entry(q).dismissId!)
      expect(q.hasUnsaved()).toBe(false)
    })

    test('a lost reply followed by undo leaves the original quantity', async () => {
      const gs = loadCodeGs()
      gs.doPost({ token: 'secret', id: 'before', op: 'add', entry: scriptEntry(payload({ quantity: 4 })) })
      const sheetFetch = (async (_url: unknown, init?: RequestInit) =>
        new Response(JSON.stringify(gs.doPost(init!.body as string)))) as typeof fetch
      const faulty = faultyFetch(sheetFetch, parseFaults('?faults=sheets:lostreplyx1'))
      const q = makeQueue(createTransport('https://sheet', 'secret', faulty))
      q.start()
      q.add(payload({ quantity: 2 }))
      await run()
      expect(gs.rows()[0][9]).toBe(6)
      q.undo(items(q)[0].id)
      await run(EXHAUST)
      expect(gs.rows()[0][9]).toBe(4)
      expect(entry(q).undo).toBe('undone')
    })
  })

  describe('bad token', () => {
    const BAD: Reply = { type: 'bad_token' }

    test('pauses the whole queue', async () => {
      const s = scripted(BAD)
      const q = makeQueue(s.transport)
      q.start()
      q.add(payload())
      q.add(payload())
      await run(EXHAUST)
      q.wake()
      await run()
      expect(s.sent).toHaveLength(1)
      expect(q.getSnapshot().paused).toBe('bad_token')
      expect(items(q)[0]).toMatchObject({ status: 'pending', attempts: 0 })
    })

    test('an item with an earlier attempt waits too, and is resent with its id after sign-in', async () => {
      const s = scripted(TEMP, BAD, OK)
      const q = makeQueue(s.transport)
      q.start()
      q.add(payload())
      await run(EXHAUST)
      expect(items(q)[0]).toMatchObject({ status: 'pending', maybeSent: true })
      expect(s.sent).toHaveLength(2)
      q.resume()
      await run()
      expect(s.sent[2]).toMatchObject({ id: s.sent[0].id, retry: true })
      expect(items(q)[0].status).toBe('saved')
    })

    test('waiting doesn’t use up retries', async () => {
      const s = scripted(TEMP, TEMP, TEMP, BAD, TEMP)
      const q = makeQueue(s.transport)
      q.start()
      q.add(payload())
      await run(EXHAUST)
      q.resume()
      await run(EXHAUST)
      expect(s.sent).toHaveLength(4 + MAX_ATTEMPTS)
      expect(items(q)[0].status).toBe('unknown')
    })
  })

  describe('a sheet that can’t be used', () => {
    const BLOCKED: Reply = { type: 'blocked', message: 'This app can’t open the sheet.' }
    /** Replies by sheet: 'a' is blocked until `open` is set. */
    function bySheet() {
      const s = { sent: [] as SendRequest[], open: false }
      const transport: Transport = async (request) => {
        s.sent.push(structuredClone(request))
        return request.entry.sheetId === 'a' && !s.open ? BLOCKED : OK
      }
      return { s, transport }
    }

    test('holds that sheet’s entries, while other sheets save', async () => {
      const t = bySheet()
      const q = makeQueue(t.transport)
      q.start()
      q.add(payload({ sheetId: 'a', sheetName: 'Tim', name: 'one' }))
      q.add(payload({ sheetId: 'b', name: 'two' }))
      q.add(payload({ sheetId: 'a', sheetName: 'Tim', name: 'three' }))
      await run(EXHAUST)
      expect(t.s.sent.map((r) => r.entry.name)).toEqual(['one', 'two'])
      expect(items(q).map((i) => i.status)).toEqual(['pending', 'saved', 'pending'])
      expect(q.getSnapshot().blocked).toEqual([
        { sheetId: 'a', sheetName: 'Tim', message: 'This app can’t open the sheet.', count: 2 },
      ])
      expect(q.getSnapshot().paused).toBeNull()
      expect(items(q)[0].attempts).toBe(0)
    })

    test('trying again sends them, once the sheet can be opened', async () => {
      const t = bySheet()
      const q = makeQueue(t.transport)
      q.start()
      q.add(payload({ sheetId: 'a' }))
      await run()
      t.s.open = true
      q.retrySheet('a')
      await run()
      expect(items(q)[0].status).toBe('saved')
      expect(q.getSnapshot().blocked).toEqual([])
    })

    test('a sign-in or a newly chosen sheet tries again too', async () => {
      const t = bySheet()
      const q = makeQueue(t.transport)
      q.start()
      q.add(payload({ sheetId: 'a' }))
      await run()
      t.s.open = true
      q.resume()
      await run()
      expect(items(q)[0].status).toBe('saved')
    })

    test('giving up marks them not saved, or to check if an attempt may have saved one', async () => {
      const replies: Reply[] = [TEMP, BLOCKED]
      const q = makeQueue(async () => replies.shift() ?? BLOCKED)
      q.start()
      q.add(payload({ sheetId: 'a', name: 'maybe' }))
      q.add(payload({ sheetId: 'a', name: 'never' }))
      await run(EXHAUST)
      expect(q.getSnapshot().blocked[0].count).toBe(2)
      q.abandonSheet('a')
      expect(items(q).map((i) => i.status)).toEqual(['unknown', 'failed'])
      expect(items(q)[1].error).toContain('Not saved')
      expect(q.getSnapshot().blocked).toEqual([])
      expect(q.hasUnsaved()).toBe(true)
    })
  })

  test('sends nothing when the web app URL is missing', async () => {
    const q = makeQueue(null)
    q.start()
    q.add(payload())
    await run()
    expect(q.getSnapshot().paused).toBe('not_configured')
    expect(items(q)[0].status).toBe('pending')
  })

  test('trimming history never drops unfinished items', async () => {
    const done = (i: number): Partial<QueueItem> => ({ id: `done${i}`, status: 'saved' })
    const base = (extra: Partial<QueueItem>) => ({
      op: 'add', payload: payload(), attempts: 1, retryBase: 0, maybeSent: false,
      undoRequested: false, result: null, createdAt: 0, ...extra,
    })
    const stored = [
      base({ id: 'unknown', status: 'unknown' }),
      base({ id: 'undo-pending', status: 'saved', undoRequested: true, adjustId: 'adj' }),
      base({ id: 'adj', op: 'adjust', status: 'unknown', undoOf: 'undo-pending' }),
      ...Array.from({ length: HISTORY_LIMIT + 20 }, (_, i) => base(done(i))),
    ]
    const q = makeQueue(scripted(OK).transport, memoryStorage(JSON.stringify({ items: stored })))
    q.add(payload())
    const kept = items(q).map((i) => i.id)
    expect(kept).toContain('unknown')
    expect(kept).toContain('undo-pending')
    expect(kept).toContain('adj')
    expect(kept.filter((id) => id.startsWith('done'))).toHaveLength(HISTORY_LIMIT)
    expect(kept).not.toContain('done0')
  })

  test('a storage failure blocks new entries and sends nothing unrecorded', async () => {
    const storage = memoryStorage()
    const s = scripted(OK)
    const q = makeQueue(s.transport, storage)
    q.add(payload())
    storage.broken = true
    q.start()
    await run()
    expect(s.sent).toHaveLength(0)
    expect(q.add(payload())).toBe(false)
    expect(items(q)).toHaveLength(1)
    expect(q.getSnapshot().storageError).toBe(true)
    storage.broken = false
    expect(q.add(payload())).toBe(true)
    await run()
    expect(q.getSnapshot().storageError).toBe(false)
    expect(s.sent).toHaveLength(2)
  })

  test("doesn't overwrite a saved queue it can't read", () => {
    const storage = memoryStorage('{broken')
    const q = makeQueue(scripted(OK).transport, storage)
    expect(q.add(payload())).toBe(false)
    expect(storage.getItem(STORAGE_KEY)).toBe('{broken')
  })
})

describe('sheet totals and +1', () => {
  /** A queue saving into the real Code.gs. `fail` answers the next requests. */
  function sheetQueue(storage = memoryStorage()) {
    const gs = loadCodeGs()
    const real = createTransport('https://sheet', 'secret', (async (_u: unknown, init?: RequestInit) =>
      new Response(JSON.stringify(gs.doPost(init!.body as string)))) as typeof fetch)
    const fail: Reply[] = []
    const q = makeQueue(async (request, signal) => fail.shift() ?? real(request, signal), storage)
    q.start()
    return { gs, q, fail }
  }
  const totals = (q: SheetQueue) => recentEntries(items(q)).map((e) => e.sheetTotal)
  const addOne = async (q: SheetQueue, overrides = {}) => {
    q.add(payload(overrides))
    await run()
  }

  test('only the newest entry for a row shows its total, including after undo', async () => {
    const { q, gs } = sheetQueue()
    await addOne(q)
    expect(totals(q)).toEqual([1])
    await addOne(q)
    expect(totals(q)).toEqual([2, null])
    q.undo(entry(q).item.id)
    await run()
    expect(totals(q)).toEqual([1, null])
    expect(statusText(entry(q))).toBe('undone · sheet total 1')
    expect(gs.rows()[0][9]).toBe(1)
  })

  test('different rows have their own totals', async () => {
    const { q } = sheetQueue()
    await addOne(q, { quantity: 3 })
    await addOne(q, { finish: 'foil' })
    expect(totals(q)).toEqual([1, 3])
    await addOne(q)
    expect(totals(q)).toEqual([4, 1, null])
    expect(statusText(entry(q))).toBe('merged · sheet total 4')
  })

  test('is hidden while a save for the row is waiting or unconfirmed', async () => {
    const { q, fail } = sheetQueue()
    await addOne(q)
    fail.push(...Array<Reply>(MAX_ATTEMPTS).fill(TEMP))
    q.add(payload())
    await run()
    expect(totals(q)).toEqual([null, null])
    await run(EXHAUST)
    expect(entry(q).item.status).toBe('unknown')
    expect(totals(q)).toEqual([null, null])
    // Still in doubt once dismissed: that save may or may not be in the sheet.
    q.dismiss(entry(q).dismissId!)
    expect(totals(q)).toEqual([null, null])
    // A later save reports what the row really holds.
    await addOne(q)
    expect(totals(q)).toEqual([2, null, null])
  })

  test('is hidden after retrying an unconfirmed save, until a newer save', async () => {
    const { q, fail } = sheetQueue()
    fail.push(...Array<Reply>(MAX_ATTEMPTS).fill(TEMP))
    q.add(payload())
    await run(EXHAUST)
    q.retry(entry(q).retryId!)
    await run()
    expect(entry(q).item.status).toBe('saved')
    expect(totals(q)).toEqual([null])
    await addOne(q)
    expect(totals(q)).toEqual([2, null])
  })

  test('a stale reply that a retried save overtook is not shown', async () => {
    const stored = (extra: Partial<QueueItem>) => ({
      op: 'add', payload: payload(), status: 'saved', attempts: 1, retryBase: 0, maybeSent: false,
      undoRequested: false, createdAt: 0, ...extra,
    })
    const q = makeQueue(
      scripted(OK).transport,
      memoryStorage(JSON.stringify({ items: [
        stored({ id: 'a', retryBase: 8, savedOrder: 1, result: { action: 'merged', quantity: 2 } }),
        // Lost its first reply, so this may be the answer from before 'a' was saved.
        stored({ id: 'b', maybeSent: true, savedOrder: 2, result: { action: 'appended', quantity: 1 } }),
      ] })),
    )
    expect(totals(q)).toEqual([null, null])
  })

  test('is hidden after a failed undo shows the sheet differs', async () => {
    const { q, gs } = sheetQueue()
    await addOne(q)
    // The row is deleted by hand, so the undo finds nothing.
    gs.sheets.get('Collection')!.rows.splice(1)
    q.undo(entry(q).item.id)
    await run()
    expect(entry(q).undo).toBe('undo_failed')
    expect(totals(q)).toEqual([null])
  })

  test('entries stored by an earlier version still load', () => {
    const old = (id: string, quantity: number) => ({
      id, op: 'add', payload: payload(), status: 'saved', attempts: 1, retryBase: 0,
      maybeSent: false, undoRequested: false, createdAt: 0, result: { action: 'merged', quantity },
    })
    const q = makeQueue(
      scripted(OK).transport,
      memoryStorage(JSON.stringify({ items: [old('a', 1), old('b', 2)] })),
    )
    expect(totals(q)).toEqual([2, null])
  })

  test('+1 is offered unless the entry failed or is being undone', async () => {
    const s = scripted(OK)
    const q = makeQueue(s.transport)
    q.start()
    q.add(payload())
    expect(entry(q).canRepeat).toBe(true)
    await run()
    expect(entry(q).canRepeat).toBe(true)
    s.replies[0] = TEMP
    q.undo(items(q)[0].id)
    await run()
    expect(entry(q)).toMatchObject({ undo: 'undoing', canRepeat: false })
    await run(EXHAUST)
    expect(entry(q)).toMatchObject({ undo: 'undo_unconfirmed', canRepeat: false })
    s.replies[0] = { type: 'rejected', code: 'invalid', message: 'no' }
    q.add(payload())
    await run()
    expect(entry(q)).toMatchObject({ item: { status: 'failed' }, canRepeat: false })
    s.replies[0] = TEMP
    q.add(payload())
    await run(EXHAUST)
    expect(entry(q)).toMatchObject({ item: { status: 'unknown' }, canRepeat: true })
  })
})

describe('decks', () => {
  /** The real Code.gs behind the old transport, which knows one sheet. */
  function sheet() {
    const gs = loadCodeGs()
    const doFetch = (async (_url: unknown, init?: RequestInit) =>
      new Response(JSON.stringify(gs.doPost(init!.body as string)))) as typeof fetch
    return {
      gs,
      transport: createTransport('https://sheet', 'secret', doFetch),
      listDecks: createDeckLister('https://sheet', 'secret', doFetch),
    }
  }
  function makeDeckQueue(
    transport: Transport,
    listDecks: DeckLister,
    storage = memoryStorage(),
  ) {
    const q = new SheetQueue({ storage, transport, listDecks, random: () => 1, uuid: () => `d${++ids}` })
    q.setSheet('sheet-1')
    return q
  }
  const burn = (extra: Parameters<typeof payload>[0] = {}) => payload({ deck: 'Burn', ...extra })

  test('learns the deck tabs, then writes each deck to its tab', async () => {
    const s = sheet()
    s.gs.doPost({ token: 'secret', id: 'x', op: 'add', entry: scriptEntry(payload({ deck: 'Elves' })) })
    const q = makeDeckQueue(s.transport, s.listDecks)
    expect(q.getSnapshot().sheetDecks).toBeNull()
    expect((await q.syncDecks())?.type).toBe('ok')
    expect(q.getSnapshot().sheetDecks).toEqual(['Collection', 'Elves'])
    q.add(burn({ quantity: 2 }))
    q.add(payload())
    q.start()
    await run()
    // Saving the first card made the Burn tab.
    expect(q.getSnapshot().sheetDecks).toEqual(['Collection', 'Elves', 'Burn'])
    expect(items(q).map((i) => i.status)).toEqual(['saved', 'saved'])
    expect(s.gs.rows('Burn')[0][9]).toBe(2)
    expect(s.gs.rows()).toHaveLength(1)
    // An undo goes to the same tab.
    q.undo(items(q)[0].id)
    await run()
    expect(s.gs.rows('Burn')).toHaveLength(0)
    expect(s.gs.rows()).toHaveLength(1)
  })

  test('entries are not held up while the deck list is slow', async () => {
    const s = sheet()
    const q = makeDeckQueue(s.transport, () => new Promise(() => {}))
    q.start()
    void q.syncDecks()
    q.add(burn())
    await run()
    expect(items(q)[0].status).toBe('saved')
  })

  test('a rejected token on the deck check pauses the queue', async () => {
    const s = sheet()
    const q = makeDeckQueue(s.transport, async () => ({ type: 'bad_token' }))
    q.start()
    expect((await q.syncDecks())?.type).toBe('bad_token')
    q.add(payload())
    await run(EXHAUST)
    expect(q.getSnapshot().paused).toBe('bad_token')
    expect(s.gs.rows()).toHaveLength(0)
  })

  test("a manual sync updates the list, reports failures, and doesn't hold up entries", async () => {
    const s = sheet()
    let next: DecksReply | 'hang' | null = null
    const q = makeDeckQueue(s.transport, (id, signal) =>
      next === 'hang' ? new Promise(() => {}) : next ? Promise.resolve(next) : s.listDecks(id, signal),
    )
    q.start()
    await run()
    s.gs.doPost({ token: 'secret', id: 'x', op: 'add', entry: scriptEntry(burn()) })
    expect(await q.syncDecks()).toEqual({ type: 'ok', decks: ['Collection', 'Burn'] })
    expect(q.getSnapshot().sheetDecks).toEqual(['Collection', 'Burn'])

    next = { type: 'temporary', message: 'HTTP 503' }
    expect((await q.syncDecks())?.type).toBe('temporary')
    expect(q.getSnapshot().sheetDecks).toEqual(['Collection', 'Burn'])

    next = 'hang'
    const pending = q.syncDecks()
    q.add(payload())
    await run()
    expect(items(q)[0].status).toBe('saved')
    await run(30_000)
    expect((await pending)?.type).toBe('temporary')
  })

  test('a tab made while a sync is under way stays listed; a later sync can drop it', async () => {
    const s = sheet()
    let answer: (reply: DecksReply) => void = () => {}
    let hold = false
    const q = makeDeckQueue(s.transport, (id, signal) =>
      hold ? new Promise((resolve) => (answer = resolve)) : s.listDecks(id, signal),
    )
    q.start()
    await run()
    hold = true
    const first = q.syncDecks()
    q.add(burn())
    await run()
    // Listed before the save.
    answer({ type: 'ok', decks: ['Collection'] })
    await first
    expect(q.getSnapshot().sheetDecks).toEqual(['Collection', 'Burn'])

    const second = q.syncDecks()
    answer({ type: 'ok', decks: ['Collection'] })
    await second
    expect(q.getSnapshot().sheetDecks).toEqual(['Collection'])
  })

  test('without a sheet, a sync reports nothing to sync', async () => {
    const q = makeQueue(null)
    expect(await q.syncDecks()).toBeNull()
    const s = sheet()
    const chosen = makeDeckQueue(s.transport, s.listDecks)
    chosen.setSheet(null)
    expect(await chosen.syncDecks()).toBeNull()
  })

  test('changing the sheet clears the deck list, and an answer about the old sheet is dropped', async () => {
    const s = sheet()
    let answer: (reply: DecksReply) => void = () => {}
    const asked: string[] = []
    const q = makeDeckQueue(s.transport, (id, signal) => {
      asked.push(id)
      return id === 'sheet-1' && asked.length === 2
        ? new Promise((resolve) => (answer = resolve))
        : s.listDecks(id, signal)
    })
    await q.syncDecks()
    expect(q.getSnapshot().sheetDecks).toEqual(['Collection'])
    const slow = q.syncDecks()
    q.setSheet('sheet-2')
    expect(q.getSnapshot().sheetDecks).toBeNull()
    answer({ type: 'ok', decks: ['Collection', 'Old'] })
    await slow
    expect(q.getSnapshot().sheetDecks).toBeNull()
    await q.syncDecks()
    expect(asked).toEqual(['sheet-1', 'sheet-1', 'sheet-2'])
    expect(q.getSnapshot().sheetDecks).toEqual(['Collection'])
  })

  test('a save to another sheet does not add its deck to the current list', async () => {
    const s = sheet()
    const q = makeDeckQueue(s.transport, s.listDecks)
    q.start()
    await q.syncDecks()
    q.add(burn({ sheetId: 'sheet-2' }))
    await run()
    expect(items(q)[0].status).toBe('saved')
    expect(q.getSnapshot().sheetDecks).toEqual(['Collection'])
  })

  test('each entry is sent to its own sheet, whatever sheet is current', async () => {
    const s = scripted(OK)
    const q = makeQueue(s.transport)
    q.setSheet('sheet-1')
    q.add(payload({ sheetId: 'sheet-1' }))
    q.setSheet('sheet-2')
    q.add(payload({ sheetId: 'sheet-2' }))
    q.start()
    await run()
    expect(s.sent.map((r) => r.entry.sheetId)).toEqual(['sheet-1', 'sheet-2'])
  })

  test('the same card in two sheets has a total for each', async () => {
    const q = makeQueue(scripted(OK).transport)
    q.start()
    q.add(payload({ sheetId: 'a', quantity: 2 }))
    q.add(payload({ sheetId: 'b', quantity: 5 }))
    await run()
    const results = recentEntries(items(q)).map((e) => e.sheetTotal)
    expect(results).toHaveLength(2)
    expect(results.every((total) => total === 1)).toBe(true)
  })

  test('resume starts sending again after a sign-in', async () => {
    const s = scripted({ type: 'bad_token' }, OK)
    const q = makeQueue(s.transport)
    q.start()
    q.add(payload())
    await run(EXHAUST)
    expect(q.getSnapshot().paused).toBe('bad_token')
    expect(items(q)[0]).toMatchObject({ status: 'pending', attempts: 0 })
    q.resume()
    await run()
    expect(q.getSnapshot().paused).toBeNull()
    expect(items(q)[0].status).toBe('saved')
  })

  test('entries stored before decks load as Collection', () => {
    const { deck: _deck, ...old } = payload()
    const stored = {
      id: 'a', op: 'add', payload: old, status: 'pending', attempts: 0, retryBase: 0,
      maybeSent: false, undoRequested: false, createdAt: 0, result: null,
    }
    const q = makeQueue(null, memoryStorage(JSON.stringify({ items: [stored] })))
    expect(items(q)[0].payload.deck).toBe('Collection')
  })

  test('entries stored with Scryfall field names load under the card ones, ready to send', async () => {
    const { cardId: _id, cardUrl: _url, ...rest } = payload()
    const stored = {
      id: 'a', op: 'add', payload: { ...rest, scryfallId: 'abc', scryfallUrl: 'https://scryfall.com/card/m10/146' },
      status: 'pending', attempts: 0, retryBase: 0, maybeSent: false, undoRequested: false, createdAt: 0, result: null,
    }
    const { transport, sent } = scripted(OK)
    const storage = memoryStorage(JSON.stringify({ items: [stored] }))
    const q = makeQueue(transport, storage)
    expect(items(q)[0].payload).toEqual(payload())
    q.start()
    await run()
    expect(sent[0].entry).toEqual(payload())
  })

  test("entries stored before sheets could be chosen have no sheet, so they can't be undone or repeated", () => {
    const { sheetId: _id, sheetName: _name, ...old } = payload()
    const stored = {
      id: 'a', op: 'add', payload: old, status: 'saved', attempts: 1, retryBase: 0,
      maybeSent: false, undoRequested: false, createdAt: 0,
      result: { action: 'appended', quantity: 1 },
    }
    const q = makeQueue(null, memoryStorage(JSON.stringify({ items: [stored] })))
    expect(items(q)[0].payload).toMatchObject({ sheetId: '', sheetName: '' })
    expect(entry(q)).toMatchObject({ canUndo: false, canRepeat: false })
    expect(q.undo('a')).toBe(false)
  })

  test('unsent entries from before sheets could be chosen fail, unless the old version may have saved them', async () => {
    const { sheetId: _id, sheetName: _name, ...old } = payload()
    const stored = (id: string, extra: Record<string, unknown>) => ({
      id, op: 'add', payload: old, status: 'pending', attempts: 0, retryBase: 0,
      maybeSent: false, undoRequested: false, createdAt: 0, result: null, ...extra,
    })
    const storage = memoryStorage(JSON.stringify({
      items: [
        stored('never', {}),
        stored('neverUndo', { undoRequested: true }),
        // Mid-request when the page closed, so it isn't held back: nothing will be sent.
        stored('sending', { status: 'sending', attempts: 1 }),
        stored('maybeUndo', { maybeSent: true, attempts: 1, undoRequested: true }),
      ],
    }))
    const NO_SHEET: Reply = { type: 'rejected', code: 'no_sheet', message: 'Not saved: queued before the update.' }
    const q = makeQueue(scripted(NO_SHEET).transport, storage)
    q.start()
    await run()
    expect(items(q).map((i) => [i.status, !!i.needsCheck])).toEqual([
      ['failed', false],
      ['undone', false],
      ['unknown', true],
      ['unknown', true],
    ])
  })

  test('the same card in two decks has a total for each', async () => {
    const s = sheet()
    const q = makeDeckQueue(s.transport, s.listDecks)
    q.start()
    q.add(payload({ quantity: 2 }))
    q.add(burn({ quantity: 3 }))
    await run()
    expect(recentEntries(items(q)).map((e) => e.sheetTotal)).toEqual([3, 2])
  })

  test.each([
    [200, '{"ok":true,"decks":["Collection","Burn"]}', 'ok'],
    [200, '{"ok":true,"decks":[1]}', 'temporary'],
    [200, '{"ok":false,"code":"invalid","retryable":false,"message":"Bad operation"}', 'unsupported'],
    [200, '{"ok":false,"code":"bad_token","retryable":false}', 'bad_token'],
    [200, '{"ok":false,"code":"internal","retryable":true}', 'temporary'],
    [200, '<html>Error</html>', 'temporary'],
    [503, '', 'temporary'],
  ])('classifies the deck list reply %s %s', (status, body, type) => {
    expect(classifyDecksReply(status, body).type).toBe(type)
  })
})

describe('replies', () => {
  test.each([
    [200, '{"ok":false,"code":"bad_token","retryable":false}', 'bad_token'],
    [200, '{"ok":false,"code":"needs_check","retryable":false}', 'needs_check'],
    [200, '{"ok":false,"code":"missing_row","retryable":false}', 'rejected'],
    [200, '{"ok":false,"code":"invalid","retryable":false}', 'rejected'],
    [200, '{"ok":false,"code":"busy","retryable":true}', 'temporary'],
    [200, '<html>Error</html>', 'temporary'],
    [200, '{"ok":true,"action":"merged","quantity":2}', 'ok'],
    [200, 'null', 'temporary'],
    [503, '', 'temporary'],
  ])('classifies status %s %s', (status, body, type) => {
    expect(classifyReply(status, body).type).toBe(type)
  })

  test('posts as text/plain to skip the CORS pre-check', async () => {
    const calls: RequestInit[] = []
    const transport = createTransport('https://sheet', 't', (async (_u: unknown, i?: RequestInit) => {
      calls.push(i!)
      return new Response('{"ok":true,"action":"appended","quantity":1}')
    }) as typeof fetch)
    await transport({ id: '1', op: 'add', entry: payload() }, new AbortController().signal)
    expect(calls[0].headers).toEqual({ 'Content-Type': 'text/plain;charset=utf-8' })
  })

  test('parses fault lists', () => {
    expect(parseFaults('?faults=sheets:503x2,sheets:hang,nonsense')).toEqual([
      { kind: 503, count: 2 },
      { kind: 'hang', count: 1 },
    ])
  })
})

describe('single tab', () => {
  /** A minimal exclusive lock with a wait list. */
  function fakeLocks() {
    let tail: Promise<unknown> = Promise.resolve()
    let held = 0
    return {
      request(_name: string, a: unknown, b?: unknown) {
        const options = (typeof a === 'function' ? {} : a) as { ifAvailable?: boolean }
        const callback = (typeof a === 'function' ? a : b) as (lock: unknown) => unknown
        if (options.ifAvailable && held) return Promise.resolve(callback(null))
        held++
        const result = tail.then(() => callback({})).finally(() => held--)
        tail = result.catch(() => {})
        return result
      },
    } as unknown as LockManager
  }

  test('a waiting second tab takes over when the first releases its lock', async () => {
    const locks = fakeLocks()
    const log: string[] = []
    let close!: () => void
    const tab = (name: string, hold?: () => Promise<unknown>) =>
      holdSingleTab(
        locks,
        {
          onBlocked: () => log.push(`${name} blocked`),
          onAcquired: () => log.push(`${name} active`),
        },
        hold,
      )
    void tab('first', () => new Promise<void>((resolve) => (close = resolve)))
    await run()
    void tab('second')
    await run()
    expect(log).toEqual(['first active', 'second blocked'])
    close()
    await run()
    expect(log).toEqual(['first active', 'second blocked', 'second active'])
  })
})
