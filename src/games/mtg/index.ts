/** Magic: The Gathering. */
import type { Game } from '../game.ts'
import { deckInfo } from './deckInfo.ts'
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
  finishes: [
    { id: 'nonfoil', label: 'Nonfoil' },
    { id: 'foil', label: 'Foil' },
    { id: 'etched', label: 'Etched' },
  ],
  languages: [
    { code: 'en', name: 'English' },
    { code: 'es', name: 'Spanish' },
    { code: 'fr', name: 'French' },
    { code: 'de', name: 'German' },
    { code: 'it', name: 'Italian' },
    { code: 'pt', name: 'Portuguese' },
    { code: 'ja', name: 'Japanese' },
    { code: 'ko', name: 'Korean' },
    { code: 'ru', name: 'Russian' },
    { code: 'zhs', name: 'Simplified Chinese' },
    { code: 'zht', name: 'Traditional Chinese' },
    { code: 'ph', name: 'Phyrexian' },
  ],
  numberKey: (num) => num,
  // Set codes are 2–6 letters or digits, and collector numbers have a digit somewhere.
  parseSetNumber(text) {
    const match = /^([a-z0-9]{2,6})\s+(\S*\d\S*)$/i.exec(text.trim())
    return match ? { set: match[1]!, num: match[2]! } : null
  },
  // `tm10` for `m10`, but only when `tm10` really is a token set under `m10`.
  companionSet(code, sets) {
    const info = sets.get(`t${code}`)
    return info?.type === 'token' && info.parent === code ? info.code : undefined
  },
  // The labels under a tile, such as "Showcase" or "Extended art".
  filterText: (printing) => printing.badges?.join(' ') ?? '',
  deckInfo,
  typeGroups: ['Creature', 'Planeswalker', 'Battle', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Land', 'Token', 'Other'],
  typeGroup(card) {
    if (card.kind.toLowerCase() === 'token' || card.printing?.kind === 'token') return 'Token'
    // The front face's type line, before its subtypes.
    const types = (card.printing?.type ?? '').split(' // ')[0]!.split('—')[0]!.split(/\s+/)
    return this.typeGroups!.find((group) => types.includes(group)) ?? 'Other'
  },
  text: {
    searchLabel: 'Search cards and tokens',
    searchPlaceholder: 'Name, set code, or both. Also m10 146, or 3x bolt',
    emptyEntry: 'Search for a card or token to see what Enter will add.',
    printingFilter: 'Filter: set, number, 1/1, red, showcase',
    setFilter: 'Filter: name, number, 1/1, showcase',
    deckFilter: 'Filter: name, type, set, foil',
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
