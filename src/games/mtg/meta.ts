/** Magic: The Gathering, as the build script and the app's front page see it. */
import type { GameMeta } from '../types.ts'

export const meta: GameMeta = {
  id: 'mtg',
  name: 'Card Collector MTG',
  source: { name: 'Scryfall', url: 'https://scryfall.com' },
  kinds: [
    { id: 'card', label: 'Card', plural: 'cards' },
    { id: 'token', label: 'Token', plural: 'tokens', byFace: true, underParentSet: true, marked: true, reserved: 3 },
  ],
}
