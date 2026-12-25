/** Which game an address asks for, and how to load it. */
import type { Game } from './game.ts'
import { GAME_IDS } from './ids.ts'
import type { GameId } from './ids.ts'

// Each game is its own download, fetched only by its own pages.
const LOADERS: Record<GameId, () => Promise<{ game: Game }>> = {
  mtg: () => import('./mtg/index.ts'),
  pokemon: () => import('./pokemon/index.ts'),
  comics: () => import('./comics/index.ts'),
  dragondice: () => import('./dragondice/index.ts'),
}

/** `/mtg` or `/pokemon/` name a game. Anything else gets the landing page. */
export function gameFromPath(path: string): GameId | null {
  const name = path.replace(/^\/|\/$/g, '')
  return GAME_IDS.find((id) => id === name) ?? null
}

export const loadGame = async (id: GameId): Promise<Game> => (await LOADERS[id]()).game
