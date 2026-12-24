import { describe, expect, test } from 'vitest'
import { deckRow, indexFile, printing, token } from '../test/fixtures.ts'
import { prepareCardData } from './data/load.ts'
import { ownedCards } from './owned.ts'
import { sortOwned, typeGroupOf } from './sortOwned.ts'

const data = prepareCardData(
  indexFile([
    printing('m10', '146', 'Lightning Bolt', { type: 'Instant' }),
    printing('m10', '8', 'Kor Skyfisher', { type: 'Creature — Kor Soldier' }),
    printing('m10', '9', 'Ajani Goldmane', { type: 'Legendary Planeswalker — Ajani' }),
    printing('m10', '70', 'Ornithopter', { type: 'Artifact Creature — Thopter' }),
    printing('m10', '80', 'Forest', { type: 'Basic Land — Forest' }),
    token('tgk1', '4', 'Goblin'),
  ]),
)

const row = (n: number, name: string, cardId: string, extra: object = {}) =>
  deckRow({ row: n, name, cardId, set: cardId.split('-')[0]!, collectorNumber: cardId.split('-')[1]!, ...extra })

const rows = [
  row(2, 'Lightning Bolt', 'm10-146', { priceUsd: '2.5', firstAdded: 300 }),
  row(3, 'Kor Skyfisher', 'm10-8', { priceUsd: '0.25', firstAdded: 100 }),
  row(4, 'Ajani Goldmane', 'm10-9', { priceUsd: '', firstAdded: null }),
  row(5, 'Ornithopter', 'm10-70', { priceUsd: '10', firstAdded: 200 }),
  row(6, 'Forest', 'm10-80', { priceUsd: '0.1', firstAdded: null }),
  row(7, 'Goblin', 'tgk1-4', { kind: 'Token', set: 'tgk1', collectorNumber: '4', priceUsd: '0.02', firstAdded: 400 }),
  row(8, 'Mystery', 'gone', { set: 'xyz', collectorNumber: '1', priceUsd: 'n/a' }),
]
const owned = ownedCards(rows, data)
const names = (sort: Parameters<typeof sortOwned>[1]) => sortOwned(owned, sort).map((c) => c.name)

describe('sorting a deck', () => {
  test('by name keeps the base order, and Z to A reverses it', () => {
    expect(names('name')).toEqual(['Ajani Goldmane', 'Forest', 'Goblin', 'Kor Skyfisher', 'Lightning Bolt', 'Mystery', 'Ornithopter'])
    expect(names('name-desc')).toEqual([...names('name')].reverse())
  })

  test('by date added puts rows with no date last, in name order', () => {
    expect(names('added')).toEqual(['Goblin', 'Lightning Bolt', 'Ornithopter', 'Kor Skyfisher', 'Ajani Goldmane', 'Forest', 'Mystery'])
    expect(names('added-old')).toEqual(['Kor Skyfisher', 'Ornithopter', 'Lightning Bolt', 'Goblin', 'Ajani Goldmane', 'Forest', 'Mystery'])
  })

  test('by released date puts rows the card data lacks last', () => {
    const dated = ownedCards(
      [row(2, 'Old', 'm10-146'), row(3, 'New', 'm10-8'), row(4, 'Lost', 'gone', { set: 'xyz', collectorNumber: '1' })],
      prepareCardData(
        indexFile([
          printing('m10', '146', 'Old', { released: '2010-07-16' }),
          printing('m10', '8', 'New', { released: '2020-01-01' }),
        ]),
      ),
    )
    expect(sortOwned(dated, 'released').map((c) => c.name)).toEqual(['New', 'Old', 'Lost'])
    expect(sortOwned(dated, 'released-old').map((c) => c.name)).toEqual(['Old', 'New', 'Lost'])
  })

  test('by price puts rows with no usable price last, whichever way it runs', () => {
    expect(names('price')).toEqual(['Ornithopter', 'Lightning Bolt', 'Kor Skyfisher', 'Forest', 'Goblin', 'Ajani Goldmane', 'Mystery'])
    expect(names('price-low')).toEqual(['Goblin', 'Forest', 'Kor Skyfisher', 'Lightning Bolt', 'Ornithopter', 'Ajani Goldmane', 'Mystery'])
  })

  test('by type groups by set name and code, sets in name order, by name inside one', () => {
    const bySet = ownedCards(
      [
        row(2, 'Lightning Bolt', 'm10-146'),
        row(3, 'Kor Skyfisher', 'm10-8', { set: 'zen', setName: 'Zendikar' }),
        row(4, 'Ajani Goldmane', 'm10-9'),
        row(5, 'Mystery', 'gone', { set: 'xyz', setName: '', collectorNumber: '1' }),
      ],
      data,
    )
    expect(sortOwned(bySet, 'type').map((c) => [typeGroupOf(c), c.name])).toEqual([
      ['Magic 2010 · M10', 'Ajani Goldmane'],
      ['Magic 2010 · M10', 'Lightning Bolt'],
      ['Zendikar · ZEN', 'Kor Skyfisher'],
      ['Other', 'Mystery'],
    ])
  })

  test('never changes the list it is given', () => {
    const before = owned.map((c) => c.id)
    sortOwned(owned, 'price')
    expect(owned.map((c) => c.id)).toEqual(before)
  })
})
