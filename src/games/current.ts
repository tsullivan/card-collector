/**
 * The game this page runs. `main.tsx` picks it from the address and sets it before it loads the
 * app, so shared code can read `game` anywhere. Switching games loads a new page.
 */
import type { Game } from './game.ts'

export let game: Game

export function setGame(next: Game): void {
  game = next
}

/**
 * Starts the name of everything kept in the browser. Games share an address, so each needs its
 * own. Magic's is what was used before there were others.
 */
export const storagePrefix = (): string => `${game.id}-typeahead.`
