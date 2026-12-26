/** The Pages site's games and addresses. It's served from a folder, such as `/card-collector/`. */
import type { Game } from '../games/game.ts'
import { gameFromPath } from '../games/registry.ts'

/** The games with a snapshot, which the build fills in. */
export const PUBLISHED = String(import.meta.env.VITE_PAGES_GAMES ?? '').split(',').filter(Boolean)

/** `/card-collector/mtg/` names a game. The folder itself is the front page. */
export const publishedGame = (path: string, base: string) =>
  path.startsWith(base) ? gameFromPath(path.slice(base.length).replace(/index\.html$/, '')) : null

/** A game as the site runs it: no helper to ask, and pictures only where they may be shown. */
export function forPages(game: Game): Game {
  return {
    ...game,
    remote: false,
    ...(game.localPictures ? { noPictureText: 'Picture not shown here' } : {}),
    // The snapshot has every detail there is.
    ...(game.details ? { details: { ...game.details, load: async () => ({}) } } : {}),
  }
}
