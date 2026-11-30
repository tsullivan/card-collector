import { describe, expect, test } from 'vitest'
import { deckSuffix, mergeDecks, validateDeckName } from './decks.ts'

describe('deck names', () => {
  test.each([
    ['Elves', null],
    ['  Elves  ', null],
    ['', 'Enter a name.'],
    ['   ', 'Enter a name.'],
    ['x'.repeat(100), null],
    ['x'.repeat(101), 'Use at most 100 characters.'],
    ['a\tb', 'Remove the special characters.'],
    ['log', '“Log” is used by the sheet itself.'],
    ['burn', 'There’s already a deck called “Burn”.'],
    ['COLLECTION', 'There’s already a deck called “Collection”.'],
  ])('%j → %j', (name, error) => {
    expect(validateDeckName(name, ['Collection', 'Burn'])).toBe(error)
  })

  test('merging puts Collection first, sorts the rest and drops case duplicates', () => {
    expect(mergeDecks(['elves', 'Burn'], ['Collection', 'Elves', 'aggro', 'Log'], [''])).toEqual([
      'Collection',
      'aggro',
      'Burn',
      'elves',
    ])
    expect(mergeDecks()).toEqual(['Collection'])
  })

  test('messages only name decks other than Collection', () => {
    expect(deckSuffix('Collection', 'to')).toBe('')
    expect(deckSuffix('Burn', 'from')).toBe(' from Burn')
  })
})
