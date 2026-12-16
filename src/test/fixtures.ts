/** Small fixtures. Tests never contact Scryfall or Google. */
import { sets } from '../games/mtg/fixtures.ts'
import type { IndexFile, Printing } from '../lib/data/types.ts'
import { SCHEMA_VERSION } from '../lib/data/types.ts'
import type { DeckRow, EntryPayload } from '../lib/sheets/transport.ts'

export { printing, rawCard, rawSets, setMap, sets, token } from '../games/mtg/fixtures.ts'

export function indexFile(printings: Printing[]): IndexFile {
  return {
    schemaVersion: SCHEMA_VERSION,
    builtAt: '2026-11-28T00:00:00Z',
    sourceUpdatedAt: '2026-11-28T00:00:00Z',
    sets,
    printings,
  }
}

export function payload(overrides: Partial<EntryPayload> = {}): EntryPayload {
  return {
    cardId: 'abc',
    name: 'Lightning Bolt',
    kind: 'Card',
    details: '',
    set: 'm10',
    setName: 'Magic 2010',
    collectorNumber: '146',
    finish: 'nonfoil',
    condition: 'NM',
    language: 'en',
    quantity: 1,
    priceUsd: '2.08',
    cardUrl: 'https://scryfall.com/card/m10/146',
    imageUrl: 'https://img/normal.jpg',
    deck: 'Collection',
    sheetId: 'sheet-1',
    sheetName: 'Tim MTG Collection',
    ...overrides,
  }
}

/** A deck tab row; the Key follows the ID, finish, condition and language. */
export function deckRow(overrides: Partial<DeckRow> = {}): DeckRow {
  const cardId = overrides.cardId ?? 'm10-146'
  const finish = overrides.finish ?? 'nonfoil'
  const condition = overrides.condition ?? 'NM'
  const language = overrides.language ?? 'en'
  return {
    row: 2,
    key: [cardId, finish, condition, language].join('|'),
    name: 'Lightning Bolt',
    kind: 'Card',
    details: '',
    set: 'm10',
    setName: 'Magic 2010',
    collectorNumber: '146',
    finish,
    condition,
    language,
    quantity: 1,
    priceUsd: '1.00',
    cardId,
    cardUrl: 'https://scryfall.com/card/m10/146',
    imageUrl: 'https://img/m10-146-n.jpg',
    firstAdded: null,
    firstAddedZone: '',
    lastUpdated: null,
    ...overrides,
  }
}
