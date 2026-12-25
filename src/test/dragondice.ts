/** Imported first by a test, so that the shared code it imports next runs as Dragon Dice. */
import { setGame } from '../games/current.ts'
import { game } from '../games/dragondice/index.ts'

setGame(game)
