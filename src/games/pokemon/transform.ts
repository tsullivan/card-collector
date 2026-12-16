/**
 * Reading of TCGplayer's Pokémon records, as TCGCSV republishes them: a set is a "group", a card
 * is a "product", and each finish of a card has its own "price" row. Everything special about a
 * Pokémon printing is worked out here.
 */
import type { Finish, ImagePair, Printing, SetInfo } from '../../lib/data/types.ts'

export interface RawGroup {
  groupId: number
  name: string
  abbreviation?: string | null
  publishedOn?: string
}

export interface RawProduct {
  productId: number
  name: string
  url: string
  imageUrl?: string
  imageCount?: number
  extendedData?: { name: string; value: string }[]
}

export interface RawPrice {
  productId: number
  subTypeName: string
  marketPrice?: number | null
  midPrice?: number | null
}

/** One line of the card file: a set and what TCGplayer sells in it. */
export interface RawGroupFile {
  group: RawGroup
  products: RawProduct[]
  prices: RawPrice[]
}

/** Codes for groups whose abbreviation is blank or shared with another, by group ID. */
const CODES: Record<number, string> = {
  // All abbreviated "PR".
  1418: 'wotc', 1455: 'bop', 1423: 'np', 1421: 'dpp', 1541: 'dptk', 609: 'dptkblue', 610: 'dptkgold',
  1453: 'hsp', 1540: 'hstk', 1407: 'bwp', 1451: 'xyp', 1532: 'xytksn', 1533: 'xytkbw', 1536: 'xytkll',
  1796: 'xytkps', 1528: 'jumbo', 1539: 'lcc', 1840: 'deck', 1938: 'aap', 1543: 'extk1', 1542: 'extk2',
  // All abbreviated "POP".
  1422: 'pop1', 1447: 'pop2', 1442: 'pop3', 1452: 'pop4', 1439: 'pop5', 1432: 'pop6', 1414: 'pop7',
  1450: 'pop8', 1446: 'pop9',
  // Shared with a set that keeps the abbreviation.
  1853: 'exbst', 2175: 'bkpromo', 1538: 'bwtk', 1428: 'trr', 23323: 'clc', 24837: '30cc',
  // Blank, or nothing like what's printed on the cards.
  22880: 'pps', 23330: 'mfb', 24584: 'fp26', 2545: 'swshp',
}

/** Groups that are part of another set and share its code, without saying so with a ":". */
const PARTS = new Set([1729, 1465])

/** TCGplayer gives these old sets the day's date. Approximate, as it only puts them in order. */
const DATES: Record<number, string> = {
  1422: '2004-09-01', 1447: '2005-08-01', 1442: '2006-04-01', 1452: '2006-08-01', 1439: '2007-03-01',
  1432: '2007-09-01', 1414: '2008-03-01', 1450: '2008-09-01', 1446: '2009-03-01',
  1543: '2004-06-01', 1542: '2006-03-01',
  // Odds and ends from many years, which go last.
  2289: '', 2776: '', 2374: '',
}

/** Sets of reprints, stamped and event cards: never the ordinary version of a card. */
const SPECIAL_SET =
  /McDonald|Trick or Trade|Battle Academy|Prize Pack|Promo|Exclusive|Jumbo|Championship|Miscellaneous|Calendar|First Partner|Sample|Player Placement/i
const BATTLE_ACADEMY = /Battle Academy/

export const isSpecialSet = (group: RawGroup) => SPECIAL_SET.test(group.name)

const isPart = (group: RawGroup) => PARTS.has(group.groupId) || !!group.abbreviation?.includes(':')

/** Each group's set code. The oldest group keeps a shared abbreviation, so codes don't move. */
export function setCodes(groups: RawGroup[]): Map<number, string> {
  const codes = new Map<number, string>()
  const taken = new Set<string>()
  for (const group of [...groups].sort((a, b) => a.groupId - b.groupId)) {
    const short = (group.abbreviation ?? '').split(':')[0]!.toLowerCase().replace(/[^a-z0-9-]/g, '')
    let code = CODES[group.groupId] ?? (short || `g${group.groupId}`)
    if (!isPart(group)) {
      if (taken.has(code)) code = `${code}-${group.groupId}`
      taken.add(code)
    }
    codes.set(group.groupId, code)
  }
  return codes
}

