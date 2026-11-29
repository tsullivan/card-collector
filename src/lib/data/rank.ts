/** Name matching and ranking for cards and tokens. */
import type { Kind, Printing } from './types.ts'

export interface NameEntry {
  /** Unique across cards and tokens. */
  key: string
  name: string
  kind: Kind
  /** Best EDHREC rank among the printings (cards only). */
  rank?: number
  /** In file order; sort with comparePrintings before showing. */
  printings: Printing[]
  /** Normalized full name. */
  norm: string
  /** Normalized face names, when there's more than one face. */
  faceNorms: string[]
}

export const SUGGESTION_LIMIT = 10
export const RESERVED_TOKEN_PLACES = 3

/** Lower case, without accents or punctuation. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/æ/g, 'ae')
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

const faceNames = (name: string) => name.split(' // ')

/**
 * Groups cards by full name (collapsing `A // A` into `A`) and tokens by each
 * face name.
 */
export function groupNames(printings: Printing[]): NameEntry[] {
  const groups = new Map<string, NameEntry>()
  const add = (kind: Kind, name: string, printing: Printing) => {
    const key = `${kind}|${name}`
    let entry = groups.get(key)
    if (!entry) {
      const faces = faceNames(name)
      entry = {
        key,
        name,
        kind,
        printings: [],
        norm: normalize(name),
        faceNorms: faces.length > 1 ? faces.map(normalize) : [],
      }
      groups.set(key, entry)
    }
    entry.printings.push(printing)
    if (kind === 'card' && printing.rank !== undefined) {
      entry.rank = Math.min(entry.rank ?? Infinity, printing.rank)
    }
  }
  for (const printing of printings) {
    if (printing.kind === 'card') {
      const faces = faceNames(printing.name)
      const same = faces.every((f) => f === faces[0])
      add('card', same ? faces[0] : printing.name, printing)
    } else {
      const names = printing.faces?.map((f) => f.name) ?? faceNames(printing.name)
      for (const name of new Set(names)) add('token', name, printing)
    }
  }
  return [...groups.values()]
}

/** 1 exact full name, 2 exact face name, 3 word starts, 4 anywhere, 0 no match. */
function tierOf(entry: NameEntry, query: string, words: string[]): number {
  if (entry.norm === query) return 1
  if (entry.faceNorms.includes(query)) return 2
  const padded = ` ${entry.norm}`
  if (words.every((w) => padded.includes(` ${w}`))) return 3
  if (words.every((w) => padded.includes(w))) return 4
  return 0
}

/** For exact matches: ranked card, then token, then unranked card. */
function exactOrder(entry: NameEntry): number {
  if (entry.kind === 'token') return 1
  return entry.rank !== undefined ? 0 : 2
}

export function searchNames(
  entries: readonly NameEntry[],
  text: string,
  limit = SUGGESTION_LIMIT,
): NameEntry[] {
  const query = normalize(text)
  if (!query) return []
  const words = query.split(' ')

  const matches: { entry: NameEntry; tier: number; prefix: boolean }[] = []
  for (const entry of entries) {
    const tier = tierOf(entry, query, words)
    if (tier) matches.push({ entry, tier, prefix: entry.norm.startsWith(query) })
  }
  matches.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier
    if (a.tier <= 2) {
      const order = exactOrder(a.entry) - exactOrder(b.entry)
      if (order) return order
    }
    const ra = a.entry.rank ?? Infinity
    const rb = b.entry.rank ?? Infinity
    if (ra !== rb) return ra < rb ? -1 : 1
    if (a.prefix !== b.prefix) return a.prefix ? -1 : 1
    if (a.entry.norm !== b.entry.norm) return a.entry.norm < b.entry.norm ? -1 : 1
    return a.entry.key < b.entry.key ? -1 : 1
  })

  const top = matches.slice(0, limit)
  // Keep up to a few places for matching tokens, replacing the lowest cards.
  const inTop = top.filter((m) => m.entry.kind === 'token').length
  const extra = matches
    .slice(limit)
    .filter((m) => m.entry.kind === 'token')
    .slice(0, Math.max(0, RESERVED_TOKEN_PLACES - inTop))
  if (extra.length) {
    let toDrop = extra.length
    for (let i = top.length - 1; i >= 0 && toDrop > 0; i--) {
      if (top[i].entry.kind === 'card') {
        top.splice(i, 1)
        toDrop--
      }
    }
    top.push(...extra)
  }
  return top.map((m) => m.entry)
}
