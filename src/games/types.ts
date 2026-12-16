/**
 * What a card game tells the build script and Vite. Node loads this side of a game, so nothing
 * here may need the browser. The app's side is in `game.ts`.
 */

export interface GameMeta {
  /** The game's folder under src/games, and under public/data and data-cache. */
  id: string
  /** The app's name, in the logo's alt text and the page title. */
  name: string
  /** Google only accepts sign-ins from a registered address, so each game has its own. */
  port: number
  /** `npm run dev:fake`'s port, so its stored settings and queue stay separate. */
  fakePort: number
  /** Where cards and prices come from. Also names the sheet's ID and URL columns. */
  source: { name: string; url: string }
}
