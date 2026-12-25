/**
 * A die from `dice.json`, as a printing. Every die has one version, so its name is its own: a die
 * made in several elements has the element in its name, as in "Dragonfoal (Air)".
 *
 * Must only use TypeScript syntax that Node can strip.
 */
import type { Printing, SetInfo } from '../../lib/data/types.ts'
import { ELEMENTS } from './elements.ts'

/** A line of `dice.json`, which `scripts/dice/export.py` writes. */
export interface RawDie {
  /** In people's sheets, so it never changes. */
  id: string
  name: string
  kind: string
  group: string
  /** Such as "Cavalry", "Drake", "Minor Terrain" or "Artifact". */
  class: string
  size?: string
  health?: number
  /** What it counts for in a force. Dragons, Dragonkin and terrains don't. */
  points?: number
  elements?: string[]
  facts?: [string, string][]
  /** An icon in `public/dice-art`. */
  art: string
  /** Each face's words and icon, which is empty where there isn't one. */
  faces: [string, string][]
}

export interface RawGroup {
  code: string
  name: string
  elements?: string[]
  parent?: string
}

export interface RawCatalogue {
  /** YYYY-MM-DD, when its contents last changed. */
  updated: string
  groups: RawGroup[]
  dice: RawDie[]
}

const picture = (icon: string): string => (icon ? `/dice-art/${icon}.svg` : '')

/** "Air and Water". */
const elementText = (elements: string[]): string => elements.map((e) => ELEMENTS[e]!.label).join(' and ')

export const readGroups = (groups: RawGroup[]): SetInfo[] =>
  groups.map(({ code, name, parent }) => ({ code, name, type: 'group', ...(parent ? { parent } : {}) }))

export function transform(die: RawDie): Printing {
  const elements = die.elements ?? []
  const facts: [string, string][] = [['Class', die.class]]
  if (die.size) facts.push(['Size', die.size])
  if (die.health) facts.push(['Health', String(die.health)])
  if (die.points) facts.push(['Points', String(die.points)])
  if (elements.length) facts.push([elements.length > 1 ? 'Elements' : 'Element', elementText(elements)])
  facts.push(...(die.facts ?? []))

  const type = [die.size, die.class].filter(Boolean).join(' ')
  const image = picture(die.art)
  return {
    id: die.id,
    name: die.name,
    kind: die.kind,
    set: die.group,
    num: '',
    released: '',
    lang: 'en',
    type,
    ...(elements.length ? { colors: elements } : {}),
    finishes: ['normal'],
    prices: {},
    images: [{ normal: image, large: image }],
    url: '',
    // The sheet says what the die is without the app.
    details: [type, elementText(elements)].filter(Boolean).join(', '),
    facts,
    sides: die.faces.map(([words, icon]) => [words, picture(icon)]),
  }
}

/** One of a die's facts, such as its "Class", or an empty string. */
export const factOf = (printing: Printing, label: string): string =>
  printing.facts?.find(([name]) => name === label)?.[1] ?? ''

/** The order the catalogue lists a species in (see `scripts/dice/export.py`), then the classes of everything else. */
export const CLASS_ORDER = [
  'Heavy Melee', 'Light Melee', 'Melee', 'Cavalry', 'Heavy Missile', 'Light Missile', 'Missile', 'Heavy Magic',
  'Light Magic', 'Magic', 'Shield Bearer', 'Monster', 'Champion', 'Drake', 'Wyrm', 'Major Terrain', 'Minor Terrain',
  'Equipment', 'Artifact', 'Medallion', 'Relic',
]
/** Dice without a size are all of a class that has none. */
export const SIZE_ORDER = ['', 'Small', 'Medium', 'Large', 'Champion']

/** By class, then size. */
export const compareClassAndSize = (a: Printing, b: Printing): number =>
  CLASS_ORDER.indexOf(factOf(a, 'Class')) - CLASS_ORDER.indexOf(factOf(b, 'Class')) ||
  SIZE_ORDER.indexOf(factOf(a, 'Size')) - SIZE_ORDER.indexOf(factOf(b, 'Size'))

/** The heading a die goes under within its species or land. None for dragons, whose groups are already one class each. */
export const classHeading = (printing: Printing): string => (printing.kind === 'dragon' ? '' : factOf(printing, 'Class'))

/** What the filters find a die by, besides its name and group: "2 health", "cavalry", "air". */
export function filterText(printing: Printing): string {
  const facts = (printing.facts ?? []).map(([label, value]) => (/^\d+$/.test(value) ? `${value} ${label}` : value))
  return [printing.kind, ...facts].join(' ')
}
