import { describe, expect, test } from 'vitest'
import { deckRow } from '../test/fixtures.ts'
import { ownedCards } from './owned.ts'
import { planTransfer, transferText } from './transfer.ts'

const [bolt, shock] = ownedCards(
  [
    deckRow({ quantity: 4 }),
    deckRow({ row: 3, name: 'Shock', cardId: 'm10-50', quantity: 1 }),
  ],
  null,
)

describe('planning a transfer', () => {
  test('one move per row, with the Key, quantity, and what tells it from the card’s other rows', () => {
    expect(planTransfer('Box', 'Hit List', [{ card: bolt, quantity: 3 }, { card: shock, quantity: 1 }])).toEqual({
      ok: true,
      cards: 4,
      moves: [
        { from: 'Box', to: 'Hit List', key: 'm10-146|nonfoil|NM|en', quantity: 3, row: bolt.row, added: bolt.firstAdded, seen: 4 },
        { from: 'Box', to: 'Hit List', key: 'm10-50|nonfoil|NM|en', quantity: 1, row: 3, added: shock.firstAdded, seen: 1 },
      ],
    })
  })

  test.each([
    ['no rows', 'Box', 'Hit List', [], 'Select the cards to move.'],
    ['no deck', 'Box', '', [{ card: bolt, quantity: 1 }], 'Choose the deck to move them to.'],
    ['the same deck', 'Box', 'box', [{ card: bolt, quantity: 1 }], 'They’re already in Box. Choose another deck.'],
    ['an empty box', 'Box', 'Burn', [{ card: bolt, quantity: null }], 'Enter how many of Lightning Bolt to move.'],
    ['zero', 'Box', 'Burn', [{ card: bolt, quantity: 0 }], 'Enter how many of Lightning Bolt to move.'],
    ['a fraction', 'Box', 'Burn', [{ card: bolt, quantity: 1.5 }], 'Enter how many of Lightning Bolt to move.'],
    ['too many', 'Box', 'Burn', [{ card: bolt, quantity: 5 }], 'Box has only 4 of Lightning Bolt.'],
  ])('refuses %s', (_, from, to, lines, problem) => {
    expect(planTransfer(from, to, lines)).toEqual({ ok: false, problem })
  })

  test('refuses more than 200 rows, and more than 999 of one card', () => {
    const lines = Array.from({ length: 201 }, () => ({ card: bolt, quantity: 1 }))
    expect(planTransfer('Box', 'Burn', lines)).toEqual({ ok: false, problem: 'Move at most 200 rows at a time.' })
    const big = { ...bolt, quantity: 2000 }
    expect(planTransfer('Box', 'Burn', [{ card: big, quantity: 1000 }])).toEqual({
      ok: false,
      problem: 'Move at most 999 of one card at a time.',
    })
  })

  test('says what moves', () => {
    expect(transferText(1, 'Box', 'Burn')).toBe('1 card from Box to Burn')
    expect(transferText(7, 'Box', 'Burn')).toBe('7 cards from Box to Burn')
  })
})
