/** What the search box offers, and which printings each choice opens. */
import { game } from '../games/current.ts'
import { initialHighlight } from './cards.ts'
import type { CardData } from './data/load.ts'
import { kindOrder, mainKind, namesOf } from './data/kinds.ts'
import { compareNumbers, comparePrintings, findBySetNumber } from './data/lookup.ts'
import { groupNames, normalize, searchNames } from './data/rank.ts'
import type { NameEntry } from './data/rank.ts'
import { parentCode } from './data/sets.ts'
import type { SetMap } from './data/sets.ts'
import type { Printing } from './data/types.ts'

export type Suggestion =
  | { type: 'lookup'; key: string; entry: NameEntry; printing: Printing; filter?: string }
  /** `set` is there when only that set's printings are offered. */
  | { type: 'name'; key: string; entry: NameEntry; set?: string; filter?: string }
  /** Everything in a set. */
  | { type: 'set'; key: string; entry: NameEntry; set: string }

export interface Suggestions {
  items: Suggestion[]
  /** Set when a set + number search found nothing at all. */
  noLookupMatch: boolean
}

/** The name group a printing's grid opens under. */
export function entryFor(data: CardData, printing: Printing): NameEntry | undefined {
  return data.namesByKey.get(`${printing.kind}|${namesOf(printing)[0]}`)
}

const sortedCache = new WeakMap<NameEntry, Printing[]>()

const setEntries = new WeakMap<Printing[], NameEntry>()

/** A whole set as one grid: cards, then tokens, each in collector number order. */
function setEntry(data: CardData, code: string, printings: Printing[]): NameEntry {
  let entry = setEntries.get(printings)
  if (!entry) {
    const name = data.sets.get(code)?.name ?? code.toUpperCase()
    entry = { key: `set|${code}`, name, kind: mainKind(), printings, norm: normalize(name), faceNorms: [] }
    setEntries.set(printings, entry)
    sortedCache.set(
      entry,
      [...printings].sort(
        (a, b) =>
          kindOrder(a.kind) - kindOrder(b.kind) ||
          compareNumbers(a.num, b.num) ||
          comparePrintings(a, b),
      ),
    )
  }
  return entry
}

const setNames = new WeakMap<Printing[], NameEntry[]>()

/** Names within one set, each holding only that set's printings. */
function namesIn(code: string, printings: Printing[]): NameEntry[] {
  let names = setNames.get(printings)
  if (!names) {
    names = groupNames(printings).map((n) => ({ ...n, key: `${n.key}|${code}` }))
    setNames.set(printings, names)
  }
  return names
}

/** Splits `bolt m10` or `m10 bolt` into the set code and the name part. */
function splitSetCode(data: CardData, text: string) {
  const words = text.split(/\s+/)
  if (words.length < 2) return null
  for (const at of [words.length - 1, 0]) {
    const code = words[at].toLowerCase()
    const printings = data.bySet.get(code)
    if (printings) {
      return { code, printings, name: words.filter((_, i) => i !== at).join(' ') }
    }
  }
  return null
}

const asName = (entry: NameEntry): Suggestion => ({ type: 'name', key: entry.key, entry })

/**
 * The suggestion a key names, as `suggest` would offer it, without the words that found it.
 * Null when the data has no such card or set.
 */
export function suggestionByKey(data: CardData, key: string): Suggestion | null {
  const cut = key.indexOf('|')
  const head = key.slice(0, cut)
  const rest = key.slice(cut + 1)
  if (head === 'id') {
    for (const printings of data.bySet.values()) {
      const printing = printings.find((p) => p.id === rest)
      if (!printing) continue
      const entry = entryFor(data, printing)
      return entry ? { type: 'lookup', key, entry, printing } : null
    }
    return null
  }
  if (head === 'set') {
    const printings = data.bySet.get(rest)
    return printings ? { type: 'set', key, entry: setEntry(data, rest, printings), set: rest } : null
  }
  const entry = data.namesByKey.get(key)
  if (entry) return asName(entry)
  // A name in one set: `kind|name|set`.
  const code = key.slice(key.lastIndexOf('|') + 1)
  const printings = data.bySet.get(code)
  const named = printings && namesIn(code, printings).find((n) => n.key === key)
  return named ? { type: 'name', key, entry: named, set: code } : null
}

/** More issues than this are offered as their series. */
const MAX_BARCODE_ISSUES = 12

/** A barcode's issues, or their series' grids when it names no particular issue. */
function suggestBarcode(data: CardData, { found, exact }: { found: Printing[]; exact: boolean }): Suggestions {
  if (found.length > 1 && (!exact || found.length > MAX_BARCODE_ISSUES)) {
    const codes = [...new Set(found.map((p) => p.set))]
    const items = codes.map(
      (code): Suggestion => ({ type: 'set', key: `set|${code}`, entry: setEntry(data, code, data.bySet.get(code)!), set: code }),
    )
    return { items, noLookupMatch: false }
  }
  const items: Suggestion[] = []
  for (const printing of [...found].sort((a, b) => compareNumbers(a.num, b.num) || comparePrintings(a, b))) {
    const entry = entryFor(data, printing)
    if (entry) items.push({ type: 'lookup', key: `id|${printing.id}`, entry, printing })
  }
  return { items, noLookupMatch: false }
}

