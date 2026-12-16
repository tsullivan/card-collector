/** Small Magic fixtures. Tests never contact Scryfall. */
import type { Printing, SetInfo } from '../../lib/data/types.ts'
import { describeLooks } from './transform.ts'
import type { Looks, RawCard, RawSet } from './transform.ts'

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

/** How a sample printing looks; its badges and the like follow from these. */
export type PrintingOverrides = Partial<Printing> & Partial<Looks>

export function printing(
  set: string,
  num: string,
  name = 'Lightning Bolt',
  overrides: PrintingOverrides = {},
): Printing {
  const id = overrides.id ?? `${set}-${num}`
  const { layout = 'normal', border = 'black', effects, fullArt, promo, ...fields } = overrides
  const out: Printing = {
    id,
    name,
    kind: 'card',
    set,
    num,
    released: '2009-07-17',
    lang: 'en',
    type: 'Instant',
    finishes: ['nonfoil', 'foil'],
    prices: { nonfoil: '1.00', foil: '3.00' },
    images: [{ normal: `https://img/${id}-n.jpg`, large: `https://img/${id}-l.jpg` }],
    url: `https://scryfall.com/card/${set}/${num}`,
    ...fields,
  }
  return { ...out, ...describeLooks(out, { layout, border, effects, fullArt, promo }, setMap) }
}

export function token(
  set: string,
  num: string,
  names: string | string[],
  overrides: PrintingOverrides = {},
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
      stats: '1/1',
      colors: 'White',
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