/** "SV01: Scarlet & Violet Base Set" → "Scarlet & Violet Base Set". */
export function setName(name: string): string {
  return name.replace(/^(?:(?:SVE?|SWSH|MEE?)\d*:|(?:XY|SM) -)\s*/, '')
}

export function readSets(groups: RawGroup[]): SetInfo[] {
  const codes = setCodes(groups)
  const sets = new Map<string, SetInfo>()
  // Parts last, so that a set takes its name from the whole.
  for (const group of [...groups].sort((a, b) => Number(isPart(a)) - Number(isPart(b)))) {
    const code = codes.get(group.groupId)!
    if (!sets.has(code)) {
      sets.set(code, { code, name: setName(group.name), type: isSpecialSet(group) ? 'promo' : 'expansion' })
    }
  }
  return [...sets.values()]
}

/** YYYY-MM-DD, or "" when it isn't known. */
export function releaseDate(group: RawGroup): string {
  return DATES[group.groupId] ?? group.publishedOn?.slice(0, 10) ?? ''
}

/** Words TCGplayer writes more than one way. "ex" and "EX" are different cards, so both stay. */
const SPELLINGS: [RegExp, string][] = [
  [/\bLv\.X\b/g, 'LV.X'],
  [/\bV-Union\b/g, 'V-UNION'],
  [/\bHo-oh\b/g, 'Ho-Oh'],
  [/\bEx$/, 'ex'],
  [/\bLegend$/, 'LEGEND'],
]

/**
 * The card's own name, and what TCGplayer adds to tell versions apart:
 * "Pikachu - 025/165 (Master Ball Pattern)" → "Pikachu", with "Master Ball Pattern".
 */
