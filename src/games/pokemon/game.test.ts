/** The shared search and lookup, run with the Pokémon game in place of the default. */
import '../../test/pokemon.ts'
import { describe, expect, test } from 'vitest'
import { detailsText } from '../../lib/cards.ts'
import { prepareCardData } from '../../lib/data/load.ts'
import { findBySetNumber } from '../../lib/data/lookup.ts'
import { SCHEMA_VERSION } from '../../lib/data/types.ts'
import { ownedCards } from '../../lib/owned.ts'
import { kindGroupOf, sortOwned, typeGroupOf } from '../../lib/sortOwned.ts'
import { sortPrintings } from '../../lib/sortPrintings.ts'
import { filterPrintings, suggest } from '../../lib/suggestions.ts'
import { deckRow } from '../../test/fixtures.ts'
import { printing } from './fixtures.ts'
import { game } from './index.ts'

const squirtle = printing(1, 'Squirtle', { Number: '007/165', Rarity: 'Common', 'Card Type': 'Water', HP: '60', Stage: 'Basic' })
const charizard = printing(2, 'Charizard ex', { Number: '006/165', Rarity: 'Double Rare', 'Card Type': 'Fire', HP: '330', Stage: 'Stage 2' }, ['Holofoil'])
const iono = printing(3, 'Iono', { Number: '185/193', Rarity: 'Uncommon', 'Card Type': 'Supporter' })
const energy = printing(4, 'Fire Energy', { Number: '002', 'Card Type': 'Basic Energy' })

const index = {
  schemaVersion: SCHEMA_VERSION,
  builtAt: '2026-12-15T00:00:00Z',
  sourceUpdatedAt: '2026-12-15T00:00:00Z',
  sets: [{ code: 'mew', name: 'Scarlet & Violet 151', type: 'expansion' }],
  printings: [squirtle, charizard, iono, energy],
}
const data = prepareCardData(index)

describe('set and number', () => {
  test('are read as printed on the card', () => {
    expect(game.parseSetNumber('mew 6')).toEqual({ set: 'mew', num: '6' })
    expect(game.parseSetNumber('MEW 006/165')).toEqual({ set: 'MEW', num: '006' })
    expect(game.parseSetNumber('brs TG05 / TG30')).toEqual({ set: 'brs', num: 'TG05' })
    expect(game.parseSetNumber('swshp swsh001')).toEqual({ set: 'swshp', num: 'swsh001' })
    expect(game.parseSetNumber('charizard ex')).toBeNull()
  })

  test('find a padded number with or without its zeros', () => {
    for (const typed of ['6', '006']) {
      expect(findBySetNumber(data.bySetNumber, data.sets, 'mew', typed)).toEqual([charizard])
    }
    expect(suggest(data, 'mew 7').items[0]).toMatchObject({ type: 'lookup', printing: squirtle })
    expect(filterPrintings([squirtle, charizard], '7', data.sets)).toEqual([squirtle])
  })

  test('find both cards when a set prints "3" and "003", the one typed first', () => {
    const rowlet = printing(5, 'Rowlet', { Number: '003/064', Rarity: 'Common', 'Card Type': 'Grass', HP: '60', Stage: 'Basic' })
    const water = printing(6, 'Water Energy', { Number: '3', 'Card Type': 'Basic Energy' })
    const both = prepareCardData({ ...index, printings: [rowlet, water] })
    expect(findBySetNumber(both.bySetNumber, both.sets, 'mew', '3')).toEqual([water, rowlet])
    expect(findBySetNumber(both.bySetNumber, both.sets, 'mew', '003')).toEqual([rowlet, water])
  })

  test('match a sheet row’s number to its printing', () => {
    const row = deckRow({ cardId: '1', set: 'mew', collectorNumber: '007' })
    expect(ownedCards([row], data)[0]!.printing).toEqual(squirtle)
  })
})

