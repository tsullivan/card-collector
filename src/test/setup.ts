/** Shared tests run as Magic. A game's own tests set theirs, as `test/pokemon.ts` does. */
import { beforeEach } from 'vitest'
import { setGame } from '../games/current.ts'
import { game } from '../games/mtg/index.ts'

setGame(game)

// The app keeps its search in the address. Each test starts from a clean one, with no entries
// ahead left by a test that ended on Back.
beforeEach(() => {
  if (typeof window === 'undefined') return
  window.history.pushState(null, '', '/')
  window.history.replaceState(null, '', '/')
})
