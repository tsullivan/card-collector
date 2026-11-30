import { describe, expect, test } from 'vitest'
import { FakeSheet, loadCodeGs } from '../src/test/fakeAppsScript.ts'
import { payload } from '../src/test/fixtures.ts'
import type { EntryPayload } from '../src/lib/sheets/transport.ts'

const QTY = 9
const PRICE = 10
let n = 0
const request = (entry: Partial<EntryPayload> = {}, op = 'add', id = `id-${++n}`) => ({
  token: 'secret',
  id,
  op,
  entry: payload(entry),
})

describe('Code.gs', () => {
  test('adds, merges, adjusts and deletes', () => {
    const gs = loadCodeGs()
    expect(gs.doPost(request({ quantity: 2 }))).toEqual({ ok: true, action: 'appended', quantity: 2 })
    expect(gs.doPost(request({ quantity: 3 }))).toEqual({ ok: true, action: 'merged', quantity: 5 })
    expect(gs.doPost(request({ finish: 'foil' })).action).toBe('appended')
    expect(gs.rows()).toHaveLength(2)
    expect(gs.doPost(request({ quantity: -3 }, 'adjust'))).toEqual({
      ok: true,
      action: 'adjusted',
      quantity: 2,
    })
    expect(gs.doPost(request({ quantity: -5 }, 'adjust'))).toEqual({
      ok: true,
      action: 'deleted',
      quantity: 0,
    })
    expect(gs.rows()).toHaveLength(1)
    expect(gs.sheets.get('Collection')!.hidden).toEqual([17])
  })

  test("a repeated id doesn't apply twice", () => {
    const gs = loadCodeGs()
    const once = request({ quantity: 2 })
    const first = gs.doPost(once)
    expect(gs.doPost(once)).toEqual(first)
    expect(gs.rows()[0][QTY]).toBe(2)
    expect(gs.logRows()).toHaveLength(1)
  })

  test('checks for duplicates inside the lock', () => {
    const gs = loadCodeGs()
    gs.doPost(request())
    const reads = gs.events.filter((e) => e.includes(' read '))
    expect(reads.length).toBeGreaterThan(0)
    expect(reads.every((e) => e.startsWith('locked'))).toBe(true)
    expect(gs.events.at(-1)).toBe('unlock')
    expect(gs.events.at(-2)).toBe('flush')
  })

  test('a lock timeout is retryable', () => {
    const gs = loadCodeGs()
    gs.lock.busy = true
    expect(gs.doPost(request())).toMatchObject({ ok: false, code: 'busy', retryable: true })
    expect(gs.rows()).toHaveLength(0)
  })

  describe('recovery', () => {
    const crashOn = (gs: ReturnType<typeof loadCodeGs>, sheet: string, nthWrite: number) => {
      let writes = 0
      gs.sheets.get(sheet)!.beforeWrite = () => {
        if (++writes === nthWrite) throw new Error('crash')
      }
      return () => {
        gs.sheets.get(sheet)!.beforeWrite = () => {}
      }
    }

    test.each([
      ['before the sheet write', 'Collection', 1],
      ['after the sheet write, before the log update', 'Log', 2],
    ])('after a crash %s', (_label, sheet, nthWrite) => {
      const gs = loadCodeGs()
      gs.doPost(request({ quantity: 1 }))
      const second = request({ quantity: 2 })
      const restore = crashOn(gs, sheet, nthWrite)
      expect(gs.doPost(second)).toMatchObject({ ok: false, code: 'internal', retryable: true })
      restore()
      expect(gs.logRows()[1][7]).toBe('started')
      expect(gs.doPost(second)).toEqual({ ok: true, action: 'merged', quantity: 3 })
      expect(gs.rows()[0][QTY]).toBe(3)
      expect(gs.logRows()[1][7]).toBe('done')
    })

    test('finishes an interrupted operation before handling a new one', () => {
      const gs = loadCodeGs()
      gs.doPost(request({ quantity: 1 }))
      const restore = crashOn(gs, 'Collection', 1)
      gs.doPost(request({ quantity: 2 }))
      restore()
      expect(gs.doPost(request({ quantity: 4 })).quantity).toBe(7)
    })

    test('asks for a manual check when the quantity matches neither side', () => {
      const gs = loadCodeGs()
      gs.doPost(request({ quantity: 1 }))
      const second = request({ quantity: 2 })
      const restore = crashOn(gs, 'Collection', 1)
      gs.doPost(second)
      restore()
      gs.sheets.get('Collection')!.rows[1][QTY] = 40
      expect(gs.doPost(second)).toMatchObject({ ok: false, code: 'needs_check', retryable: false })
      expect(gs.doPost(second)).toMatchObject({ code: 'needs_check' })
      expect(gs.rows()[0][QTY]).toBe(40)
      expect(gs.logRows()[1][7]).toBe('needs manual check')
    })
  })

  test('a missing price keeps the old price', () => {
    const gs = loadCodeGs()
    gs.doPost(request({ priceUsd: '2.00' }))
    gs.doPost(request({ priceUsd: '' }))
    expect(gs.rows()[0][PRICE]).toBe(2)
    gs.doPost(request({ priceUsd: '2.50' }))
    expect(gs.rows()[0][PRICE]).toBe(2.5)
  })

  test("an adjustment to a missing row doesn't create one", () => {
    const gs = loadCodeGs()
    const adjust = request({ quantity: -1 }, 'adjust')
    const reply = gs.doPost(adjust)
    expect(reply).toMatchObject({ ok: false, code: 'missing_row', retryable: false })
    expect(gs.doPost(adjust)).toEqual(reply)
    expect(gs.rows()).toHaveLength(0)
  })

  test.each([
    ['add', 0],
    ['add', 100],
    ['add', -1],
    ['add', 1.5],
    ['adjust', 0],
  ])('rejects %s with quantity %s', (op, quantity) => {
    const gs = loadCodeGs()
    expect(gs.doPost(request({ quantity }, op))).toMatchObject({ ok: false, code: 'invalid' })
    expect(gs.rows()).toHaveLength(0)
  })

  test('accepts any 2-3 letter language code', () => {
    const gs = loadCodeGs()
    expect(gs.doPost(request({ language: 'qya' })).ok).toBe(true)
    expect(gs.doPost(request({ language: 'EN' })).code).toBe('invalid')
  })

  test('rejects a bad token and bad JSON', () => {
    expect(loadCodeGs().doPost({ ...request(), token: 'nope' }).code).toBe('bad_token')
    expect(loadCodeGs(null).doPost(request()).code).toBe('bad_token')
    expect(loadCodeGs().doPost('{oops').code).toBe('invalid')
  })

  test.each([false, true])('keeps "+2 Mace" as text (format ignored: %s)', (ignored) => {
    const gs = loadCodeGs()
    gs.doPost(request())
    gs.sheets.get('Collection')!.ignoreTextFormat = ignored
    gs.doPost(request({ name: '+2 Mace', scryfallId: 'mace' }))
    const sheet = gs.sheets.get('Collection')!
    expect(sheet.rows[2][0]).toBe('+2 Mace')
    expect(sheet.formulas.has('3:1')).toBe(false)
  })

  describe('decks', () => {
    const KEY_COLUMN = 17

    test('a deck gets its own tab, created on its first entry', () => {
      const gs = loadCodeGs()
      expect(gs.doPost(request({ deck: 'Burn', quantity: 2 }))).toEqual({
        ok: true,
        action: 'appended',
        quantity: 2,
      })
      const burn = gs.sheets.get('Burn')!
      expect(burn.rows[0][0]).toBe('Name')
      expect(burn.rows[0][KEY_COLUMN - 1]).toBe('Key')
      expect(burn.hidden).toEqual([KEY_COLUMN])
      expect(gs.rows('Burn')).toHaveLength(1)
    })

    test('the same card in two decks makes two rows', () => {
      const gs = loadCodeGs()
      gs.doPost(request({ quantity: 1 }))
      expect(gs.doPost(request({ deck: 'Burn', quantity: 3 })).action).toBe('appended')
      expect(gs.rows()[0][QTY]).toBe(1)
      expect(gs.rows('Burn')[0][QTY]).toBe(3)
      expect(gs.doPost(request({ deck: 'Burn', quantity: -3 }, 'adjust')).action).toBe('deleted')
      expect(gs.rows('Burn')).toHaveLength(0)
      expect(gs.rows()).toHaveLength(1)
    })

    test('a missing deck means Collection', () => {
      const gs = loadCodeGs()
      const { deck: _deck, ...entry } = payload()
      expect(gs.doPost({ token: 'secret', id: 'no-deck', op: 'add', entry }).ok).toBe(true)
      expect(gs.rows()).toHaveLength(1)
    })

    test('a name in other letter case uses the existing tab', () => {
      const gs = loadCodeGs()
      gs.doPost(request({ deck: 'Burn' }))
      expect(gs.doPost(request({ deck: 'BURN' })).action).toBe('merged')
      expect(gs.sheets.has('BURN')).toBe(false)
    })

    test.each(['', 'Log', 'log', ' Burn', 'Burn ', 'a\tb', 'x'.repeat(101), 5])(
      'rejects the deck name %j',
      (deck) => {
        const gs = loadCodeGs()
        const reply = gs.doPost(request({ deck: deck as string }))
        expect(reply).toMatchObject({ ok: false, code: 'invalid', message: 'Bad deck' })
      },
    )

    test("doesn't write into a tab that isn't a deck", () => {
      const gs = loadCodeGs()
      gs.doPost(request())
      const notes = new FakeSheet('Notes')
      notes.rows = [['My notes']]
      gs.sheets.set('Notes', notes)
      expect(gs.doPost(request({ deck: 'Notes' }))).toMatchObject({
        ok: false,
        code: 'not_a_deck',
        retryable: false,
      })
      expect(notes.rows).toEqual([['My notes']])
    })

    test('an empty existing tab becomes a deck', () => {
      const gs = loadCodeGs()
      gs.sheets.set('Burn', new FakeSheet('Burn'))
      expect(gs.doPost(request({ deck: 'Burn' })).ok).toBe(true)
      expect(gs.rows('Burn')).toHaveLength(1)
    })

    test('recovers an interrupted change in a deck tab', () => {
      const gs = loadCodeGs()
      gs.doPost(request({ deck: 'Burn', quantity: 1 }))
      const second = request({ deck: 'Burn', quantity: 2 })
      gs.sheets.get('Burn')!.beforeWrite = () => {
        throw new Error('crash')
      }
      expect(gs.doPost(second)).toMatchObject({ code: 'internal' })
      gs.sheets.get('Burn')!.beforeWrite = () => {}
      // Another request finishes it first.
      expect(gs.doPost(request({ quantity: 1 })).ok).toBe(true)
      expect(gs.rows('Burn')[0][QTY]).toBe(3)
      expect(gs.doPost(second)).toEqual({ ok: true, action: 'merged', quantity: 3 })
      expect(gs.rows()[0][QTY]).toBe(1)
    })

    test('lists Collection and the deck tabs, without the lock', () => {
      const gs = loadCodeGs()
      gs.doPost(request({ deck: 'Burn' }))
      gs.doPost(request({ deck: 'Elves' }))
      const notes = new FakeSheet('Notes')
      notes.rows = [['My notes']]
      gs.sheets.set('Notes', notes)
      gs.events.length = 0
      expect(gs.doPost({ token: 'secret', op: 'decks' })).toEqual({
        ok: true,
        decks: ['Collection', 'Burn', 'Elves'],
      })
      expect(gs.events).not.toContain('lock')
    })

    test('lists Collection before it has a tab', () => {
      expect(loadCodeGs().doPost({ token: 'secret', op: 'decks' })).toEqual({
        ok: true,
        decks: ['Collection'],
      })
    })

    test('the deck list needs the token', () => {
      expect(loadCodeGs().doPost({ token: 'nope', op: 'decks' }).code).toBe('bad_token')
    })
  })

  test('testDoPost adds one row and doGet reports health', () => {
    const gs = loadCodeGs('secret')
    ;(gs.context.testDoPost as () => void)()
    expect(gs.rows()).toHaveLength(1)
    expect(gs.rows()[0][QTY]).toBe(1)
    const health = (gs.context.doGet as () => { getContent(): string })()
    expect(JSON.parse(health.getContent())).toEqual({ ok: true })
  })
})
