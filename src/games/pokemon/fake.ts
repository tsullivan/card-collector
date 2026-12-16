/** The pretend Pokémon sheets for `npm run dev:pokemon:fake`. */
import type { FakeData } from '../game.ts'

export const fake: FakeData = {
  sheetName: 'Tim Pokémon Collection',
  longSheetName: 'Tim’s Pokémon collection, every set since the Base Set, 2026',
  friendSheetName: 'Henry Pokémon Collection',
  decks: {
    usual: ['Charizard ex', 'Trade Binder'],
    long: ['Charizard ex League deck (two Ultra Balls still to find)', 'Trade Binder'],
    many: [
      'Charizard ex', 'Trade Binder', 'Gardevoir', 'Dragapult', 'Lugia', 'Miraidon', 'Lost Box',
      'Kitchen Table', 'Vintage', 'Promos', 'Bulk', 'Draft Leftovers',
    ],
  },
  notes: {
    'Charizard ex': 'Charizard ex · Standard. Rare Candy from Charmander straight to Charizard.',
  },
  samples: {
    Collection: [
      { name: 'Pikachu', qty: 4 },
      { name: 'Pikachu', qty: 1, finish: 'reverse', condition: 'LP' },
      { name: 'Charizard ex', qty: 1, finish: 'holo' },
      { name: 'Eevee', qty: 3, condition: 'MP' },
      { name: 'Ultra Ball', qty: 4 },
      { name: "Professor's Research", qty: 1, finish: 'holo' },
      { name: "Professor's Research", qty: 2 },
      { name: 'Iono', qty: 2 },
      { name: 'Mewtwo', qty: 1, condition: 'HP' },
      { name: 'Fire Energy', qty: 8 },
    ],
    'Charizard ex': [
      { name: 'Charmander', qty: 4 },
      { name: 'Charmeleon', qty: 1 },
      { name: 'Charizard ex', qty: 3, finish: 'holo' },
      { name: 'Rare Candy', qty: 4 },
      { name: 'Arven', qty: 4 },
      { name: 'Fire Energy', qty: 6 },
    ],
    'Trade Binder': [
      { name: 'Snorlax', qty: 2 },
      { name: 'Gengar', qty: 1, finish: 'holo' },
      { name: 'Double Turbo Energy', qty: 4 },
    ],
  },
}
