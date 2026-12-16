/** The pretend Magic sheets for `npm run dev:fake`. */
import type { FakeData } from '../game.ts'

export const fake: FakeData = {
  sheetName: 'Tim MTG Collection',
  longSheetName: 'Tim and Henry’s shared Magic collection, all formats, 2026',
  friendSheetName: 'Henry MTG Collection',
  decks: {
    usual: ['Hit List', 'Night Shift'],
    long: ['Henry’s Night Shift Pauper deck (sideboard to fix)', 'Hit List'],
    many: [
      'Hit List', 'Night Shift', 'Burn', 'Elves', 'Mono White Weenie', 'Pauper Affinity', 'Standard Control',
      'Kitchen Table', 'Goblins', 'Reanimator', 'Tokens', 'Draft Leftovers',
    ],
  },
  notes: {
    'Night Shift': 'White-Blue Ninjas · Pauper. Bounce with Kor Skyfisher and Ninja of the Deep Hours.',
  },
  samples: {
    Collection: [
      { name: 'Lightning Bolt', qty: 4 },
      { name: 'Lightning Bolt', qty: 1, finish: 'foil', condition: 'LP' },
      { name: 'Counterspell', qty: 2 },
      { name: 'Llanowar Elves', qty: 3, condition: 'MP' },
      { name: 'Sol Ring', qty: 1, finish: 'foil' },
      { name: 'Brainstorm', qty: 4, language: 'ja' },
      { name: 'Delver of Secrets', qty: 2 },
      { name: 'Swords to Plowshares', qty: 1 },
      { name: 'Dark Ritual', qty: 3 },
      { name: 'Giant Growth', qty: 6, condition: 'HP' },
      { name: 'Goblin', qty: 5, kind: 'token' },
      { name: 'Treasure', qty: 8, kind: 'token' },
    ],
    'Hit List': [
      { name: 'Thoughtseize', qty: 1 },
      { name: 'Fatal Push', qty: 2, finish: 'foil' },
    ],
    'Night Shift': [
      { name: 'Kor Skyfisher', qty: 4 },
      { name: 'Ninja of the Deep Hours', qty: 3 },
      { name: 'Snap', qty: 2 },
    ],
  },
}
