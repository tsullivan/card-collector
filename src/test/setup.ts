/** Shared tests run as Magic. A game's own tests set theirs, as `test/pokemon.ts` does. */
import { setGame } from '../games/current.ts'
import { game } from '../games/mtg/index.ts'

setGame(game)
