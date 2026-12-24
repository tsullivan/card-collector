/** What the search box offers, and which printings each choice opens. */
import { game } from '../games/current.ts'
import { initialHighlight } from './cards.ts'
import type { CardData } from './data/load.ts'
import { kindOf, kindOrder, mainKind, namesOf } from './data/kinds.ts'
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

/** A year at the end of a set's name, as a comic series has: "Vampirella (2017)". */
const NAME_YEAR = / \((\d{4})\)$/

/** The name with the year the set began, unless it has one. */
function withYear(name: string, printings: Printing[]): string {
  if (NAME_YEAR.test(name)) return name
  let first = ''
  for (const { released } of printings) if (released && (!first || released < first)) first = released
  return first ? `${name} (${first.slice(0, 4)})` : name
}

interface NamedSet {
  code: string
  printings: Printing[]
  /** Normalized name with its year. */
  norm: string
  /** Normalized name without it. */
  name: string
  year?: string
}

const namedSets = new WeakMap<CardData, NamedSet[]>()

/** The sets to find by name. Kept, as working out their years reads every printing. */
function setsByName(data: CardData): NamedSet[] {
  let named = namedSets.get(data)
  if (!named) {
    named = []
    for (const [code, printings] of data.bySet) {
      const set = data.sets.get(code)
      if (!set) continue
      // A token set's tokens are already in its parent's grid.
      if (set.parent && data.bySet.has(set.parent) && printings.every((p) => kindOf(p.kind).underParentSet)) continue
      const full = withYear(set.name, printings)
      named.push({
        code,
        printings,
        norm: normalize(full),
        name: normalize(full.replace(NAME_YEAR, '')),
        year: NAME_YEAR.exec(full)?.[1],
      })
    }
    namedSets.set(data, named)
  }
  return named
}

/** How many sets a name brings, ahead of the single cards. */
const MAX_SETS = 6

/**
 * The sets whose name has a word starting with each typed word, apart from the set's own year: the
 * exact name first, then names that start with the words, then the biggest.
 */
function matchingSets(data: CardData, text: string): NamedSet[] {
  const typed = normalize(text)
  if (typed.length < 3) return []
  const found: { set: NamedSet; tier: number }[] = []
  for (const set of setsByName(data)) {
    const words = typed.split(' ').filter((word) => word !== set.year)
    // The year alone names no set.
    if (!words.length || !words.every((word) => ` ${set.name}`.includes(` ${word}`))) continue
    const exact = typed === set.name || typed === set.norm
    found.push({ set, tier: exact ? 0 : set.name.startsWith(words.join(' ')) ? 1 : 2 })
  }
  return found
    .sort(
      (a, b) =>
        a.tier - b.tier ||
        b.set.printings.length - a.set.printings.length ||
        a.set.norm.localeCompare(b.set.norm) ||
        a.set.code.localeCompare(b.set.code),
    )
    .slice(0, MAX_SETS)
    .map(({ set }) => set)
}

/** A whole set as one grid: cards, then tokens, each in collector number order. */
function setEntry(data: CardData, code: string, printings: Printing[]): NameEntry {
  let entry = setEntries.get(printings)
  if (!entry) {
    const name = withYear(data.sets.get(code)?.name ?? code.toUpperCase(), printings)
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

const asSet = (data: CardData, code: string, printings: Printing[]): Suggestion => ({
  type: 'set',
  key: `set|${code}`,
  entry: setEntry(data, code, printings),
  set: code,
})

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
    return printings ? asSet(data, rest, printings) : null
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
    return { items: codes.map((code) => asSet(data, code, data.bySet.get(code)!)), noLookupMatch: false }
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
    const thenPublished = (s: Suggestion) =>
      s.entry.printings.some((p) => terms.every((term) => game.matchesDate!(p, term) === true))
    // A year alone may mean a whole series, first the ones that began then. A month means an issue.
    const yearOnly = /^\d{4}$/.test(dated.date)
    const beganThen = (s: Suggestion) => s.type === 'set' && s.entry.name.endsWith(`(${dated.date})`)
    const items = suggestFor(data, dated.name)
      .items.filter((s) => (s.type !== 'set' || yearOnly) && thenPublished(s))
      .sort((a, b) => Number(beganThen(b)) - Number(beganThen(a)))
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
  const split = whole ? null : splitSetCode(data, text)
  const exact = (entry: NameEntry) => entry.norm === typed || entry.faceNorms.includes(typed)
  const literal = (entry: NameEntry) => !whole && ` ${entry.norm} `.includes(` ${typed} `)

  // Whole sets come before single cards, except a card whose full name was typed. A set's code
  // names that set, whatever other sets' names the letters begin.
  const sets = matchingSets(data, text).filter((set) => set.code !== code)
  const inSet = split
    ? searchNames(namesIn(split.code, split.printings), split.name).map(
        (entry): Suggestion => ({ type: 'name', key: entry.key, entry, set: split.code }),
      )
    : []

  const items = [
    ...hits,
    ...matches.filter(exact).map(asName),
    ...(whole ? [asSet(data, code, whole)] : []),
    ...sets.map((set) => asSet(data, set.code, set.printings)),
    ...matches.filter((m) => !exact(m) && literal(m)).map(asName),
    ...inSet,
    ...matches.filter((m) => !exact(m) && !literal(m)).map(asName),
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
  // A year can also be part of a label, such as "2022 Unnumbered".
  if (dated !== null && dated !== undefined) return dated || (/^\d{4}$/.test(term) && !!game.filterText?.(p).includes(term))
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
