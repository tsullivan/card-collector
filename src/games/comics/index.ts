/** Comic books, one printing per issue and cover. */
import type { Game } from '../game.ts'
import { barcodeDigits, matchBarcode } from './barcode.ts'
import { matchesDate, splitDate, tidySearch } from './dates.ts'
import { deckInfo } from './deckInfo.ts'
import { DETAIL_COLUMNS } from './details.ts'
import { createDetailsLoader } from './loadDetails.ts'
import logoUrl from './logo.svg'
import { meta } from './meta.ts'
import { compareTitles } from './titles.ts'
import watermarkUrl from './watermark.svg'

const loadIssue = createDetailsLoader()

export const game: Game = {
  ...meta,
  logo: { url: logoUrl, width: 920, height: 62 },
  watermarkUrl,
  disclaimer:
    'Comic details come from the Grand Comics Database (comics.org), shared under CC BY-SA 4.0. This app isn’t produced or endorsed by the Grand Comics Database or any publisher.',
  defaultSheetName: 'My Comic Collection',
  // A comic has one finish. Covers are separate printings.
  finishes: [{ id: 'normal', label: 'Normal' }],
  languages: [{ code: 'en', name: 'English' }],
  remote: true,
  details: { columns: DETAIL_COLUMNS, load: loadIssue },
  noSetCodes: true,
  noPrices: true,
  localPictures: true,
  // Marvel's issues read "2 (728)": the count before the bracket is what's said aloud.
  numberKey: (num) => num.replace(/\s*\(.*$/, '').replace(/^0+(?=\d)/, ''),
  // Comics are found by series and number, as in "fantastic four 2".
  parseSetNumber: () => null,
  companionSet: () => undefined,
  tidySearch,
  findBarcode: (text, printings) => {
    const digits = barcodeDigits(text)
    return digits ? matchBarcode(printings, (printing) => printing.barcode, digits) : null
  },
  splitDate,
  matchesDate,
  // A variant's cover is described by its artist, as in "Joe Jusko Cover".
  filterText: (printing) => printing.details ?? '',
  deckInfo,
  // Comics group by series, such as "Saga (2012)", not by card type. One without goes under "Other".
  typeSortLabel: 'Title',
  typeGroup: (card) => card.setName || 'Other',
  compareTypeGroups: compareTitles,
  text: {
    words: {
      card: 'comic',
      cards: 'comics',
      // Each cover is a comic of its own.
      printing: 'comic',
      printings: 'comics',
      data: 'comic data',
      set: 'set',
      deck: 'deck',
      decks: 'decks',
      searchLink: 'Search for this comic',
    },
    searchLabel: 'Search comics',
    searchPlaceholder: 'Series, number, date or barcode: fantastic four 2 october 2025',
    emptyEntry: 'Search for a comic to see what Enter will add.',
    printingFilter: 'Filter: cover artist, number, month, year',
    setFilter: 'Filter: series name or number',
    deckFilter: 'Filter: series, publisher, writer, artist',
    detailsLabel: 'Cover',
    // Comics aren't ranked, so this is never shown.
    rankLabel: 'Popularity rank',
    examples: {
      set: 'fantastic four',
      nameInSet: 'queen in black',
      setNumber: 'fantastic four 2',
      deckFilter: 'marvel, venom, mcfarlane',
    },
  },
}
