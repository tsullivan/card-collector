import { describe, expect, test } from 'vitest'
import { deckRow, indexFile, printing, token } from '../test/fixtures.ts'
import { prepareCardData } from './data/load.ts'
import { deckStats } from './deckStats.ts'
import { ownedCards } from './owned.ts'
import type { DeckRow } from './sheets/transport.ts'

const data = prepareCardData(
  indexFile([
    printing('m10', '146', 'Lightning Bolt', { colors: ['R'] }),
    printing('m10', '2', 'Island', { type: 'Basic Land — Island' }),
    printing('m10', '3', 'Great Furnace', { type: 'Artifact Land' }),
    printing('m10', '4', 'Ornithopter', { type: 'Artifact Creature — Thopter' }),
    printing('m10', '5', 'Sol Ring', { type: 'Artifact' }),
    printing('m10', '6', 'Fire // Ice', { type: 'Instant // Instant', colors: ['U', 'R'] }),
    printing('m10', '7', 'Spikefield Hazard // Spikefield Cave', { type: 'Instant // Land', colors: ['R'] }),
    token('tgk1', '4', 'Goblin'),
  ]),
)

const row = (num: string, name: string, quantity: number, overrides: Partial<DeckRow> = {}) =>
  deckRow({ row: Number(num), scryfallId: `m10-${num}`, collectorNumber: num, name, quantity, ...overrides })

const stats = (rows: DeckRow[]) => deckStats(ownedCards(rows, data))

describe('deckStats', () => {
  test('counts each card as one type, by its front face', () => {
    const result = stats([
      row('146', 'Lightning Bolt', 4),
      row('2', 'Island', 10),
      row('3', 'Great Furnace', 2),
      row('4', 'Ornithopter', 3),
      row('5', 'Sol Ring', 1),
      row('7', 'Spikefield Hazard // Spikefield Cave', 2),
      deckRow({ row: 20, kind: 'Token', name: 'Goblin', set: 'tgk1', scryfallId: 'tgk1-4', collectorNumber: '4', quantity: 5 }),
      row('99', 'Mystery Card', 1),
    ])
    expect(result).toMatchObject({
      cards: 28, lands: 12, creatures: 3, artifacts: 1, otherSpells: 6, tokens: 5, unknown: 1,
    })
    expect(result.landTypes).toEqual([
      { label: 'Basic Land — Island', cards: 10, names: [{ label: 'Island', cards: 10 }] },
      { label: 'Artifact Land', cards: 2, names: [{ label: 'Great Furnace', cards: 2 }] },
    ])
  })

  test('groups nonland cards by color: one color, then several, then none', () => {
    const result = stats([
      row('5', 'Sol Ring', 1),
      row('6', 'Fire // Ice', 2),
      row('146', 'Lightning Bolt', 4),
      row('2', 'Island', 10),
    ])
    expect(result.colors).toEqual([
      { label: 'Red', cards: 4 },
      { label: 'Blue/Red', cards: 2 },
      { label: 'Colorless', cards: 1 },
    ])
  })

  test('values each finish at today’s price, falling back to the sheet’s', () => {
    const result = stats([
      row('146', 'Lightning Bolt', 3, { priceUsd: '9.99' }),
      row('146', 'Lightning Bolt', 1, { row: 3, finish: 'foil' }),
      row('99', 'Mystery Card', 2, { priceUsd: '0.10' }),
      row('98', 'Unpriced Card', 4, { priceUsd: '' }),
    ])
    expect(result.value).toBe(6.2)
    expect(result.unpriced).toBe(4)
  })

  test('an empty deck is all zeros', () => {
    expect(stats([])).toMatchObject({ cards: 0, value: 0, unpriced: 0, landTypes: [], colors: [] })
  })
})
