import { describe, expect, test } from 'vitest'
import { FakeSheet, loadCodeGs } from '../src/test/fakeAppsScript.ts'
import { payload } from '../src/test/fixtures.ts'
import { scriptEntry } from '../src/lib/sheets/transport.ts'
import type { EntryPayload } from '../src/lib/sheets/transport.ts'

const QTY = 9
const PRICE = 10
let n = 0
const request = (entry: Partial<EntryPayload> = {}, op = 'add', id = `id-${++n}`) => ({
  token: 'secret',
  id,
  op,
  entry: scriptEntry(payload(entry)),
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
    gs.doPost(request({ name: '+2 Mace', cardId: 'mace' }))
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
      const { deck: _deck, ...entry } = scriptEntry(payload())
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

  describe('transfer', () => {
    const KEY = 'abc|nonfoil|NM|en'
    const FIRST_ADDED = 14
    const UPDATED = 15
    const move = (from: string, to: string, quantity: number, key = KEY) => ({ from, to, key, quantity })
    const transfer = (moves: unknown[], id = `t-${++n}`) => ({ token: 'secret', id, op: 'transfer', moves })
    /** A Box tab holding 3 Lightning Bolt and 2 "+2 Mace". */
    const setup = () => {
      const gs = loadCodeGs()
      gs.doPost(request({ deck: 'Box', quantity: 3 }))
      gs.doPost(request({ deck: 'Box', quantity: 2, name: '+2 Mace', cardId: 'mace' }))
      gs.sheets.get('Box')!.rows[1][FIRST_ADDED] = new Date('2026-11-01T00:00:00Z')
      return gs
    }

    test('moves part of a row into a new tab, copying the row', () => {
      const gs = setup()
      const reply = gs.doPost(transfer([move('Box', 'Night Shift', 2)]))
      expect(reply).toEqual({
        ok: true,
        action: 'transferred',
        cards: 2,
        changes: [
          { deck: 'Box', key: KEY, before: 3, after: 1 },
          { deck: 'Night Shift', key: KEY, before: 0, after: 2 },
        ],
      })
      expect(gs.rows('Box')[0][QTY]).toBe(1)
      const moved = gs.rows('Night Shift')[0]
      const source = gs.rows('Box')[0]
      expect(moved[QTY]).toBe(2)
      expect(moved.slice(0, 9)).toEqual(source.slice(0, 9))
      expect(moved.slice(10, 15)).toEqual(source.slice(10, 15))
      expect((moved[FIRST_ADDED] as Date).toISOString()).toBe('2026-11-01T00:00:00.000Z')
      expect(moved[16]).toBe(KEY)
      expect(gs.sheets.get('Night Shift')!.hidden).toEqual([17])
      expect(gs.logRows().at(-1)![2]).toBe('transfer')
      expect(gs.logRows().at(-1)![4]).toBe('2 cards: Box → Night Shift')
    })

    test('a whole row moves and its source row is deleted', () => {
      const gs = setup()
      gs.doPost(transfer([move('Box', 'Deck', 3), move('Box', 'Deck', 2, 'mace|nonfoil|NM|en')]))
      expect(gs.rows('Box')).toHaveLength(0)
      expect(gs.rows('Deck').map((r) => [r[0], r[QTY]])).toEqual([
        ['Lightning Bolt', 3],
        ['+2 Mace', 2],
      ])
      expect(gs.sheets.get('Deck')!.formulas.size).toBe(0)
    })

    test('merges into a row the other tab already has', () => {
      const gs = setup()
      gs.doPost(request({ deck: 'Deck', quantity: 1 }))
      expect(gs.doPost(transfer([move('Box', 'Deck', 2)])).ok).toBe(true)
      expect(gs.rows('Deck')).toHaveLength(1)
      expect(gs.rows('Deck')[0][QTY]).toBe(3)
      expect(Object.prototype.toString.call(gs.rows('Deck')[0][UPDATED])).toBe('[object Date]')
    })

    test('a trade moves cards both ways in one request', () => {
      const gs = setup()
      gs.doPost(request({ deck: 'Deck', quantity: 4, cardId: 'swamp', name: 'Swamp' }))
      const reply = gs.doPost(
        transfer([move('Box', 'Deck', 1), move('Deck', 'Box', 4, 'swamp|nonfoil|NM|en')]),
      )
      expect(reply.cards).toBe(5)
      expect(gs.rows('Box').map((r) => [r[0], r[QTY]])).toEqual([
        ['Lightning Bolt', 2],
        ['+2 Mace', 2],
        ['Swamp', 4],
      ])
      expect(gs.rows('Deck').map((r) => [r[0], r[QTY]])).toEqual([['Lightning Bolt', 1]])
      expect(gs.logRows().at(-1)![4]).toBe('5 cards: Box → Deck; Deck → Box')
    })

    test('refuses a move of more cards than the row has, and writes nothing', () => {
      const gs = setup()
      const req = transfer([move('Box', 'Deck', 2), move('Box', 'Other', 2)])
      const reply = gs.doPost(req)
      expect(reply).toMatchObject({ ok: false, code: 'not_enough', retryable: false })
      expect(reply.message).toContain('"Box" has 3 of Lightning Bolt')
      expect(gs.rows('Box')[0][QTY]).toBe(3)
      expect(gs.sheets.has('Deck')).toBe(false)
      expect(gs.doPost(req)).toEqual(reply)
    })

    test.each([
      [[move('Box', 'Deck', 1, 'nope|nonfoil|NM|en')], 'missing_row'],
      [[move('Nowhere', 'Deck', 1)], 'not_a_deck'],
      [[move('Box', 'Notes', 1)], 'not_a_deck'],
    ])('refuses %j with %s', (moves, code) => {
      const gs = setup()
      const notes = new FakeSheet('Notes')
      notes.rows = [['My notes']]
      gs.sheets.set('Notes', notes)
      expect(gs.doPost(transfer(moves))).toMatchObject({ ok: false, code })
      expect(gs.rows('Box')[0][QTY]).toBe(3)
      expect(notes.rows).toEqual([['My notes']])
    })

    test("a repeated id doesn't move twice", () => {
      const gs = setup()
      const req = transfer([move('Box', 'Deck', 1)])
      const first = gs.doPost(req)
      expect(gs.doPost(req)).toEqual(first)
      expect(gs.rows('Box')[0][QTY]).toBe(2)
      expect(gs.rows('Deck')[0][QTY]).toBe(1)
    })

    test.each([
      ['the new tab', 'Deck'],
      ['the source tab', 'Box'],
    ])('finishes after a crash while writing %s', (_label, crashTab) => {
      const gs = setup()
      gs.doPost(request({ deck: 'Deck', cardId: 'other' }))
      gs.sheets.get(crashTab)!.beforeWrite = () => {
        throw new Error('crash')
      }
      const req = transfer([move('Box', 'Deck', 3)])
      expect(gs.doPost(req)).toMatchObject({ ok: false, code: 'internal' })
      gs.sheets.get(crashTab)!.beforeWrite = () => {}
      expect(gs.logRows().at(-1)![7]).toBe('started')
      expect(gs.doPost(req)).toMatchObject({ ok: true, action: 'transferred', cards: 3 })
      expect(gs.rows('Box').map((r) => r[0])).toEqual(['+2 Mace'])
      expect(gs.rows('Deck').map((r) => [r[0], r[QTY]])).toEqual([
        ['Lightning Bolt', 1],
        ['Lightning Bolt', 3],
      ])
      expect((gs.rows('Deck')[1][FIRST_ADDED] as Date).toISOString()).toBe('2026-11-01T00:00:00.000Z')
    })

    test('asks for a check when a row was changed by hand mid-transfer', () => {
      const gs = setup()
      gs.doPost(request({ deck: 'Deck', cardId: 'other' }))
      gs.sheets.get('Deck')!.beforeWrite = () => {
        throw new Error('crash')
      }
      const req = transfer([move('Box', 'Deck', 2)])
      gs.doPost(req)
      gs.sheets.get('Deck')!.beforeWrite = () => {}
      gs.sheets.get('Box')!.rows[1][QTY] = 40
      const reply = gs.doPost(req)
      expect(reply).toMatchObject({ ok: false, code: 'needs_check' })
      expect(reply.message).toContain('Box abc|nonfoil|NM|en')
      expect(gs.logRows().at(-1)![7]).toBe('needs manual check')
    })

    test.each([
      [[], 'Missing moves'],
      [Array.from({ length: 101 }, () => move('Box', 'Deck', 1)), 'At most 100 moves per request'],
      [[move('Box', 'box', 1)], 'Move 1: from and to are the same deck'],
      [[move('Box', 'Log', 1)], 'Move 1: bad to'],
      [[move('Box', 'Deck', 1, 'abc|shiny|NM|en')], 'Move 1: bad key'],
      [[move('Box', 'Deck', 1, 'abc|nonfoil|NM')], 'Move 1: bad key'],
      [[move('Box', 'Deck', 0)], 'Move 1: quantity must be 1 to 999'],
      [[move('Box', 'Deck', 1.5)], 'Move 1: quantity must be 1 to 999'],
    ])('rejects moves %#', (moves, message) => {
      const gs = setup()
      expect(gs.doPost(transfer(moves))).toMatchObject({ ok: false, code: 'invalid', message })
      expect(gs.rows('Box')[0][QTY]).toBe(3)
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
