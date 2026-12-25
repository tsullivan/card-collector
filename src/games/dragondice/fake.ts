/** The pretend Dragon Dice sheets for `npm run dev:fake`. */
import type { FakeData } from '../game.ts'

export const fake: FakeData = {
  sheetName: 'Tim Dragon Dice Collection',
  longSheetName: 'Tim’s Dragon Dice collection, every species since the first starter set, 2026',
  friendSheetName: 'Henry Dragon Dice Collection',
  decks: {
    usual: ['Coral Elves 24', 'Undead Horde'],
    long: ['Coral Elves 24 points, with a Wyrm that matches them (still two short)', 'Undead Horde'],
    many: [
      'Coral Elves 24', 'Undead Horde', 'Goblins', 'Lava Elves', 'Amazons', 'Treefolk', 'Starter Set',
      'To Trade', 'Lent Out', 'Tournament 36', 'Dragons', 'Terrains',
    ],
  },
  notes: {
    'Coral Elves 24': 'Coral Elves · 24 points. Coastlands suit them: air and water.',
  },
  samples: {
    Collection: [
      { name: 'Seer', qty: 2 },
      { name: 'Oakling', qty: 3 },
      { name: 'Fighter', qty: 4 },
      { name: 'Bladesman', qty: 2, condition: 'LP' },
      { name: 'Dragonfoal (Air)', qty: 1 },
      { name: 'Dragonmaster (Fire)', qty: 1 },
      { name: 'Follower (Death)', qty: 2 },
      { name: 'Drake (Fire)', qty: 1, kind: 'dragon' },
      { name: 'Wyrm (Ivory/Death)', qty: 1, kind: 'dragon' },
      { name: 'Drake (White)', qty: 1, kind: 'dragon' },
      { name: 'Coastland City', qty: 1, kind: 'terrain' },
      { name: 'Deadland Knoll', qty: 1, kind: 'terrain' },
      { name: 'Highland Tower', qty: 2, kind: 'terrain' },
      { name: 'Dawn Blade (Fire)', qty: 2, kind: 'item' },
      { name: 'Gold Medallion', qty: 1, kind: 'item' },
    ],
    'Coral Elves 24': [
      { name: 'Fighter', qty: 4 },
      { name: 'Knight', qty: 1 },
      { name: 'Trooper', qty: 1 },
      { name: 'Archer', qty: 2 },
      { name: 'Enchanter', qty: 1 },
      { name: 'Eagle Knight', qty: 1 },
      { name: 'Gryphon', qty: 1 },
      { name: 'Ring of Stars (Air)', qty: 1, kind: 'item' },
      { name: 'Wyrm (Air/Water)', qty: 1, kind: 'dragon' },
      { name: 'Coastland City', qty: 1, kind: 'terrain' },
      { name: 'Coastland Temple', qty: 1, kind: 'terrain' },
    ],
    'Undead Horde': [
      { name: 'Zombie', qty: 4 },
      { name: 'Vampire', qty: 1, condition: 'MP' },
      { name: 'Lich', qty: 1 },
    ],
  },
}
