/** Magic: The Gathering. */
import type { Game } from '../game.ts'
import logoUrl from './logo.svg'
import watermarkUrl from './mana-symbols.svg'
import { meta } from './meta.ts'

export const game: Game = {
  ...meta,
  // The lettering, traced from the header artwork.
  logo: { url: logoUrl, width: 746, height: 62 },
  watermarkUrl,
  disclaimer:
    'This app isn’t produced or endorsed by Scryfall. Magic: The Gathering is © Wizards of the Coast.',
  defaultSheetName: 'My MTG Collection',
  text: {
    searchLabel: 'Search cards and tokens',
    searchPlaceholder: 'Name, set code, or both. Also m10 146, or 3x bolt',
    emptyEntry: 'Search for a card or token to see what Enter will add.',
    printingFilter: 'Filter: set, number, 1/1, red',
    setFilter: 'Filter: name, number, 1/1',
    deckFilter: 'Filter: set, number, foil, LP',
    detailsLabel: 'Token details',
    rankLabel: 'EDHREC popularity rank',
    examples: {
      set: 'soi',
      nameInSet: 'bolt m10',
      setNumber: 'm10 146',
      deckFilter: 'bolt, human, legendary, token, m10',
    },
  },
}
