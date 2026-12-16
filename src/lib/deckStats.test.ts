import { describe, expect, test } from 'vitest'
import { deckRow, indexFile, printing } from '../test/fixtures.ts'
import { prepareCardData } from './data/load.ts'
import { deckStats } from './deckStats.ts'
import { ownedCards } from './owned.ts'
import type { DeckRow } from './sheets/transport.ts'

const data = prepareCardData(indexFile([printing('m10', '146', 'Lightning Bolt')]))

const row = (num: string, name: string, quantity: number, overrides: Partial<DeckRow> = {}) =>
  deckRow({ row: Number(num), cardId: `m10-${num}`, collectorNumber: num, name, quantity, ...overrides })

const stats = (rows: DeckRow[]) => deckStats(ownedCards(rows, data))

describe('deckStats', () => {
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
    expect(stats([])).toEqual({ cards: 0, value: 0, unpriced: 0 })
  })
})