export function parseName(full: string, number: string, set = ''): { name: string; marks: string[] } {
  const marks: string[] = []
  const mark = (text: string) => {
    marks.push(text.trim())
    return ''
  }
  let name = full
    .replace(/\(([^()]*)\)|\[([^\]]*)\]/g, (_, round: string | undefined, square: string | undefined) => mark(round ?? square ?? ''))
    // A bracket that's never closed.
    .replace(/[([](.*)$/, (_, rest: string) => mark(rest.replace(/[\])]/g, '')))
    .trim()
    // The year on a World Championship deck's cards.
    .replace(/\s+-\s+(19|20)\d\d$/, '')
    // A dash left over from "Muscle Band - 121/146 - (Pokemon League)".
    .replace(/[\s-]+$/, '')
    .replace(/\s+-\s+Jumbo Card$/, () => mark('Jumbo'))
    // The season on a Victory Medal.
    .replace(/\s+-\s+((?:19|20)\d\d-(?:19|20)\d\d)$/, (_, season: string) => mark(season))
    // "Jet Energy - 2023 a".
    .replace(/\s+-\s+((?:19|20)\d\d\s[a-z])$/, (_, year: string) => mark(year))
  // " - 007/165", " - SWSH001", and an oversized card's " - 99/102 & 100/102".
  name = name.replace(/\s+-\s*[A-Za-z]{0,5}\s?\d+[a-z]?([/-][A-Za-z0-9-]+)?(\s*[&+]\s*\d+\/\d+)?$/, '')
  // The card's own number, when it isn't digits.
  for (const own of [number, number.split('/')[0]!]) {
    if (own && name.endsWith(` - ${own}`)) name = name.slice(0, -(own.length + 3))
  }
  // Battle Academy names end with the deck and the card's place in it.
  if (BATTLE_ACADEMY.test(set)) name = name.replace(/\s+-\s+[A-Za-z' ]+?(\s+\d+|\s+Deck)$/, '')
  name = name
    .replace(/\s+\d+[a-z]?\/\d+$/, '')
    .replace(/[\s-]+$/, '')
    .replace(/\s{2,}/g, ' ')
    // One name for a basic Energy, however it's listed.
    .replace(/^Basic (?=\w+ Energy$)/, '')
  for (const [from, to] of SPELLINGS) name = name.replace(from, to)
  // A bare number only repeats the collector number. Without one, it's all that tells cards apart.
  const kept = marks
    .filter((m) => m && !(number && /^#?\d+(\/\d+)?$/.test(m)))
    .map((m) => (/^\d+$/.test(m) ? `#${m}` : m))
  return { name, marks: [...new Set(kept)] }
}

export const ENERGY_TYPES = [
  'Grass', 'Fire', 'Water', 'Lightning', 'Psychic', 'Fighting', 'Darkness', 'Metal', 'Fairy', 'Dragon', 'Colorless',
]
const TYPE_ALIASES: Record<string, string> = { Dark: 'Darkness', Normal: 'Colorless' }
const STAGES: Record<string, string> = {
  basic: 'Basic', 'stage 1': 'Stage 1', '1': 'Stage 1', 'stage 2': 'Stage 2', '2': 'Stage 2',
  vmax: 'VMAX', vstar: 'VSTAR', mega: 'Mega', 'mega evolution': 'Mega', primal: 'Primal',
  'level up': 'Level Up', 'level-up': 'Level Up', break: 'BREAK', 'break evolution': 'BREAK',
  legend: 'Legend', 'v-union': 'V-UNION', restored: 'Restored', gigantamax: 'Gigantamax',
}
const TRAINERS: Record<string, string> = {
  supporter: 'Supporter', item: 'Item', stadium: 'Stadium', tool: 'Pokémon Tool',
  'technical machine': 'Technical Machine', 'secret machine': 'Item',
}
const TRAINER = /Supporter|Stadium|Tool|Item|Technical Machine|Secret Machine/i
const BASIC_ENERGY = /^(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) Energy$/

export interface CardType {
  supertype: 'Pokémon' | 'Trainer' | 'Energy'
  /** A Pokémon's stage, a Trainer's kind, or whether Energy is basic. May be unknown. */
  subtype: string
  /** A Pokémon's types, or a basic Energy's. */
  types: string[]
}

export function cardType(name: string, data: Record<string, string>): CardType {
  // TCGplayer's "Card Type" is a Pokémon's type, or a Trainer's or Energy's kind.
  const listed = data['Card Type'] ?? ''
  const words = listed.split(/[\s/,]+/).filter((w) => w && w !== 'None').map((w) => TYPE_ALIASES[w] ?? w)
  const types = words.every((w) => ENERGY_TYPES.includes(w)) ? [...new Set(words)] : []
  if (/Energy/i.test(listed) || (!data.HP && name.endsWith(' Energy'))) {
    const basic = BASIC_ENERGY.exec(name)
    if (basic || /^Basic/i.test(listed)) return { supertype: 'Energy', subtype: 'Basic', types: basic ? [basic[1]!] : [] }
    return { supertype: 'Energy', subtype: 'Special', types: [] }
  }
  const stage = data.Stage ?? ''
  const trainer = TRAINER.exec(listed) ?? (types.length ? null : TRAINER.exec(stage))
  if (trainer || /Trainer/i.test(listed) || (!types.length && !data.HP)) {
    return { supertype: 'Trainer', subtype: TRAINERS[trainer?.[0].toLowerCase() ?? ''] ?? '', types: [] }
  }
  return { supertype: 'Pokémon', subtype: STAGES[stage.toLowerCase()] ?? '', types }
}

const FINISHES: Record<string, Finish> = {
  Normal: 'normal',
  Unlimited: 'unlimited',
  Holofoil: 'holo',
  'Unlimited Holofoil': 'unlimited-holo',
  'Reverse Holofoil': 'reverse',
  '1st Edition': '1st-edition',
  '1st Edition Holofoil': '1st-edition-holo',
}
/** Offered when TCGplayer lists no price, so doesn't say which finishes there are. */
const UNLISTED_FINISHES = ['normal', 'holo', 'reverse']

/** Rarities that go without saying. */
const EVERYDAY = new Set(['', 'None', 'Unconfirmed', 'Common', 'Uncommon', 'Rare', 'Holo Rare', 'Double Rare'])
/** Rarities that are usually a card's only version, so it can still be the ordinary one. */
const ORDINARY = new Set([...EVERYDAY, 'ACE SPEC Rare', 'Rare Ace', 'Radiant Rare', 'Amazing Rare', 'Prism Rare', 'Rare BREAK'])

/** For a card with no collector number, such as some basic Energy. */
export const NO_NUMBER = '—'

function images(product: RawProduct): ImagePair[] {
  const { imageUrl, imageCount } = product
  if (!imageUrl || imageCount === 0) return []
  return [{ normal: imageUrl.replace('_200w.', '_400w.'), large: imageUrl.replace('_200w.', '_in_1000x1000.') }]
}

export interface SetContext {
  code: string
  group: RawGroup
}

/** The printing for a product, or null for one that isn't a card. */
export function transform(product: RawProduct, prices: RawPrice[], { code, group }: SetContext): Printing | null {
  const data: Record<string, string> = Object.fromEntries((product.extendedData ?? []).map((d) => [d.name, d.value]))
  // Sealed products have neither of these, and code cards aren't game cards.
  if ((data.Number === undefined && data['Card Type'] === undefined) || data.Rarity === 'Code Card') return null
  if (!product.productId || !product.name || !product.url) {
    throw new Error(`Product ${product.productId ?? '(no id)'} is missing a name or address`)
  }

  const printed = data.Number?.trim() ?? ''
  const num = printed === 'N/A' ? '' : printed.split('/')[0]!.trim()
  const { name, marks } = parseName(product.name, printed, group.name)
  const type = cardType(name, data)
  const rarity = data.Rarity ?? ''

  const byFinish: Printing['prices'] = {}
  const finishes: Finish[] = []
  for (const row of prices) {
    const finish = FINISHES[row.subTypeName]
    if (!finish) continue
    finishes.push(finish)
    const price = row.marketPrice ?? row.midPrice
    if (price) byFinish[finish] = price.toFixed(2)
  }

  const badges = [...new Set([...marks, ...(EVERYDAY.has(rarity) ? [] : [rarity])])]
  const facts: [string, string][] = []
  if (rarity && rarity !== 'None') facts.push(['Rarity', rarity])
  if (type.supertype === 'Pokémon' && type.subtype) facts.push(['Stage', type.subtype])
  if (data.HP) facts.push(['HP', data.HP])
  if (type.types.length) facts.push(['Type', type.types.join(' / ')])
  if (printed) facts.push(['Printed number', printed])

  const out: Printing = {
    id: String(product.productId),
    name,
    kind: 'card',
    set: code,
    num: num || NO_NUMBER,
    released: releaseDate(group),
    lang: 'en',
    type: [type.supertype, type.subtype, type.types.join(' / ')].filter(Boolean).join(' — '),
    finishes: finishes.length ? finishes : UNLISTED_FINISHES,
    prices: byFinish,
    images: images(product),
    url: product.url,
    facts,
  }
  if (type.types.length) out.colors = type.types
  if (badges.length) {
    out.badges = badges
    // Versions can share a name, set and number, so the sheet's row says which this is.
    out.details = badges.join(', ')
  }
  if (!marks.length && ORDINARY.has(rarity) && !isSpecialSet(group)) out.regular = true
  return out
}

/** The printings in the sets that were out by `today` (YYYY-MM-DD). */
export function readGroups(files: RawGroupFile[], today: string): Printing[] {
  const codes = setCodes(files.map((f) => f.group))
  const printings: Printing[] = []
  for (const { group, products, prices } of files) {
    if (releaseDate(group) > today) continue
    const byProduct = new Map<number, RawPrice[]>()
    for (const price of prices) {
      const rows = byProduct.get(price.productId)
      if (rows) rows.push(price)
      else byProduct.set(price.productId, [price])
    }
    const context = { code: codes.get(group.groupId)!, group }
    for (const product of products) {
      const printing = transform(product, byProduct.get(product.productId) ?? [], context)
      if (printing) printings.push(printing)
    }
  }
  return printings
}
