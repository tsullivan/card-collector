/** What the page's game calls its things, for the app's messages: Magic has cards, Comics has comics. */
import { game } from '../games/current.ts'
import type { GameWords } from '../games/game.ts'

/** Read when it's needed rather than kept, as tests change the game. */
export const words = (): GameWords => game.text.words

/** For the start of a sentence or a heading. */
export const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1)

/** "1 card", "7 cards". */
export const cardsText = (n: number): string => `${n} ${n === 1 ? words().card : words().cards}`
