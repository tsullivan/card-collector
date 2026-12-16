/** Pokémon, as the build script and the app's front page see it. */
import type { GameMeta } from '../types.ts'

export const meta: GameMeta = {
  id: 'pokemon',
  name: 'Card Collector Pokémon',
  source: { name: 'TCGplayer', url: 'https://www.tcgplayer.com' },
  kinds: [{ id: 'card', label: 'Card', plural: 'cards' }],
}