function* allPrintings(data: CardData) {
  for (const printings of data.bySet.values()) yield* printings
}

export function suggest(data: CardData, typed: string): Suggestions {
  const barcode = game.findBarcode?.(typed, allPrintings(data))
  if (barcode) return suggestBarcode(data, barcode)
  const text = game.tidySearch?.(typed) ?? typed
  // "fantastic four 2 october 2025": the comics that were published then, and the grid opens
  // filtered to it. When nothing was, the words are read as part of the name, as in "spider-man 2099".
  const dated = game.splitDate?.(text)
  if (dated) {
    const terms = filterTerms(dated.date)
    const items = suggestFor(data, dated.name)
      .items.filter(
        (s) => s.type === 'set' || s.entry.printings.some((p) => terms.every((term) => game.matchesDate!(p, term) === true)),
      )
      .map((s): Suggestion => (s.type === 'set' ? s : { ...s, filter: dated.date }))
    if (items.length) return { items, noLookupMatch: false }
  }
  return suggestFor(data, text)
}

function suggestFor(data: CardData, text: string): Suggestions {
  const query = game.parseSetNumber(text)
  const hits: Suggestion[] = []
  if (query) {
    for (const printing of findBySetNumber(data.bySetNumber, data.sets, query.set, query.num)) {
      const entry = entryFor(data, printing)
      if (entry) hits.push({ type: 'lookup', key: `id|${printing.id}`, entry, printing })
    }
  }

  // Names that hold the typed text as it is come before reading part of it as a set code.
  const matches = searchNames(data.names, text)
  const typed = normalize(text)
  const code = text.toLowerCase()
  const whole = data.bySet.get(code)
  const split = splitSetCode(data, text)
  const literal = (entry: NameEntry) =>
    whole
      ? entry.norm === typed || entry.faceNorms.includes(typed)
      : ` ${entry.norm} `.includes(` ${typed} `)

  const scoped: Suggestion[] = []
  if (whole) {
    scoped.push({ type: 'set', key: `set|${code}`, entry: setEntry(data, code, whole), set: code })
  } else if (split) {
    for (const entry of searchNames(namesIn(split.code, split.printings), split.name)) {
      scoped.push({ type: 'name', key: entry.key, entry, set: split.code })
    }
  }

  const items = [
    ...hits,
    ...matches.filter(literal).map(asName),
    ...scoped,
    ...matches.filter((m) => !literal(m)).map(asName),
  ]
  return { items, noLookupMatch: !!query && !items.length }
}

export function sortedPrintings(entry: NameEntry): Printing[] {
  let sorted = sortedCache.get(entry)
  if (!sorted) {
    sorted = [...entry.printings].sort(comparePrintings)
    sortedCache.set(entry, sorted)
  }
  return sorted
}

/** The printing the grid would highlight first for a suggestion. */
export function firstPrinting(
  data: CardData,
  suggestion: Suggestion,
  preferred: string | null,
): Printing {
  if (suggestion.type === 'lookup') return suggestion.printing
  const sorted = sortedPrintings(suggestion.entry)
  return sorted[initialHighlight(sorted, data.sets, { preferred })]
}

/** The grid filter's words, lower case. */
export function filterTerms(filter: string): string[] {
  return filter.toLowerCase().split(/\s+/).filter(Boolean)
}

/**
 * Whether a printing matches one grid filter word: the set code, parent set code, set name,
 * collector number or flavor name; for described faces (tokens), also their numbers, such as
 * power/toughness, or a color. With `byName`, the card's name instead of the set's.
 */
export function printingMatches(p: Printing, term: string, sets: SetMap, byName = false): boolean {
  const parent = parentCode(p.set, sets)
  const label = ` ${normalize(byName ? p.name : (sets.get(p.set)?.name ?? ''))}`
  const word = normalize(term)
  // Every printing in a set grid has the same set code, so it can't narrow anything.
  if (!byName && (p.set.startsWith(term) || parent?.startsWith(term))) return true
  const dated = game.matchesDate?.(p, term)
  if (dated !== null && dated !== undefined) return dated
  const num = p.num.toLowerCase()
  if (num.startsWith(term) || game.numberKey(num) === game.numberKey(term)) return true
  // "1/1" is power/toughness, not two words of a set name.
  if (!term.includes('/') && word && label.includes(` ${word}`)) return true
  // A printed alternate name, such as Snap's "Kushala Daora's Fury".
  if (word && p.flavorName && ` ${normalize(p.flavorName)}`.includes(` ${word}`)) return true
  const extra = game.filterText?.(p)
  if (word && extra && ` ${normalize(extra)}`.includes(` ${word}`)) return true
  return !!p.faces?.some(
    (face) =>
      face.stats === term ||
      face.colors.toLowerCase().split('/').some((c) => c.startsWith(term)),
  )
}

/**
 * The grid filter. Every word must match the printing (see `printingMatches`).
 * In a whole-set grid (`byName`), the card's name instead of the set's.
 */
export function filterPrintings(
  printings: Printing[],
  filter: string,
  sets: SetMap,
  byName = false,
): Printing[] {
  const terms = filterTerms(filter)
  if (!terms.length) return printings
  return printings.filter((p) => terms.every((term) => printingMatches(p, term, sets, byName)))
}
