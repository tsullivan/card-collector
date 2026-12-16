/** Imported first by a test, so that the shared code it imports next runs as Pokémon. */
import { setGame } from '../games/current.ts'
import { game } from '../games/pokemon/index.ts'

setGame(game)
