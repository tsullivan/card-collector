import { describe, expect, test } from 'vitest'
import { deckRow, indexFile, printing, token } from '../test/fixtures.ts'
import { prepareCardData } from './data/load.ts'
import { cardCount, describeOwned, filterOwned, ownedCardData, ownedCards, scopeOf, searchFor, instantText } from './owned.ts'
import { parseQuantity } from './parseQuery.ts'
import { suggest, suggestionByKey } from './suggestions.ts'

const data = prepareCardData(
  indexFile([
    printing('m10', '146', 'Lightning Bolt'),
    printing('fdc', '163', 'Lightning Bolt'),
    printing('m10', '1', 'Boltwave'),
    printing('m10', '50', 'Shock'),
    token('tgk1', '4', 'Goblin'),
  ]),
)

const rows = [
  deckRow({ row: 2, name: 'Shock', cardId: 'm10-50', collectorNumber: '50', quantity: 2 }),
  deckRow({ row: 3, quantity: 4 }),
  deckRow({ row: 4, finish: 'foil', condition: 'LP', language: 'ja' }),
  deckRow({ row: 5, name: 'Goblin', kind: 'Token', cardId: 'tgk1-4', set: 'tgk1', setName: 'Guild Kit Tokens', collectorNumber: '4' }),
  deckRow({ row: 6, name: 'Mystery Promo', cardId: 'gone', set: 'xyz', setName: 'Unknown Promos', collectorNumber: '7' }),
  deckRow({ row: 7, quantity: 1 }),
]

