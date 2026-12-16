/**
 * Eligibility and reading of Scryfall records. Everything special about a Magic printing is
 * worked out here, into the fields every game has.
 */
import type { CardFace, ImagePair, Kind, Printing, SetInfo } from '../../lib/data/types.ts'

interface RawImageUris {
  normal?: string
  large?: string
}

export interface RawFace {
  name?: string
  /** An alternate name printed on some printings, e.g. Snap as "Kushala Daora's Fury". */
  flavor_name?: string
  type_line?: string
  oracle_text?: string
  power?: string
  toughness?: string
  colors?: string[]
  image_uris?: RawImageUris
}

export interface RawCard extends RawFace {
  id?: string
  lang?: string
  layout?: string
  set?: string
  collector_number?: string
  released_at?: string
  games?: string[]
  digital?: boolean
  finishes?: string[]
  prices?: Record<string, string | null | undefined>
  scryfall_uri?: string
  edhrec_rank?: number
  border_color?: string
  frame_effects?: string[]
  full_art?: boolean
  promo?: boolean
  card_faces?: RawFace[]
}

const EXCLUDED_LAYOUTS = new Set(['emblem', 'art_series'])
const TOKEN_LAYOUTS = new Set(['token', 'double_faced_token'])
const REQUIRED = [
  'id', 'name', 'lang', 'layout', 'set', 'collector_number', 'released_at',
  'games', 'finishes', 'scryfall_uri',
] as const

const REGULAR_SET_TYPES = new Set(['core', 'expansion', 'masters', 'draft_innovation', 'commander'])
const SPECIAL_EFFECTS = ['showcase', 'extendedart', 'inverted', 'etched']
const PRICE_KEYS = { nonfoil: 'usd', foil: 'usd_foil', etched: 'usd_etched' } as const

const COLOR_NAMES: Record<string, string> = {
  W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green',
}

export function colorNames(colors: string[]): string {
  return colors.length ? colors.map((c) => COLOR_NAMES[c] ?? c).join('/') : 'Colorless'
}

