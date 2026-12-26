/** Dragon Dice. A species is a group, as a set of cards is, and every die has just one version. */
import type { Game } from '../game.ts'
import { deckInfo } from './deckInfo.ts'
import { ELEMENTS } from './elements.ts'
import logoUrl from './logo.svg'
import { healthRating } from './health.ts'
import { meta } from './meta.ts'
import { INKS, pictureColors } from './pictureColors.ts'
import { classHeading, compareClassAndSize, filterText } from './transform.ts'
import watermarkUrl from './watermark.svg'

/** After the species, which are in alphabetical order. */
const LAST_GROUPS = [
  'Dragonkin', 'Eldarim', 'Dragons: Drakes', 'Dragons: Wyrms',
  'Coastland', 'Deadland', 'Feyland', 'Flatland', 'Highland', 'Swampland', 'Wasteland',
  'Items and Artifacts',
]

export const game: Game = {
  ...meta,
  logo: { url: logoUrl, width: 920, height: 66 },
  watermarkUrl,
  disclaimer:
    'Dragon Dice® is a registered trademark of SFR, Inc., which owns the icons too. This app isn’t produced or endorsed by SFR, Inc.',
  defaultSheetName: 'My Dragon Dice Collection',
  finishes: [{ id: 'normal', label: 'Normal' }],
  languages: [{ code: 'en', name: 'English' }],
  noSetCodes: true,
  noPrices: true,
  noReleaseDates: true,
  conditionOnly: true,
  oneSetEach: true,
  squarePictures: true,
  localPictures: true,
  bands: ELEMENTS,
  pictureColors,
  inks: INKS,
  rating: healthRating,
  // Dice have no numbers.
  numberKey: (num) => num,
  parseSetNumber: () => null,
  companionSet: () => undefined,
  filterText,
  deckInfo,
  typeSortLabel: 'Species/Class or Land',
  typeGroup: (card) => card.setName || 'Other',
  compareTypeGroups: (a, b) => LAST_GROUPS.indexOf(a) - LAST_GROUPS.indexOf(b) || a.localeCompare(b),
  compareInTypeGroup: compareClassAndSize,
  typeSubgroup: classHeading,
  text: {
    words: {
      card: 'die',
      cards: 'dice',
      printing: 'die',
      printings: 'dice',
      data: 'dice data',
      set: 'group',
      deck: 'force',
      decks: 'forces',
      searchLink: 'Search for this die',
    },
    searchLabel: 'Search dice',
    searchPlaceholder: 'Species, unit, dragon, terrain or item: coral elves',
    emptyEntry: 'Search for a die to see what Enter will add.',
    printingFilter: 'Filter: class, size, element',
    setFilter: 'Filter: class, size, element',
    deckFilter: 'Filter: species, class, element',
    detailsLabel: 'Details',
    // Dice aren't ranked, so this is never shown.
    rankLabel: 'Popularity rank',
    examples: {
      set: 'amazons',
      nameInSet: 'amazons seer',
      deckFilter: 'amazons, cavalry, fire',
    },
  },
}
