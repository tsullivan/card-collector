/** Dragon Dice, as the build script and the app's front page see it. */
import type { GameMeta } from '../types.ts'

export const meta: GameMeta = {
  id: 'dragondice',
  name: 'Card Collector Dragon Dice',
  source: { name: 'Dragon Dice', url: 'https://www.sfr-inc.com' },
  kinds: [
    { id: 'unit', label: 'Unit', plural: 'units' },
    { id: 'dragon', label: 'Dragon', plural: 'dragons' },
    // Each land is a group, and they're all in the one called "Major and Minor Terrains" too.
    { id: 'terrain', label: 'Terrain', plural: 'terrains', underParentSet: true },
    { id: 'item', label: 'Item', plural: 'items' },
  ],
}
