import { describe, expect, test } from 'vitest'
import { prepareCardData } from '../../lib/data/load.ts'
import { ownedCards } from '../../lib/owned.ts'
import type { DeckRow } from '../../lib/sheets/transport.ts'
import { deckRow, indexFile, printing, token } from '../../test/fixtures.ts'
import { deckInfo } from './deckInfo.ts'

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
  deckRow({ row: Number(num), cardId: `m10-${num}`, collectorNumber: num, name, quantity, ...overrides })

function info(rows: DeckRow[]) {
  const [types, lands, colors] = deckInfo(ownedCards(rows, data))
  if (types?.type !== 'counts' || lands?.type !== 'groups' || colors?.type !== 'bars') throw new Error('Unexpected sections')
  return {
    types: Object.fromEntries(types.rows.map((r) => [r.label, r.cards])),
    landTypes: lands.groups,
    colors: colors.rows,
  }
}

describe('Magic deck info', () => {
  test('counts each card as one type, by its front face', () => {
    const result = info([
      row('146', 'Lightning Bolt', 4),
      row('2', 'Island', 10),
      row('3', 'Great Furnace', 2),
      row('4', 'Ornithopter', 3),
      row('5', 'Sol Ring', 1),
      row('7', 'Spikefield Hazard // Spikefield Cave', 2),
      deckRow({ row: 20, kind: 'Token', name: 'Goblin', set: 'tgk1', cardId: 'tgk1-4', collectorNumber: '4', quantity: 5 }),
      row('99', 'Mystery Card', 1),
    ])
    expect(result.types).toEqual({
      Lands: 12, Creatures: 3, Artifacts: 1, 'Other spells': 6, Tokens: 5, 'Not in card data': 1,
    })
    expect(result.landTypes).toEqual([
      { label: 'Basic Land — Island', cards: 10, names: [{ label: 'Island', cards: 10 }] },
      { label: 'Artifact Land', cards: 2, names: [{ label: 'Great Furnace', cards: 2 }] },
    ])
  })

  test('groups nonland cards by color: one color, then several, then none', () => {
    const result = info([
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

  test('an empty deck has no lands, colors, tokens or unknown rows', () => {
    const result = info([])
    expect(result.types).toEqual({ Lands: 0, Creatures: 0, Artifacts: 0, 'Other spells': 0 })
    expect(result.landTypes).toEqual([])
    expect(result.colors).toEqual([])
  })
})
