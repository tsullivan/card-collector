/** Eligibility and compaction of Scryfall records. Used by the build script. */
import type { Finish, ImagePair, Kind, Prices, Printing, SetInfo, TokenFace } from './types.ts'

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

/** Today's date in the local time zone, as YYYY-MM-DD. */
export function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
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

function tokenFaces(raw: RawCard): TokenFace[] {
  const faces: RawFace[] = raw.card_faces?.length ? raw.card_faces : [raw]
  const single = faces.length === 1
  return faces.map((face) => {
    const out: TokenFace = {
      name: face.name ?? raw.name ?? '',
      typeLine: face.type_line ?? (single ? typeLineOf(raw) : ''),
      colors: face.colors ?? raw.colors ?? [],
      text: face.oracle_text ?? (single ? (raw.oracle_text ?? '') : ''),
    }
    const power = face.power ?? (single ? raw.power : undefined)
    const toughness = face.toughness ?? (single ? raw.toughness : undefined)
    if (power !== undefined) out.power = power
    if (toughness !== undefined) out.toughness = toughness
    return out
  })
}

function compactPrices(raw: RawCard): Prices {
  const out: Prices = {}
  for (const key of ['usd', 'usd_foil', 'usd_etched'] as const) {
    const value = raw.prices?.[key]
    if (value) out[key] = value
  }
  return out
}

/** Throws if a required field is missing. Returns null for ineligible records. */
export function transform(raw: RawCard, today: string): Printing | null {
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
    layout: raw.layout!,
    type: typeLineOf(raw),
    finishes: raw.finishes!.filter(
      (f): f is Finish => f === 'nonfoil' || f === 'foil' || f === 'etched',
    ),
    prices: compactPrices(raw),
    images: imagesOf(raw),
    url: raw.scryfall_uri!,
    border: raw.border_color ?? '',
  }
  const flavor = flavorNameOf(raw)
  if (flavor) out.flavorName = flavor
  // Double-faced cards only list colors on their faces.
  const colors = raw.colors ?? raw.card_faces?.[0]?.colors
  if (colors?.length) out.colors = colors
  if (raw.edhrec_rank !== undefined) out.rank = raw.edhrec_rank
  if (raw.frame_effects?.length) out.effects = raw.frame_effects
  if (raw.full_art) out.fullArt = true
  if (raw.promo) out.promo = true
  if (kind === 'token') out.faces = tokenFaces(raw)
  return out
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