describe('owned cards', () => {
  test('are sorted by name, find their printings, and keep ids for repeated keys', () => {
    const cards = ownedCards(rows, data)
    expect(cards.map((c) => [c.name, c.row])).toEqual([
      ['Goblin', 5], ['Lightning Bolt', 3], ['Lightning Bolt', 4], ['Lightning Bolt', 7], ['Mystery Promo', 6], ['Shock', 2],
    ])
    expect(cards[1].printing?.id).toBe('m10-146')
    expect(cards.find((c) => c.name === 'Mystery Promo')?.printing).toBeNull()
    expect(cards.map((c) => c.id)).toContain('m10-146|nonfoil|NM|en@7')
    expect(cards[1].id).toBe('m10-146|nonfoil|NM|en')
    expect(cardCount(cards)).toBe(10)
  })

  test('search only offers what the deck holds', () => {
    const owned = ownedCardData(data, ownedCards(rows, data))
    expect(suggest(owned, 'bolt').items.map((s) => s.entry.name)).toEqual(['Lightning Bolt'])
    expect(suggest(owned, 'bolt').items[0].entry.printings.map((p) => p.id)).toEqual(['m10-146'])
    expect(suggest(owned, 'boltwave').items).toEqual([])
  })

  test('an accepted search narrows to its printings', () => {
    const owned = ownedCardData(data, ownedCards(rows, data))
    const [name] = suggest(owned, 'lightning').items
    expect(scopeOf(name)).toEqual({
      key: name.key,
      label: 'Lightning Bolt',
      printingIds: new Set(['m10-146']),
    })
    const [lookup] = suggest(owned, 'm10 146').items
    expect(scopeOf(lookup).label).toBe('Lightning Bolt (M10 #146)')
  })

  describe('searching for a card', () => {
    const cardNamed = (name: string, set: string) =>
      ownedCards(rows, data).find((c) => c.name === name && c.set === set)!

    test('is by set and number, so Search opens on that printing', () => {
      const search = searchFor(cardNamed('Lightning Bolt', 'm10'))
      expect(search).toEqual({ query: '4 M10 146', pick: 'id|m10-146' })
      // The words find that printing first, under the very key the link opens.
      const [first] = suggest(data, parseQuantity(search.query).text).items
      expect(first.type === 'lookup' && first.printing.id).toBe('m10-146')
      expect(first.key).toBe(search.pick)
      expect(suggestionByKey(data, search.pick!)?.type).toBe('lookup')
    })

    test('has the number held in front when it is more than one, as Search reads it', () => {
      const four = ownedCards([deckRow({ row: 2, quantity: 4 })], data)[0]
      expect(searchFor(four)).toEqual({ query: '4 M10 146', pick: 'id|m10-146' })
      const mystery = ownedCards([deckRow({ row: 3, name: 'Mystery Promo', cardId: 'gone', set: 'xyz', collectorNumber: '7', quantity: 2 })], data)[0]
      expect(searchFor(mystery)).toEqual({ query: '2 Mystery Promo', pick: null })
    })

    test('finds each version of a card by its own set and number', () => {
      const other = ownedCards([deckRow({ row: 2, cardId: 'fdc-163', set: 'fdc', collectorNumber: '163' })], data)[0]
      const { query, pick } = searchFor(other)
      expect(query).toBe('FDC 163')
      expect(pick).toBe('id|fdc-163')
      const [first] = suggest(data, query).items
      expect(first.type === 'lookup' && first.printing.id).toBe('fdc-163')
    })

    test('is by set and number for a token too', () => {
      expect(searchFor(cardNamed('Goblin', 'tgk1'))).toEqual({ query: 'TGK1 4', pick: 'id|tgk1-4' })
    })

    test('is by name for a row the card data lacks', () => {
      expect(searchFor(cardNamed('Mystery Promo', 'xyz'))).toEqual({ query: 'Mystery Promo', pick: null })
    })

    test('is by name when the search box couldn’t read the set and number', () => {
      const odd = prepareCardData(indexFile([printing('x', '5', 'Odd Card'), printing('abcdefgh', '6', 'Long Code')]))
      const cards = ownedCards(
        [
          deckRow({ row: 2, name: 'Odd Card', cardId: 'x-5', set: 'x', collectorNumber: '5' }),
          deckRow({ row: 3, name: 'Long Code', cardId: 'abcdefgh-6', set: 'abcdefgh', collectorNumber: '6' }),
        ],
        odd,
      )
      expect(cards.map(searchFor)).toEqual([
        { query: 'Long Code', pick: null },
        { query: 'Odd Card', pick: null },
      ])
    })
  })

  test('the filter matches names, sets, numbers, finish, condition and language', () => {
    const cards = ownedCards(rows, data)
    const names = (filter: string) => filterOwned(cards, filter, data.sets).map((c) => `${c.name} ${c.row}`)
    expect(names('foil')).toEqual(['Lightning Bolt 4'])
    expect(names('lp')).toEqual(['Lightning Bolt 4'])
    expect(names('ja bolt')).toEqual(['Lightning Bolt 4'])
    expect(names('sho')).toEqual(['Shock 2'])
    expect(names('m10 50')).toEqual(['Shock 2'])
    // From the printing's token details, and from a row without card data.
    expect(names('1/1')).toEqual(['Goblin 5'])
    expect(names('xyz')).toEqual(['Mystery Promo 6'])
    expect(names('unknown')).toEqual(['Mystery Promo 6'])
  })

  test('the type line and kind match too, by the start of a word', () => {
    const cards = ownedCards(
      [...rows, deckRow({ row: 8, name: 'Lost Token', kind: 'Token', cardId: 'gone-too', set: 'xyz', collectorNumber: '8' })],
      data,
    )
    const names = (filter: string) => filterOwned(cards, filter, data.sets).map((c) => `${c.name} ${c.row}`)
    expect(names('instant')).toEqual(['Lightning Bolt 3', 'Lightning Bolt 4', 'Lightning Bolt 7', 'Shock 2'])
    expect(names('creat gob')).toEqual(['Goblin 5'])
    // Tokens by their type line, or by the sheet's Kind column without card data.
    expect(names('token')).toEqual(['Goblin 5', 'Lost Token 8'])
    expect(names('legendary')).toEqual([])
  })

  test('a printing’s flavor name matches too', () => {
    const snap = printing('sld', '2247', 'Snap', { flavorName: 'Kushala Daora’s Fury' })
    const withSnap = prepareCardData(indexFile([snap]))
    const cards = ownedCards([deckRow({ name: 'Snap', cardId: 'sld-2247', set: 'sld', collectorNumber: '2247' })], withSnap)
    const names = (filter: string) => filterOwned(cards, filter, withSnap.sets).map((c) => c.name)
    expect(names('Kushala Daora Fury')).toEqual(['Snap'])
    expect(names('kushala daora’s')).toEqual(['Snap'])
    expect(names('snap')).toEqual(['Snap'])
    expect(names('kushala bolt')).toEqual([])
  })

  test('describes a row and its date', () => {
    const [card] = ownedCards([deckRow({ finish: 'foil', condition: 'LP', quantity: 3 })], data)
    expect(describeOwned(card)).toBe('3× Lightning Bolt (M10 #146, Foil, LP, en)')
    const ms = Date.UTC(2025, 11, 9, 18)
    expect(instantText(ms)).toBe(new Date(ms).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }))
    expect(instantText(null)).toBe('')
  })
})
