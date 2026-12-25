// @vitest-environment jsdom
import '../../test/dragondice.ts'
import { expect, test } from 'vitest'
import { wordsOnScreens } from '../../test/screens.tsx'
import { die, index } from './fixtures.ts'

test('no screen calls a die a card or a printing, or shows what dice don’t have', async () => {
  const words = await wordsOnScreens({
    printings: [die('Fighter'), die('Archer')],
    sets: index.sets,
    query: 'fighter',
  })
  expect(words.filter((w) => /\b(cards?|printings?|decks?)\b/i.test(w))).toEqual(['Card Collector Dragon Dice'])
  expect(words.filter((w) => /#|finish|language|released|collector number|undefined|· ·|\(, |, \)/i.test(w))).toEqual([])
  // It went where it meant to.
  for (const seen of ['Adding dice to', 'Die details', 'In this force', 'Dice to move', 'Search for this die', 'All 6 faces', 'Air and Water']) {
    expect(words.some((w) => w.includes(seen)), seen).toBe(true)
  }
})