describe('grid filter', () => {
  const unnumbered = printing(7, 'Metal Energy (2022 Unnumbered)', { 'Card Type': 'Basic Energy' })
  const cosmos = printing(8, 'Metal Energy (Cosmos Holo)', { 'Card Type': 'Basic Energy' })
  const all = [{ ...unnumbered, released: '' }, { ...cosmos, released: '2023-03-31' }]
  const ids = (filter: string) => filterPrintings(all, filter, data.sets).map((p) => p.id)

  test('finds a year in the release date or the version', () => {
    expect(ids('2022')).toEqual(['7'])
    expect(ids('2023')).toEqual(['8'])
  })

  test('finds a version by its words', () => {
    expect(ids('cosmos')).toEqual(['8'])
  })
})

describe('deck info', () => {
  const card = (p: typeof squirtle, quantity: number) =>
    deckRow({ row: Number(p.id), key: p.id, cardId: p.id, set: p.set, collectorNumber: p.num, name: p.name, quantity })

  test('counts Pokémon by stage and type, and names Trainers and Energy', () => {
    const rows = [card(squirtle, 4), card(charizard, 2), card(iono, 3), card(energy, 8), deckRow({ row: 9, cardId: 'gone', quantity: 1 })]
    const [types, stages, colors, trainers, energies] = game.deckInfo(ownedCards(rows, data))
    expect(types).toMatchObject({ rows: [{ label: 'Pokémon', cards: 6 }, { label: 'Trainers', cards: 3 }, { label: 'Energy', cards: 8 }, { label: 'Not in card data', cards: 1 }] })
    expect(stages).toMatchObject({ rows: [{ label: 'Basic', cards: 4 }, { label: 'Stage 1', cards: 0 }, { label: 'Stage 2', cards: 2 }] })
    expect(colors).toMatchObject({ rows: [{ label: 'Fire', cards: 2 }, { label: 'Water', cards: 4 }] })
    expect(trainers).toMatchObject({ groups: [{ label: 'Supporter', cards: 3, names: [{ label: 'Iono', cards: 3 }] }] })
    expect(energies).toMatchObject({ groups: [{ label: 'Basic Energy', cards: 8 }] })
  })
})

test('the Details column says which version a card is', () => {
  expect(detailsText(squirtle)).toBe('')
  const art = printing(5, 'Squirtle', { Number: '170/165', Rarity: 'Illustration Rare', 'Card Type': 'Water' })
  expect(detailsText(art)).toBe('Illustration Rare')
})

const row = (p: typeof squirtle) => deckRow({ row: Number(p.id), key: p.id, cardId: p.id, set: p.set, collectorNumber: p.num, name: p.name })

test('the type sort groups cards by set name, with a row of no known set last', () => {
  const rows = [
    deckRow({ row: 9, name: 'Lost', cardId: 'gone', set: 'x', setName: '', quantity: 1 }),
    { ...row(squirtle), setName: 'Scarlet & Violet 151' },
    { ...row(iono), setName: 'Paldea Evolved' },
  ]
  const sorted = sortOwned(ownedCards(rows, data), 'type')
  expect(sorted.map((c) => [typeGroupOf(c), c.name])).toEqual([
    ['Paldea Evolved', 'Iono'], ['Scarlet & Violet 151', 'Squirtle'], ['Other', 'Lost'],
  ])
})

test('the energy and card type sort groups Pokémon by type, with Trainers and Energy apart', () => {
  const rows = [
    deckRow({ row: 9, name: 'Lost', cardId: 'gone', set: 'x', quantity: 1 }),
    row(energy), row(iono), row(squirtle), row(charizard),
  ]
  const sorted = sortOwned(ownedCards(rows, data), 'kind')
  expect(sorted.map((c) => [kindGroupOf(c), c.name])).toEqual([
    ['Fire', 'Charizard ex'], ['Water', 'Squirtle'], ['Trainer', 'Iono'], ['Energy', 'Fire Energy'], ['Other', 'Lost'],
  ])
  const printings = sortPrintings(index.printings, 'kind', data.sets)
  expect(printings.map((p) => p.name)).toEqual(['Charizard ex', 'Squirtle', 'Iono', 'Fire Energy'])
})
