// @vitest-environment jsdom
import '../../test/comics.ts'
import { expect, test } from 'vitest'
import { wordsOnScreens } from '../../test/screens.tsx'
import { comic } from './fixtures.ts'

test('no screen calls a comic a card or a printing', async () => {
  const words = await wordsOnScreens({
    printings: [comic(), comic({ id: 2, number: '3 (729)' })],
    sets: [{ code: 's225304', name: 'Fantastic Four (2025)', type: 'series' }],
    query: 'fantastic four 2',
  })
  expect(words.filter((w) => /\b(cards?|printings?)\b/i.test(w))).toEqual(['Card Collector Comics'])
  // It went where it meant to.
  for (const seen of ['Adding comics to', 'Comic details', 'In this deck', 'Comics to move', 'Search for this comic']) {
    expect(words.some((w) => w.includes(seen)), seen).toBe(true)
  }
})
