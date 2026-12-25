import { expect, test } from 'vitest'
import { gameFromPath, loadGame } from './registry.ts'
import { GAME_IDS } from './ids.ts'

test('reads the game from the address', () => {
  expect(gameFromPath('/mtg')).toBe('mtg')
  expect(gameFromPath('/pokemon/')).toBe('pokemon')
  expect(gameFromPath('/comics')).toBe('comics')
  expect(gameFromPath('/dragondice')).toBe('dragondice')
  for (const path of ['/', '', '/yugioh', '/mtg/decks', '/MTG']) expect(gameFromPath(path)).toBeNull()
})

test('every game loads under its own id', async () => {
  for (const id of GAME_IDS) expect((await loadGame(id)).id).toBe(id)
})
