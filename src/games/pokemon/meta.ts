/** Pokémon, as the build script and Vite see it. */
import type { GameMeta } from '../types.ts'

export const meta: GameMeta = {
  id: 'pokemon',
  name: 'Card Collector Pokémon',
  port: 5175,
  fakePort: 5176,
  source: { name: 'TCGplayer', url: 'https://www.tcgplayer.com' },
  kinds: [{ id: 'card', label: 'Card', plural: 'cards' }],
}
