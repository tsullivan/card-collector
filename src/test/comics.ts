/** Imported first by a test, so that the shared code it imports next runs as Comics. */
import { setGame } from '../games/current.ts'
import { game } from '../games/comics/index.ts'

setGame(game)
