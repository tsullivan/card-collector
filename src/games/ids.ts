/** Every game: its folder here, its address in the app, and its card data's folder. Node reads this too. */
export const GAME_IDS = ['mtg', 'pokemon', 'comics', 'dragondice'] as const

export type GameId = (typeof GAME_IDS)[number]
