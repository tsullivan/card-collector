/** The pretend comic sheets for `npm run dev:fake`. */
import type { FakeData } from '../game.ts'

export const fake: FakeData = {
  sheetName: 'Tim Comic Collection',
  longSheetName: 'Tim’s comic collection, every series I read since I was ten, 2026',
  friendSheetName: 'Henry Comic Collection',
  decks: {
    usual: ['Long Box 1', 'Short Box'],
    long: ['Long Box 1, Marvel from the 2020s (the rest are in the garage)', 'Short Box'],
    many: [
      'Long Box 1', 'Short Box', 'Long Box 2', 'Long Box 3', 'Graded', 'Variants', 'To Read',
      'Bagged and Boarded', 'Under the Bed', 'Garage', 'Lent Out', 'Duplicates',
    ],
  },
  notes: {
    'Long Box 1': 'Marvel, newest on top. Fantastic Four and the Queen in Black event.',
  },
  samples: {
    Collection: [
      { name: 'Fantastic Four #1', qty: 1 },
      { name: 'Fantastic Four #2', qty: 2 },
      { name: 'Fantastic Four #4', qty: 1, condition: 'LP' },
      { name: 'Queen in Black #1', qty: 1 },
    ],
    'Long Box 1': [
      { name: 'Fantastic Four #7', qty: 1 },
      { name: 'Fantastic Four #9', qty: 1 },
      { name: 'Queen in Black #1', qty: 2 },
    ],
    'Short Box': [{ name: 'Fantastic Four #1', qty: 1 }],
  },
}
