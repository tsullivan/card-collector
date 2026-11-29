import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { loadCodeGs } from '../../test/fakeAppsScript.ts'
import { payload } from '../../test/fixtures.ts'
import { faultyFetch, parseFaults } from '../devFaults.ts'
import { holdSingleTab } from '../singleTab.ts'
import { HISTORY_LIMIT, MAX_ATTEMPTS, recentEntries, SheetQueue, STORAGE_KEY } from './queue.ts'
import type { QueueItem } from './queue.ts'
import { classifyReply, createTransport } from './transport.ts'
import type { Reply, SendRequest, Transport } from './transport.ts'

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
    await run()
    expect(second.sent[0].id).toBe(first.sent[0].id)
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
    await run(1000)
    expect(items(q)[0].status).toBe('saved')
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
      await run(31_000)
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
      gs.doPost({ token: 'secret', id: 'before', op: 'add', entry: payload({ quantity: 4 }) })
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

    test('an item with an unanswered attempt stays unknown', async () => {
      const q = makeQueue(scripted(TEMP, BAD).transport)
      q.start()
      q.add(payload())
      await run(EXHAUST)
      expect(items(q)[0].status).toBe('unknown')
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
