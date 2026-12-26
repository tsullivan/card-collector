import { afterEach, describe, expect, test, vi } from 'vitest'
import { game as comics } from '../games/comics/index.ts'
import { setGame } from '../games/current.ts'
import { game as dragondice } from '../games/dragondice/index.ts'
import { game as mtg } from '../games/mtg/index.ts'
import { deckRow, indexFile, printing } from '../test/fixtures.ts'
import { cardDataFrom, prepareCardData } from './data/load.ts'
import type { Printing } from './data/types.ts'
import { collectSnapshot, deckNames } from '../pages/collectSnapshot.ts'
import { buildSnapshot, isSnapshot } from './snapshot.ts'

afterEach(() => setGame(mtg))

const NOW = '2026-12-25T12:00:00Z'
const data = prepareCardData(indexFile([printing('m10', '146', 'Lightning Bolt'), printing('m10', '50', 'Shock')]))

describe('buildSnapshot', () => {
  test('keeps only the cards in the decks', () => {
    const s = buildSnapshot([{ name: 'Burn', description: 'Fast', rows: [deckRow()] }], data, NOW)
    expect(s.printings.map((p) => p.name)).toEqual(['Lightning Bolt'])
    expect(s.sets.map((x) => x.code)).toEqual(['m10'])
    expect(s.decks[0]).toMatchObject({ name: 'Burn', description: 'Fast' })
    expect(isSnapshot(JSON.parse(JSON.stringify(s)), 'mtg')).toBe(true)
    expect(isSnapshot(s, 'pokemon')).toBe(false)
  })

  test('leaves out dates, notes and anything else not named', () => {
    const row = { ...deckRow({ firstAdded: 1, lastUpdated: 2, extras: { Notes: 'from Sam', Secret: 'x' } }), sheetId: 'abc' }
    const text = JSON.stringify(buildSnapshot([{ name: 'Burn', description: '', rows: [row] }], data, NOW).decks)
    expect(text).not.toMatch(/firstAdded|lastUpdated|Notes|Sam|Secret|sheetId/)
  })

  test('comics keep their credits, without notes or covers', () => {
    setGame(comics)
    const issue = printing('s1', '1', 'Saga #1', { id: '22', images: [{ normal: '/comics-api/cover/22', large: '/comics-api/cover/22' }] })
    const s = buildSnapshot(
      [{ name: 'Collection', description: '', rows: [deckRow({ set: 's1', collectorNumber: '1', cardId: '22', imageUrl: '/comics-api/cover/22', extras: { Writers: 'Vaughan', Notes: 'signed' } })] }],
      cardDataFrom([issue], [{ code: 's1', name: 'Saga (2012)', type: 'series' }], NOW),
      NOW,
    )
    expect(s.decks[0]!.rows[0]!.extras).toEqual({ Writers: 'Vaughan' })
    expect(s.printings).toHaveLength(1)
    expect(JSON.stringify(s)).not.toMatch(/cover|signed/)
  })

  test('dice keep their faces’ words, without icons', () => {
    setGame(dragondice)
    const die: Printing = printing('undead', '', 'Skeleton', {
      id: 'skeleton',
      images: [{ normal: '/dice-art/a.svg', large: '/dice-art/a.svg' }],
      sides: [['ID 1', '/dice-art/a.svg'], ['Save 1', '/dice-art/b.svg']],
    })
    const s = buildSnapshot(
      [{ name: 'Collection', description: '', rows: [deckRow({ set: 'undead', collectorNumber: '', cardId: 'skeleton', imageUrl: '/dice-art/a.svg' })] }],
      cardDataFrom([die], [{ code: 'undead', name: 'Undead', type: 'species' }], NOW),
      NOW,
    )
    expect(s.printings[0]!.sides).toEqual([['ID 1', ''], ['Save 1', '']])
    expect(JSON.stringify(s)).not.toContain('dice-art')
  })
})

