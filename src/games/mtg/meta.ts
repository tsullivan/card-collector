/** Magic: The Gathering, as the build script and Vite see it. */
import type { GameMeta } from '../types.ts'

export const meta: GameMeta = {
  id: 'mtg',
  name: 'Card Collector MTG',
  port: 5173,
  fakePort: 5174,
  source: { name: 'Scryfall', url: 'https://scryfall.com' },
  kinds: [
    { id: 'card', label: 'Card', plural: 'cards' },
    { id: 'token', label: 'Token', plural: 'tokens', byFace: true, underParentSet: true, marked: true, reserved: 3 },
  ],
}
