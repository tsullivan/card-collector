/** Small fixtures. Tests never contact Scryfall or Google. */
import type { RawCard, RawSet } from '../lib/data/transform.ts'
import type { IndexFile, Printing, SetInfo } from '../lib/data/types.ts'
import { SCHEMA_VERSION } from '../lib/data/types.ts'
import type { DeckRow, EntryPayload } from '../lib/sheets/transport.ts'

export function rawCard(overrides: Partial<RawCard> = {}): RawCard {
  return {
    id: 'id-1',
    name: 'Lightning Bolt',
    lang: 'en',
    layout: 'normal',
    set: 'm10',
    collector_number: '146',
    released_at: '2009-07-17',
    games: ['paper'],
    digital: false,
    finishes: ['nonfoil', 'foil'],
    prices: { usd: '2.08', usd_foil: '12.50', usd_etched: null },
    scryfall_uri: 'https://scryfall.com/card/m10/146',
    border_color: 'black',
    type_line: 'Instant',
    image_uris: { normal: 'https://img/normal.jpg', large: 'https://img/large.jpg' },
    ...overrides,
  }
}

export const rawSets: RawSet[] = [
  { code: 'm10', name: 'Magic 2010', set_type: 'core' },
  { code: 'tm10', name: 'Magic 2010 Tokens', set_type: 'token', parent_set_code: 'm10' },
]

export function printing(
  set: string,
  num: string,
  name = 'Lightning Bolt',
  overrides: Partial<Printing> = {},
): Printing {
  const id = overrides.id ?? `${set}-${num}`
  return {
    id,
    name,
    kind: 'card',
    set,
    num,
    released: '2009-07-17',
    lang: 'en',
    layout: 'normal',
    type: 'Instant',
    finishes: ['nonfoil', 'foil'],
    prices: { usd: '1.00', usd_foil: '3.00' },
    images: [{ normal: `https://img/${id}-n.jpg`, large: `https://img/${id}-l.jpg` }],
    url: `https://scryfall.com/card/${set}/${num}`,
    border: 'black',
    ...overrides,
  }
}

export function token(
  set: string,
  num: string,
  names: string | string[],
  overrides: Partial<Printing> = {},
): Printing {
  const list = Array.isArray(names) ? names : [names]
  return printing(set, num, list.join(' // '), {
    kind: 'token',
    layout: list.length > 1 ? 'double_faced_token' : 'token',
    type: list.map((name) => `Token Creature — ${name}`).join(' // '),
    finishes: ['nonfoil'],
    faces: list.map((name) => ({
      name,
      typeLine: `Token Creature — ${name}`,
      power: '1',
      toughness: '1',
      colors: ['W'],
      text: '',
    })),
    ...overrides,
  })
}

export const sets: SetInfo[] = [
  { code: 'm10', name: 'Magic 2010', type: 'core' },
  { code: 'tm10', name: 'Magic 2010 Tokens', type: 'token', parent: 'm10' },
  { code: 'msh', name: 'Marvel', type: 'expansion' },
  { code: 'smsh', name: 'Marvel Special Tokens', type: 'token', parent: 'msh' },
  { code: 'fdc', name: 'Foundations Commander', type: 'commander' },
  { code: 'slc', name: 'Secret Lair', type: 'box' },
  { code: 'plst', name: 'The List', type: 'masters' },
  { code: 'tgk1', name: 'Guild Kit Tokens', type: 'token' },
]

export const setMap = new Map(sets.map((s) => [s.code, s]))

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
    scryfallId: 'abc',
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
    scryfallUrl: 'https://scryfall.com/card/m10/146',
    imageUrl: 'https://img/normal.jpg',
    deck: 'Collection',
    sheetId: 'sheet-1',
    sheetName: 'Tim MTG Collection',
    ...overrides,
  }
}

/** A deck tab row; the Key follows the ID, finish, condition and language. */
export function deckRow(overrides: Partial<DeckRow> = {}): DeckRow {
  const scryfallId = overrides.scryfallId ?? 'm10-146'
  const finish = overrides.finish ?? 'nonfoil'
  const condition = overrides.condition ?? 'NM'
  const language = overrides.language ?? 'en'
  return {
    row: 2,
    key: [scryfallId, finish, condition, language].join('|'),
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
    scryfallId,
    scryfallUrl: 'https://scryfall.com/card/m10/146',
    imageUrl: 'https://img/m10-146-n.jpg',
    firstAdded: null,
    lastUpdated: null,
    ...overrides,
  }
}
