/** The Pokémon Trading Card Game. */
import { compareNames } from '../../lib/data/lookup.ts'
import type { Game } from '../game.ts'
import { CARD_WORDS } from '../words.ts'
import { deckInfo } from './deckInfo.ts'
import logoUrl from './logo.svg'
import { meta } from './meta.ts'
import watermarkUrl from './watermark.svg'
import { ENERGY_TYPES } from './transform.ts'

/** Energy types, then a Pokémon of no listed type, then the cards that aren't Pokémon. */
const KIND_GROUPS = [...ENERGY_TYPES, 'Pokémon', 'Trainer', 'Energy']

export const game: Game = {
  ...meta,
  logo: { url: logoUrl, width: 920, height: 62 },
  watermarkUrl,
  disclaimer:
    'Prices come by way of TCGCSV. This app isn’t produced or endorsed by TCGplayer or The Pokémon Company. Pokémon is © Nintendo, Creatures Inc. and GAME FREAK inc.',
  defaultSheetName: 'My Pokémon Collection',
  // TCGplayer's printings of a card.
  finishes: [
    { id: 'normal', label: 'Normal' },
    { id: 'unlimited', label: 'Unlimited' },
    { id: 'holo', label: 'Holo' },
    { id: 'unlimited-holo', label: 'Unlimited holo' },
    { id: 'reverse', label: 'Reverse holo' },
    { id: '1st-edition', label: '1st Edition' },
    { id: '1st-edition-holo', label: '1st Edition holo' },
  ],
  languages: [{ code: 'en', name: 'English' }],
  // Cards print "006" or "6"; either finds the other.
  numberKey: (num) => num.replace(/^([a-z]*)0+(?=\d)/i, '$1'),
  // A set code, then a number with a digit: "mew 6", "mew 006/165", "brs tg05", "swshp swsh001".
  parseSetNumber(text) {
    const match = /^([a-z0-9-]{2,12})\s+([a-z]{0,5}\d+[a-z]?)(?:\s*\/\s*[a-z0-9-]+)?$/i.exec(text.trim())
    return match ? { set: match[1]!, num: match[2]! } : null
  },
  companionSet: () => undefined,
  // A year means the release date.
  matchesDate: (printing, word) =>
    /^(19|20)\d\d$/.test(word) ? printing.released.startsWith(word) : null,
  // A version, such as "Cosmos Holo".
  filterText: (printing) => printing.details ?? '',
  deckInfo,
  // Cards group by set, such as "Paldea Evolved", not by card type. One without goes under "Other".
  typeSortLabel: 'Set name',
  typeGroup: (card) => card.setName || 'Other',
  compareTypeGroups: compareNames,
  // A Pokémon goes by its first type. Trainers are apart, and so is Energy, basic or not.
  kindSort: {
    label: 'Energy / Card type',
    group({ printing }) {
      if (!printing) return 'Other'
      const supertype = printing.type.split(' — ')[0]!
      return supertype === 'Pokémon' ? (printing.colors?.[0] ?? supertype) : supertype
    },
    compareGroups: (a, b) => KIND_GROUPS.indexOf(a) - KIND_GROUPS.indexOf(b),
  },
  text: {
    words: CARD_WORDS,
    searchLabel: 'Search cards',
    searchPlaceholder: 'Name, set code, or both. Also mew 6, or 3x pikachu',
    emptyEntry: 'Search for a card to see what Enter will add.',
    printingFilter: 'Filter: set, number, year, holo',
    setFilter: 'Filter: name, number, year, holo',
    deckFilter: 'Filter: name, type, set, holo',
    detailsLabel: 'Version',
    // TCGplayer doesn't rank cards, so this is never shown.
    rankLabel: 'Popularity rank',
    examples: {
      set: 'mew',
      nameInSet: 'charizard mew',
      setNumber: 'mew 6',
      deckFilter: 'pikachu, fire, stage, supporter, mew',
    },
  },
}