describe('collectSnapshot', () => {
  const options = {
    sheets: [{ id: 'sheet-1', name: 'Mine' }],
    listDecks: async () => ({ type: 'ok' as const, decks: ['Collection', 'Burn'] }),
    data,
    onProgress: () => {},
    wait: async () => {},
    descriptions: { read: async () => ({ type: 'ok' as const, description: 'Mine' }), write: async () => ({ type: 'ok' as const, description: '' }) },
  }

  test('reads every deck, and tries again when Google is busy', async () => {
    let calls = 0
    const s = await collectSnapshot({
      ...options,
      readDeck: async (_sheet, deck) => (calls++ === 0 ? { type: 'temporary', message: 'HTTP 503' } : { type: 'ok', deck, rows: [deckRow()] }),
    })
    expect(s.decks.map((d) => d.name)).toEqual(['Collection', 'Burn'])
    expect(calls).toBe(3)
  })

  test('puts several sheets’ decks together, telling apart those with the same name', async () => {
    const readDeck = vi.fn(async (_sheet: string, deck: string) => ({ type: 'ok' as const, deck, rows: [deckRow()] }))
    const s = await collectSnapshot({
      ...options,
      sheets: [{ id: 'a', name: 'My Comics' }, { id: 'b', name: 'My Wishlist' }],
      listDecks: async (id) => ({ type: 'ok', decks: id === 'a' ? ['Collection', 'For sale'] : ['Collection'] }),
      readDeck,
    })
    expect(s.decks.map((d) => d.name)).toEqual(['Collection (My Comics)', 'For sale', 'Collection (My Wishlist)'])
    expect(readDeck.mock.calls.map(([id]) => id)).toEqual(['a', 'a', 'b'])
    expect(Object.keys(s.decks[0]!)).toEqual(['name', 'description', 'rows'])
    expect(deckNames([{ name: 'Collection', sheet: 'X' }, { name: 'collection', sheet: 'X' }])).toEqual(['Collection (X)', 'collection (X) 2'])
  })

  test('reads only the chosen decks, so a name left out elsewhere needs no sheet name', async () => {
    const readDeck = vi.fn(async (_sheet: string, deck: string) => ({ type: 'ok' as const, deck, rows: [deckRow()] }))
    const s = await collectSnapshot({
      ...options,
      sheets: [{ id: 'a', name: 'A', decks: ['Collection'] }, { id: 'b', name: 'B', decks: ['Wishlist', 'Deleted since'] }],
      listDecks: async () => ({ type: 'ok', decks: ['Collection', 'Wishlist', 'Trash'] }),
      readDeck,
    })
    expect(s.decks.map((d) => d.name)).toEqual(['Collection', 'Wishlist'])
    expect(readDeck).toHaveBeenCalledTimes(2)
  })

  test('a deck that can’t be read stops the export, rather than leaving it out', async () => {
    await expect(collectSnapshot({ ...options, readDeck: async () => ({ type: 'temporary', message: 'HTTP 503' }) })).rejects.toThrow('Couldn’t read Collection: HTTP 503')
    await expect(collectSnapshot({ ...options, readDeck: async () => ({ type: 'bad_token' }) })).rejects.toThrow('sign-in ended')
  })

  test('a sheet that can’t be opened isn’t tried again', async () => {
    const listDecks = vi.fn(async () => ({ type: 'temporary' as const, message: 'This app can’t open the sheet' }))
    await expect(collectSnapshot({ ...options, listDecks, readDeck: async (_s, deck) => ({ type: 'ok', deck, rows: [] }) })).rejects.toThrow('can’t open')
    expect(listDecks).toHaveBeenCalledTimes(1)
  })

  test('comics get their series and missing credits from the helper; one it lacks still goes out', async () => {
    const load = vi.fn(async () => ({ Writers: 'Vaughan' }))
    setGame({ ...comics, details: { ...comics.details!, load } })
    const issue = printing('s1', '1', 'Saga #1', { id: '22' })
    const s = await collectSnapshot({
      ...options,
      listDecks: async () => ({ type: 'ok', decks: ['Collection'] }),
      readDeck: async (_sheet, deck) => ({
        type: 'ok',
        deck,
        rows: [deckRow({ set: 's1', collectorNumber: '1', cardId: '22' }), deckRow({ row: 3, set: 's9', collectorNumber: '7', cardId: 'gone' })],
      }),
      doFetch: async () => new Response(JSON.stringify({ sets: [{ code: 's1', name: 'Saga (2012)', type: 'series' }], printings: [issue] })),
    })
    expect(s.decks[0]!.rows.map((r) => r.extras)).toEqual([{ Writers: 'Vaughan' }, undefined])
    expect(load).toHaveBeenCalledTimes(1)
  })
})