/** `double_faced_token` → `Double faced token`. */
function words(code: string): string {
  const spaced = code.replace(/_/g, ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export function flavorNameOf(raw: RawCard): string {
  if (raw.flavor_name) return raw.flavor_name
  return (raw.card_faces ?? []).map((f) => f.flavor_name ?? '').filter(Boolean).join(' // ')
}

export function typeLineOf(raw: RawCard): string {
  if (raw.type_line) return raw.type_line
  return (raw.card_faces ?? []).map((f) => f.type_line ?? '').filter(Boolean).join(' // ')
}

/** Returns the record's kind, or null if it doesn't belong in the index. */
export function classify(raw: RawCard, today: string): Kind | null {
  if (!raw.games?.includes('paper') || raw.digital !== false) return null
  if (!raw.released_at || raw.released_at > today) return null
  if (EXCLUDED_LAYOUTS.has(raw.layout ?? '')) return null
  if (TOKEN_LAYOUTS.has(raw.layout ?? '') || /\bToken\b/.test(typeLineOf(raw))) return 'token'
  return 'card'
}

function imagePair(uris: RawImageUris | undefined): ImagePair | null {
  const normal = uris?.normal ?? uris?.large
  const large = uris?.large ?? uris?.normal
  return normal && large ? { normal, large } : null
}

export function imagesOf(raw: RawCard): ImagePair[] {
  const whole = imagePair(raw.image_uris)
  if (whole) return [whole]
  return (raw.card_faces ?? [])
    .map((f) => imagePair(f.image_uris))
    .filter((p): p is ImagePair => p !== null)
}

function tokenFaces(raw: RawCard): CardFace[] {
  const faces: RawFace[] = raw.card_faces?.length ? raw.card_faces : [raw]
  const single = faces.length === 1
  return faces.map((face) => {
    const power = face.power ?? (single ? raw.power : undefined)
    const toughness = face.toughness ?? (single ? raw.toughness : undefined)
    return {
      name: face.name ?? raw.name ?? '',
      typeLine: face.type_line ?? (single ? typeLineOf(raw) : ''),
      stats: power !== undefined && toughness !== undefined ? `${power}/${toughness}` : '',
      colors: colorNames(face.colors ?? raw.colors ?? []),
      text: face.oracle_text ?? (single ? (raw.oracle_text ?? '') : ''),
    }
  })
}

function pricesOf(raw: RawCard): Printing['prices'] {
  const out: Printing['prices'] = {}
  for (const [finish, key] of Object.entries(PRICE_KEYS)) {
    const value = raw.prices?.[key]
    if (value) out[finish as keyof typeof PRICE_KEYS] = value
  }
  return out
}

/** How a printing looks, as Scryfall records it. */
export interface Looks {
  layout: string
  border: string
  effects?: string[]
  fullArt?: boolean
  promo?: boolean
}

/** What a printing's looks amount to: its badges, its details rows and whether it's ordinary. */
export function describeLooks(
  printing: Pick<Printing, 'set' | 'kind' | 'finishes'>,
  looks: Looks,
  sets: ReadonlyMap<string, SetInfo>,
): Pick<Printing, 'badges' | 'regular' | 'facts'> {
  const { finishes } = printing
  const { border, effects } = looks
  const badges: string[] = []
  if (finishes.length === 1 && finishes[0] === 'foil') badges.push('Foil only')
  if (finishes.includes('etched') || effects?.includes('etched')) badges.push('Etched')
  if (border === 'borderless') badges.push('Borderless')
  if (effects?.includes('showcase')) badges.push('Showcase')
  if (effects?.includes('extendedart')) badges.push('Extended art')
  if (looks.fullArt) badges.push('Full art')
  if (looks.promo) badges.push('Promo')

  // A token goes by its parent set's type.
  const code = printing.kind === 'token' ? (sets.get(printing.set)?.parent ?? printing.set) : printing.set
  const regular =
    REGULAR_SET_TYPES.has(sets.get(code)?.type ?? '') &&
    printing.set !== 'plst' &&
    (border === 'black' || border === 'white') &&
    !looks.promo &&
    !looks.fullArt &&
    !effects?.some((e) => SPECIAL_EFFECTS.includes(e))

  const facts: [string, string][] = [['Layout', words(looks.layout)]]
  if (border) facts.push(['Border', words(border)])
  if (effects?.length) facts.push(['Frame effects', effects.map(words).join(', ')])

  return { ...(badges.length ? { badges } : {}), ...(regular ? { regular } : {}), facts }
}

/** Throws if a required field is missing. Returns null for ineligible records. */
export function transform(raw: RawCard, today: string, sets: ReadonlyMap<string, SetInfo>): Printing | null {
  for (const field of REQUIRED) {
    // Reversible cards and the like still carry all of these at the top level.
    if (raw[field] === undefined || raw[field] === null) {
      throw new Error(`Record ${raw.id ?? '(no id)'} is missing "${field}"`)
    }
  }
  const kind = classify(raw, today)
  if (!kind) return null

  const out: Printing = {
    id: raw.id!,
    name: raw.name!,
    kind,
    set: raw.set!,
    num: raw.collector_number!,
    released: raw.released_at!,
    lang: raw.lang!,
    type: typeLineOf(raw),
    finishes: raw.finishes!.filter(
      (f): f is Printing['finishes'][number] => f in PRICE_KEYS,
    ),
    prices: pricesOf(raw),
    images: imagesOf(raw),
    url: raw.scryfall_uri!,
  }
  const flavor = flavorNameOf(raw)
  if (flavor) out.flavorName = flavor
  // Double-faced cards only list colors on their faces.
  const colors = raw.colors ?? raw.card_faces?.[0]?.colors
  if (colors?.length) out.colors = colors
  // EDHREC ranks cards; a token's rank would put it among them.
  if (kind === 'card' && raw.edhrec_rank !== undefined) out.rank = raw.edhrec_rank
  if (kind === 'token') out.faces = tokenFaces(raw)
  const looks = {
    layout: raw.layout!,
    border: raw.border_color ?? '',
    effects: raw.frame_effects,
    fullArt: raw.full_art,
    promo: raw.promo,
  }
  return Object.assign(out, describeLooks(out, looks, sets))
}

export interface RawSet {
  code?: string
  name?: string
  set_type?: string
  parent_set_code?: string
  icon_svg_uri?: string
}

export function transformSet(raw: RawSet): SetInfo {
  if (!raw.code || !raw.name || !raw.set_type) {
    throw new Error(`Set ${raw.code ?? '(no code)'} is missing required fields`)
  }
  const out: SetInfo = { code: raw.code, name: raw.name, type: raw.set_type }
  if (raw.parent_set_code) out.parent = raw.parent_set_code
  if (raw.icon_svg_uri) out.icon = raw.icon_svg_uri
  return out
}
